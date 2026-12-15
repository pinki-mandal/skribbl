import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/app';
import type { GameTimingConfig } from '../src/core';
import { createSocketServer, type SocketServerContext } from '../src/socket';
import type {
  CanvasStatePayload,
  DrawDataServerPayload,
  DrawUndonePayload,
  GameStatePayload,
  ReplayDataPayload,
  RoomErrorPayload,
  RoomSessionPayload,
  RoundEndPayload,
  WordOptionsPayload,
} from '../src/types/socket';
import { validateCustomWord, validateCustomWordsList } from '../src/utils/validation';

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

async function startTestServer(
  gameTiming?: Partial<GameTimingConfig>
): Promise<{
  server: http.Server;
  socketCtx: SocketServerContext;
  port: number;
  close: () => Promise<void>;
}> {
  const app = createApp();
  const server = http.createServer(app);
  const socketCtx = createSocketServer(server, {
    reconnectGraceMs: 150,
    gameTiming,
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
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('Phase 7 Custom Word Validation: rejects empty, duplicate, invalid chars, profanity, and oversize words', () => {
  assert.equal(validateCustomWord('').ok, false);
  assert.equal(validateCustomWord('a').ok, false);
  assert.equal(validateCustomWord('x'.repeat(25)).ok, false);
  assert.equal(validateCustomWord('<script>').ok, false);
  assert.equal(validateCustomWord('shit').ok, false);
  assert.equal(validateCustomWord('  Solar Eclipse  ').ok, true);

  const dupResult = validateCustomWordsList(['origami', 'ORIGAMI']);
  assert.equal(dupResult.ok, false);

  const okList = validateCustomWordsList(['origami', 'space station']);
  assert.equal(okList.ok, true);
  if (okList.ok) {
    assert.deepEqual(okList.value, ['origami', 'space station']);
  }
});

test('Phase 7 Custom Words, Flood Fill, Redo after Undo, Replay Integration, and Health Check', async () => {
  const ctx = await startTestServer({
    wordSelectionMs: 1200,
    turnEndMs: 200,
    drawTimeMsOverride: 900,
  });

  const host = await connectClient(ctx.port);
  const guesser = await connectClient(ctx.port);
  const spectator = await connectClient(ctx.port);

  try {
    // Health endpoint check
    const healthRes = await fetch(`http://127.0.0.1:${ctx.port}/health`, {
      headers: { connection: 'close' },
    });
    assert.equal(healthRes.status, 200);
    const healthBody = (await healthRes.json()) as {
      status: string;
      databaseState: string;
      databaseConfigured: boolean;
    };
    assert.equal(healthBody.status, 'ok');
    assert.equal(typeof healthBody.databaseConfigured, 'boolean');

    // Reject enabling useCustomWordsOnly with empty list
    const badCreateErr = waitForEvent<RoomErrorPayload>(host, 'join_error');
    host.emit('create_room', {
      playerName: 'HostOne',
      visibility: 'public',
      settings: {
        customWords: [],
        useCustomWordsOnly: true,
      },
    });
    assert.match((await badCreateErr).message, /at least 1 custom word/i);

    // Create valid room with custom words
    const createdP = waitForEvent<RoomSessionPayload>(host, 'room_created');
    host.emit('create_room', {
      playerName: 'HostOne',
      visibility: 'public',
      settings: {
        rounds: 2,
        wordChoices: 2,
        hints: 1,
        customWords: ['origami', 'galaxy', 'fjord'],
        useCustomWordsOnly: true,
        allowSpectators: true,
      },
    });
    const created = await createdP;
    const roomCode = created.room.code;
    assert.deepEqual(created.room.settings.customWords, ['origami', 'galaxy', 'fjord']);

    // Host updates custom words (remove 1 word + reject profanity)
    const badSettingsErr = waitForEvent<RoomErrorPayload>(host, 'room_error');
    host.emit('update_room_settings', {
      settings: { customWords: ['shit'] },
    });
    assert.match((await badSettingsErr).message, /inappropriate language/i);

    const updatedSettingsP = waitForEvent<{
      settings: { customWords: string[] };
    }>(host, 'room_settings_updated');
    host.emit('update_room_settings', {
      settings: {
        customWords: ['origami', 'galaxy'],
        useCustomWordsOnly: true,
      },
    });
    assert.deepEqual((await updatedSettingsP).settings.customWords, ['origami', 'galaxy']);

    const guesserJoin = waitForEvent<RoomSessionPayload>(guesser, 'room_joined');
    guesser.emit('join_room', { roomCode, playerName: 'GuesserTwo' });
    await guesserJoin;

    const specJoin = waitForEvent<RoomSessionPayload>(spectator, 'room_joined');
    spectator.emit('join_as_spectator', { roomCode, playerName: 'WatcherThree' });
    await specJoin;

    host.emit('player_ready');
    guesser.emit('player_ready');
    await waitForEvent(guesser, 'player_ready');

    // Start game -> drawer word options strictly from ['origami', 'galaxy']
    const drawerTurnP = new Promise<{
      drawer: 'host' | 'guesser';
      options: string[];
    }>((resolve) => {
      host.once('word_options', (p: WordOptionsPayload) =>
        resolve({ drawer: 'host', options: p.options })
      );
      guesser.once('word_options', (p: WordOptionsPayload) =>
        resolve({ drawer: 'guesser', options: p.options })
      );
    });
    host.emit('start_game');
    const firstTurn = await drawerTurnP;
    assert.equal(firstTurn.options.length, 2);
    for (const option of firstTurn.options) {
      assert.ok(option === 'origami' || option === 'galaxy');
    }

    const drawerSock = firstTurn.drawer === 'host' ? host : guesser;
    const otherPlayerSock = firstTurn.drawer === 'host' ? guesser : host;

    // Confirm non-drawer / spectator did NOT receive secret word
    const otherGameStateP = waitForEvent<GameStatePayload>(
      otherPlayerSock,
      'game_state',
      (s) => s.phase === 'DRAWING'
    );
    const wordChosenP = waitForEvent(spectator, 'word_chosen');
    drawerSock.emit('word_chosen', { word: firstTurn.options[0] });
    await wordChosenP;
    const guesserState = await otherGameStateP;
    assert.equal(guesserState.secretWord, undefined);

    // Non-drawer & spectator rejected from draw_fill and draw_redo
    const illegalFillErr = waitForEvent<RoomErrorPayload>(spectator, 'room_error');
    spectator.emit('draw_fill', {
      strokeId: 'bad_fill_spec',
      color: '#ef4444',
      point: { x: 0.5, y: 0.5 },
    });
    assert.match((await illegalFillErr).message, /drawer/i);

    const illegalRedoErr = waitForEvent<RoomErrorPayload>(otherPlayerSock, 'room_error');
    otherPlayerSock.emit('draw_redo');
    assert.match((await illegalRedoErr).message, /drawer/i);

    // Validation rejects out-of-bounds fill point and forbidden color
    const invalidColorErr = waitForEvent<RoomErrorPayload>(drawerSock, 'room_error');
    drawerSock.emit('draw_fill', {
      strokeId: 'bad_color_1',
      color: '#123456',
      point: { x: 0.5, y: 0.5 },
    });
    assert.match((await invalidColorErr).message, /not permitted/i);

    // Valid brush stroke + valid flood fill broadcast to guesser & spectator
    drawerSock.emit('draw_start', {
      strokeId: 's_brush_1',
      tool: 'brush',
      color: '#0f172a',
      strokeWidth: 6,
      point: { x: 0.1, y: 0.1 },
    });
    drawerSock.emit('draw_end', { strokeId: 's_brush_1', points: [{ x: 0.2, y: 0.2 }] });

    const specFillEventP = waitForEvent<DrawDataServerPayload>(
      spectator,
      'draw_data',
      (d) => d.kind === 'fill' && d.strokeId === 's_fill_1'
    );
    drawerSock.emit('draw_fill', {
      strokeId: 's_fill_1',
      color: '#3b82f6',
      point: { x: 0.5, y: 0.5 },
    });
    const specFillEvent = await specFillEventP;
    assert.equal(specFillEvent.kind, 'fill');

    // Undo fill -> Redo fill
    const undoneP = waitForEvent<DrawUndonePayload>(otherPlayerSock, 'draw_undone');
    drawerSock.emit('draw_undo');
    const undone = await undoneP;
    assert.equal(undone.strokeId, 's_fill_1');
    assert.deepEqual(
      undone.strokes.map((s) => s.id),
      ['s_brush_1']
    );

    const redoneP = waitForEvent<DrawUndonePayload>(spectator, 'draw_redone');
    drawerSock.emit('draw_redo');
    const redone = await redoneP;
    assert.equal(redone.strokeId, 's_fill_1');
    assert.deepEqual(
      redone.strokes.map((s) => s.id),
      ['s_brush_1', 's_fill_1']
    );

    // Late canvas_state sync includes restored fill
    const stateSyncP = waitForEvent<CanvasStatePayload>(otherPlayerSock, 'canvas_state');
    otherPlayerSock.emit('request_canvas_state');
    const stateSync = await stateSyncP;
    assert.deepEqual(
      stateSync.strokes.map((s) => s.tool),
      ['brush', 'fill']
    );

    // Wait for Turn 1 end & verify completed replay preserved stroke, fill, undo, and redo
    await waitForEvent<RoundEndPayload>(host, 'round_end');
    const replayP = waitForEvent<ReplayDataPayload>(spectator, 'replay_data');
    spectator.emit('request_replay', { roundIndex: 0 });
    const replayData = await replayP;
    assert.equal(replayData.replays.length, 1);
    const actionTypes = replayData.replays[0].actions.map((a) => a.type);
    assert.ok(actionTypes.includes('stroke'));
    assert.ok(actionTypes.includes('fill'));
    assert.ok(actionTypes.includes('undo'));
    assert.ok(actionTypes.includes('redo'));
  } finally {
    host.close();
    guesser.close();
    spectator.close();
    await ctx.close();
  }
});
