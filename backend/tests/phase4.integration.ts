import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createApp } from '../src/app';
import type { GameTimingConfig } from '../src/core';
import { createSocketServer, type SocketServerContext } from '../src/socket';
import { DRAW_PALETTE } from '../src/types/domain';
import type {
  CanvasClearedPayload,
  CanvasStatePayload,
  DrawDataServerPayload,
  DrawUndonePayload,
  RoundEndPayload,
  RoundStartPayload,
  WordOptionsPayload,
} from '../src/types/socket';

const require = createRequire(__filename);
const { io: createClient } = require(
  path.resolve(__dirname, '../../frontend/node_modules/socket.io-client')
);

type ClientSocket = ReturnType<typeof createClient>;

function waitForEvent<T>(
  socket: ClientSocket,
  event: string,
  predicate?: (payload: T) => boolean,
  timeoutMs = 5000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);

    const handler = (payload: T) => {
      if (!predicate || predicate(payload)) {
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(payload);
      }
    };

    socket.on(event, handler);
  });
}

async function connectClient(port: number): Promise<ClientSocket> {
  const client = createClient(`http://localhost:${port}`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  await waitForEvent(client, 'connect');
  return client;
}

async function startTestServer(options: {
  reconnectGraceMs?: number;
  gameTiming?: Partial<GameTimingConfig>;
} = {}): Promise<{
  server: http.Server;
  socketCtx: SocketServerContext;
  port: number;
  close: () => Promise<void>;
}> {
  const app = createApp();
  const server = http.createServer(app);
  const socketCtx = createSocketServer(server, {
    reconnectGraceMs: options.reconnectGraceMs ?? 400,
    gameTiming: options.gameTiming,
  });

  await new Promise<void>((resolve) => {
    server.listen(0, () => resolve());
  });

  const address = server.address();
  assert.ok(address && typeof address === 'object');

  return {
    server,
    socketCtx,
    port: address.port,
    close: async () => {
      socketCtx.dispose();
      socketCtx.io.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('Phase 4 drawing lifecycle, eraser, undo, clear, spectator/non-drawer rejection, and validation', async () => {
  const ctx = await startTestServer({
    gameTiming: {
      wordSelectionMs: 2500,
      drawTimeMsOverride: 2500,
      turnEndMs: 150,
      tickIntervalMs: 250,
    },
  });

  const clients: ClientSocket[] = [];
  try {
    const drawer = await connectClient(ctx.port);
    const guesser = await connectClient(ctx.port);
    const spectator = await connectClient(ctx.port);
    clients.push(drawer, guesser, spectator);

    // Create room and join as guesser
    const createdP = waitForEvent<any>(drawer, 'room_created');
    drawer.emit('create_room', {
      playerName: 'DrawerA',
      visibility: 'public',
      settings: { rounds: 2, wordChoices: 2, hints: 0, allowSpectators: true },
    });
    const created = await createdP;
    const roomCode: string = created.room.code;

    const guesserJoinedP = waitForEvent<any>(guesser, 'room_joined');
    guesser.emit('join_room', { roomCode, playerName: 'GuesserB' });
    const guesserJoined = await guesserJoinedP;

    // 8. Drawing rejected in LOBBY
    const lobbyErrP = waitForEvent<{ message: string }>(drawer, 'room_error');
    drawer.emit('draw_start', {
      strokeId: 'stroke_lobby_1',
      tool: 'brush',
      color: DRAW_PALETTE[0],
      strokeWidth: 8,
      point: { x: 0.2, y: 0.2 },
    });
    assert.match((await lobbyErrP).message, /drawing phase/i);

    // Ready both players
    for (const c of [drawer, guesser]) {
      const rp = waitForEvent<any>(drawer, 'player_ready');
      c.emit('player_ready');
      await rp;
    }

    // Start game -> WORD_SELECTION
    const optsP = waitForEvent<WordOptionsPayload>(drawer, 'word_options');
    drawer.emit('start_game');
    const opts = await optsP;

    // 8. Drawing rejected during WORD_SELECTION
    const selErrP = waitForEvent<{ message: string }>(drawer, 'room_error');
    drawer.emit('draw_start', {
      strokeId: 'stroke_sel_1',
      tool: 'brush',
      color: DRAW_PALETTE[0],
      strokeWidth: 8,
      point: { x: 0.2, y: 0.2 },
    });
    assert.match((await selErrP).message, /drawing phase/i);

    // Choose word -> DRAWING
    const chosenBroadcastP = waitForEvent<any>(guesser, 'word_chosen');
    drawer.emit('word_chosen', { word: opts.options[0] });
    await chosenBroadcastP;

    // Spectator joins active game
    const specJoinedP = waitForEvent<any>(spectator, 'room_joined');
    const specCanvasP = waitForEvent<CanvasStatePayload>(spectator, 'canvas_state');
    spectator.emit('join_room', {
      roomCode,
      playerName: 'SpectatorC',
      role: 'spectator',
    });
    await Promise.all([specJoinedP, specCanvasP]);

    // 1, 2, 3, 4, 5. Drawer starts, moves, ends stroke; drawer & guesser & spectator receive consistent updates
    const startDrawerP = waitForEvent<DrawDataServerPayload>(
      drawer,
      'draw_data',
      (d) => d.kind === 'start'
    );
    const startGuesserP = waitForEvent<DrawDataServerPayload>(
      guesser,
      'draw_data',
      (d) => d.kind === 'start'
    );
    const startSpecP = waitForEvent<DrawDataServerPayload>(
      spectator,
      'draw_data',
      (d) => d.kind === 'start'
    );

    drawer.emit('draw_start', {
      strokeId: 'stroke_001',
      tool: 'brush',
      color: DRAW_PALETTE[3],
      strokeWidth: 10,
      point: { x: 0.1, y: 0.2 },
    });

    const [sd, sg, ss] = await Promise.all([startDrawerP, startGuesserP, startSpecP]);
    assert.equal(sd.strokeId, 'stroke_001');
    assert.equal(sg.strokeId, 'stroke_001');
    assert.equal(ss.strokeId, 'stroke_001');

    // Duplicate stroke ID is rejected
    const dupErrP = waitForEvent<{ message: string }>(drawer, 'room_error');
    drawer.emit('draw_start', {
      strokeId: 'stroke_001',
      tool: 'brush',
      color: DRAW_PALETTE[3],
      strokeWidth: 10,
      point: { x: 0.2, y: 0.2 },
    });
    assert.match((await dupErrP).message, /duplicate/i);

    const moveGuesserP = waitForEvent<DrawDataServerPayload>(
      guesser,
      'draw_data',
      (d) => d.kind === 'move'
    );
    drawer.emit('draw_move', {
      strokeId: 'stroke_001',
      points: [
        { x: 0.2, y: 0.25 },
        { x: 0.35, y: 0.4 },
      ],
    });
    const mv = await moveGuesserP;
    assert.equal(mv.kind, 'move');
    if (mv.kind === 'move') {
      assert.equal(mv.points.length, 2);
    }

    const endGuesserP = waitForEvent<DrawDataServerPayload>(
      guesser,
      'draw_data',
      (d) => d.kind === 'end'
    );
    drawer.emit('draw_end', { strokeId: 'stroke_001' });
    assert.equal((await endGuesserP).strokeId, 'stroke_001');

    // 6. Non-drawer (guesser) cannot draw, undo, or clear
    for (const action of [
      () =>
        guesser.emit('draw_start', {
          strokeId: 'guesser_illegal',
          tool: 'brush',
          color: DRAW_PALETTE[0],
          strokeWidth: 8,
          point: { x: 0.5, y: 0.5 },
        }),
      () => guesser.emit('draw_undo'),
      () => guesser.emit('canvas_clear'),
    ]) {
      const errP = waitForEvent<{ message: string }>(guesser, 'room_error');
      action();
      assert.match((await errP).message, /active drawer/i);
    }

    // 7. Spectator cannot draw, undo, or clear
    for (const action of [
      () =>
        spectator.emit('draw_start', {
          strokeId: 'spec_illegal',
          tool: 'brush',
          color: DRAW_PALETTE[0],
          strokeWidth: 8,
          point: { x: 0.5, y: 0.5 },
        }),
      () => spectator.emit('draw_undo'),
      () => spectator.emit('canvas_clear'),
    ]) {
      const errP = waitForEvent<{ message: string }>(spectator, 'room_error');
      action();
      assert.match((await errP).message, /active drawer/i);
    }

    // 9. Invalid coordinates are rejected
    const badCoordErrP = waitForEvent<{ message: string }>(drawer, 'room_error');
    drawer.emit('draw_start', {
      strokeId: 'stroke_bad_coord',
      tool: 'brush',
      color: DRAW_PALETTE[0],
      strokeWidth: 8,
      point: { x: 1.5, y: -0.2 },
    });
    assert.match((await badCoordErrP).message, /bounds/i);

    // 10. Invalid color and brush size are rejected
    const badColorErrP = waitForEvent<{ message: string }>(drawer, 'room_error');
    drawer.emit('draw_start', {
      strokeId: 'stroke_bad_color',
      tool: 'brush',
      color: '#123456',
      strokeWidth: 8,
      point: { x: 0.4, y: 0.4 },
    });
    assert.match((await badColorErrP).message, /color/i);

    const badSizeErrP = waitForEvent<{ message: string }>(drawer, 'room_error');
    drawer.emit('draw_start', {
      strokeId: 'stroke_bad_size',
      tool: 'brush',
      color: DRAW_PALETTE[0],
      strokeWidth: 99,
      point: { x: 0.4, y: 0.4 },
    });
    assert.match((await badSizeErrP).message, /brush size/i);

    // 11. Eraser stroke synchronizes correctly
    const eraserStartP = waitForEvent<DrawDataServerPayload>(
      guesser,
      'draw_data',
      (d) => d.kind === 'start' && d.strokeId === 'stroke_eraser_002'
    );
    const eraserEndP = waitForEvent<DrawDataServerPayload>(
      guesser,
      'draw_data',
      (d) => d.kind === 'end' && d.strokeId === 'stroke_eraser_002'
    );
    drawer.emit('draw_start', {
      strokeId: 'stroke_eraser_002',
      tool: 'eraser',
      color: '#000000',
      strokeWidth: 16,
      point: { x: 0.2, y: 0.25 },
    });
    const er = await eraserStartP;
    assert.equal(er.kind, 'start');
    if (er.kind === 'start') {
      assert.equal(er.tool, 'eraser');
      assert.equal(er.color, '#ffffff');
    }
    drawer.emit('draw_end', { strokeId: 'stroke_eraser_002' });
    await eraserEndP;

    // 12. Undo removes latest completed stroke (stroke_eraser_002) while preserving stroke_001
    const undoneP = waitForEvent<DrawUndonePayload>(guesser, 'draw_undone');
    drawer.emit('draw_undo');
    const undone = await undoneP;
    assert.equal(undone.strokeId, 'stroke_eraser_002');
    assert.equal(undone.strokes.length, 1);
    assert.equal(undone.strokes[0].id, 'stroke_001');

    // 14. Canvas state restored after reconnecting
    const offlineP = waitForEvent<any>(drawer, 'player_connection_changed');
    guesser.disconnect();
    await offlineP;

    const guesserReconnected = await connectClient(ctx.port);
    clients.push(guesserReconnected);

    const rejoinedP = waitForEvent<any>(guesserReconnected, 'room_joined');
    const restoredCanvasP = waitForEvent<CanvasStatePayload>(
      guesserReconnected,
      'canvas_state'
    );
    guesserReconnected.emit('join_room', {
      roomCode,
      playerName: 'GuesserB',
      playerId: guesserJoined.playerId,
      reconnectToken: guesserJoined.reconnectToken,
    });
    const [, restoredCanvas] = await Promise.all([rejoinedP, restoredCanvasP]);
    assert.equal(restoredCanvas.strokes.length, 1);
    assert.equal(restoredCanvas.strokes[0].id, 'stroke_001');

    // 13. Clear removes all round strokes
    const clearedP = waitForEvent<CanvasClearedPayload>(
      guesserReconnected,
      'canvas_cleared'
    );
    drawer.emit('canvas_clear');
    await clearedP;

    const afterClearStateP = waitForEvent<CanvasStatePayload>(
      guesserReconnected,
      'canvas_state'
    );
    guesserReconnected.emit('request_canvas_state');
    assert.equal((await afterClearStateP).strokes.length, 0);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});

test('Phase 4 stops drawing on timer end and guarantees clean canvas with no leakage into new round', async () => {
  const ctx = await startTestServer({
    gameTiming: {
      wordSelectionMs: 1500,
      drawTimeMsOverride: 450,
      turnEndMs: 120,
      tickIntervalMs: 100,
    },
  });

  const clients: ClientSocket[] = [];
  try {
    const p1 = await connectClient(ctx.port);
    const p2 = await connectClient(ctx.port);
    clients.push(p1, p2);

    const createdP = waitForEvent<any>(p1, 'room_created');
    p1.emit('create_room', {
      playerName: 'Alice',
      visibility: 'public',
      settings: { rounds: 2, wordChoices: 2, hints: 0 },
    });
    const created = await createdP;
    const roomCode: string = created.room.code;

    const joinedP = waitForEvent<any>(p2, 'room_joined');
    p2.emit('join_room', { roomCode, playerName: 'Bob' });
    await joinedP;

    for (const c of [p1, p2]) {
      const rp = waitForEvent<any>(p1, 'player_ready');
      c.emit('player_ready');
      await rp;
    }

    const opts1P = waitForEvent<WordOptionsPayload>(p1, 'word_options');
    p1.emit('start_game');
    const opts1 = await opts1P;

    const wcP = waitForEvent<any>(p2, 'word_chosen');
    p1.emit('word_chosen', { word: opts1.options[0] });
    await wcP;

    // Draw a stroke in Turn 1
    const endStrokeP = waitForEvent<DrawDataServerPayload>(
      p2,
      'draw_data',
      (d) => d.kind === 'end'
    );
    p1.emit('draw_start', {
      strokeId: 'turn1_stroke_1',
      tool: 'brush',
      color: DRAW_PALETTE[0],
      strokeWidth: 8,
      point: { x: 0.25, y: 0.25 },
    });
    p1.emit('draw_end', { strokeId: 'turn1_stroke_1' });
    await endStrokeP;

    // 17. Wait for timer expiration -> TURN_END
    const roundEndP = waitForEvent<RoundEndPayload>(p1, 'round_end');
    const turn2ClearedP = waitForEvent<CanvasClearedPayload>(p2, 'canvas_cleared');
    const turn2StartP = waitForEvent<RoundStartPayload>(
      p2,
      'round_start',
      (r) => r.drawerId !== created.playerId
    );
    const turn2OptsP = waitForEvent<WordOptionsPayload>(p2, 'word_options');

    await roundEndP;

    // Drawing is rejected during TURN_END
    const turnEndDrawErrP = waitForEvent<{ message: string }>(p1, 'room_error');
    p1.emit('draw_start', {
      strokeId: 'turn_end_illegal',
      tool: 'brush',
      color: DRAW_PALETTE[0],
      strokeWidth: 8,
      point: { x: 0.5, y: 0.5 },
    });
    assert.match((await turnEndDrawErrP).message, /drawing phase/i);

    // 15 & 16. New turn/round starts with canvas_cleared and empty canvas_state
    await Promise.all([turn2ClearedP, turn2StartP, turn2OptsP]);
    const turn2CanvasStateP = waitForEvent<CanvasStatePayload>(p2, 'canvas_state');
    p2.emit('request_canvas_state');
    const turn2CanvasState = await turn2CanvasStateP;
    assert.equal(turn2CanvasState.strokes.length, 0);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});
