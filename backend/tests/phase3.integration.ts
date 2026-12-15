import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createApp } from '../src/app';
import type { GameTimingConfig } from '../src/core';
import { createSocketServer, type SocketServerContext } from '../src/socket';
import type { GameStatePayload } from '../src/types/domain';
import type {
  GameOverPayload,
  HintUpdatePayload,
  RoundEndPayload,
  RoundStartPayload,
  TimerUpdatePayload,
  WordChosenBroadcastPayload,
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
    reconnectGraceMs: options.reconnectGraceMs ?? 200,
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

async function setupReadyRoom(
  clients: ClientSocket[],
  settings: Record<string, unknown>
): Promise<{
  roomCode: string;
  playerIds: string[];
}> {
  const host = clients[0];
  const createdP = waitForEvent<any>(host, 'room_created');
  host.emit('create_room', {
    playerName: 'Player1',
    visibility: 'public',
    settings,
  });
  const created = await createdP;
  const roomCode: string = created.room.code;
  const playerIds: string[] = [created.playerId];

  for (let i = 1; i < clients.length; i += 1) {
    const joinedP = waitForEvent<any>(clients[i], 'room_joined');
    clients[i].emit('join_room', {
      roomCode,
      playerName: `Player${i + 1}`,
    });
    const joined = await joinedP;
    playerIds.push(joined.playerId);
  }

  for (let i = 0; i < clients.length; i += 1) {
    const readyWaiters = clients.map((c) =>
      waitForEvent<any>(c, 'player_ready', (p) => p.playerId === playerIds[i])
    );
    clients[i].emit('player_ready');
    await Promise.all(readyWaiters);
  }

  return { roomCode, playerIds };
}

test('Phase 3 word privacy, options count, unauthorized/invalid selection, timer, hints, rotation, and game over', async () => {
  const ctx = await startTestServer({
    gameTiming: {
      wordSelectionMs: 2500,
      drawTimeMsOverride: 750,
      turnEndMs: 120,
      tickIntervalMs: 120,
    },
  });

  const clients: ClientSocket[] = [];
  try {
    const c1 = await connectClient(ctx.port);
    const c2 = await connectClient(ctx.port);
    clients.push(c1, c2);

    const { playerIds } = await setupReadyRoom(clients, {
      rounds: 2,
      wordChoices: 4,
      hints: 2,
      wordCategory: 'animals',
      gameMode: 'normal',
      drawTimeSeconds: 60,
    });

    const getSocketForPlayer = (pid: string) =>
      pid === playerIds[0] ? c1 : c2;

    const round1Starts: RoundStartPayload[] = [];
    const wordOptionsReceivedBy: string[] = [];
    const drawerSelections: string[] = [];

    // Monitor privacy: guesser must never receive word_options or secretWord
    c1.on('word_options', () => wordOptionsReceivedBy.push(playerIds[0]));
    c2.on('word_options', () => wordOptionsReceivedBy.push(playerIds[1]));

    const roundStartC1 = waitForEvent<RoundStartPayload>(c1, 'round_start');
    const roundStartC2 = waitForEvent<RoundStartPayload>(c2, 'round_start');
    const c1State1 = waitForEvent<GameStatePayload>(
      c1,
      'game_state',
      (s) => s.phase === 'WORD_SELECTION'
    );
    const c2State1 = waitForEvent<GameStatePayload>(
      c2,
      'game_state',
      (s) => s.phase === 'WORD_SELECTION'
    );

    const wordOptionsP = new Promise<{ drawerId: string; payload: WordOptionsPayload }>((resolve) => {
      c1.once('word_options', (p: WordOptionsPayload) =>
        resolve({ drawerId: playerIds[0], payload: p })
      );
      c2.once('word_options', (p: WordOptionsPayload) =>
        resolve({ drawerId: playerIds[1], payload: p })
      );
    });

    c1.emit('start_game');

    const [rs1, rs2, st1, st2, optsResult] = await Promise.all([
      roundStartC1,
      roundStartC2,
      c1State1,
      c2State1,
      wordOptionsP,
    ]);

    assert.equal(rs1.round, 1);
    assert.equal(rs1.totalRounds, 2);
    assert.equal(rs1.drawerId, playerIds[0]);
    assert.equal(rs2.drawerId, playerIds[0]);
    assert.equal(optsResult.drawerId, playerIds[0]);
    assert.equal(optsResult.payload.options.length, 4);

    // Only drawer received word_options and wordOptions in game_state
    assert.deepEqual(wordOptionsReceivedBy, [playerIds[0]]);
    assert.equal(st1.isDrawer, true);
    assert.equal(st1.wordOptions?.length, 4);
    assert.equal(st2.isDrawer, false);
    assert.equal(st2.secretWord, undefined);
    assert.equal(st2.wordOptions, undefined);

    // 6. Unauthorized player cannot select a word
    const unauthErrP = waitForEvent<{ message: string }>(c2, 'room_error');
    c2.emit('word_chosen', { word: optsResult.payload.options[0] });
    assert.match((await unauthErrP).message, /drawer/i);

    // 8. Invalid word selection is rejected
    const invalidWordErrP = waitForEvent<{ message: string }>(c1, 'room_error');
    c1.emit('word_chosen', { word: 'not-in-options-xyz' });
    assert.match((await invalidWordErrP).message, /offered options/i);

    // 7, 9, 10, 11. Drawer selects valid word -> timer starts, hints reveal, timer expiration ends round
    const chosenWord = optsResult.payload.options[0];
    drawerSelections.push(chosenWord);

    const wordChosenC1 = waitForEvent<WordChosenBroadcastPayload>(c1, 'word_chosen');
    const wordChosenC2 = waitForEvent<WordChosenBroadcastPayload>(c2, 'word_chosen');
    const timerTickP = waitForEvent<TimerUpdatePayload>(
      c2,
      'timer_update',
      (t) => t.phase === 'DRAWING'
    );
    const hintUpdateP = waitForEvent<HintUpdatePayload>(c2, 'hint_update');
    const guesserDrawingStateP = waitForEvent<GameStatePayload>(
      c2,
      'game_state',
      (s) => s.phase === 'DRAWING'
    );
    const drawerDrawingStateP = waitForEvent<GameStatePayload>(
      c1,
      'game_state',
      (s) => s.phase === 'DRAWING'
    );
    const roundEnd1P = waitForEvent<RoundEndPayload>(c2, 'round_end');

    c1.emit('word_chosen', { word: chosenWord });

    const [wc1, wc2, tick, hint, guesserDrawing, drawerDrawing] = await Promise.all([
      wordChosenC1,
      wordChosenC2,
      timerTickP,
      hintUpdateP,
      guesserDrawingStateP,
      drawerDrawingStateP,
    ]);

    // Broadcast must NOT expose secretWord
    assert.equal((wc1 as any).secretWord, undefined);
    assert.equal((wc2 as any).secretWord, undefined);
    assert.equal(wc2.hintsTotal, 2);
    assert.equal(guesserDrawing.secretWord, undefined);
    assert.equal(drawerDrawing.secretWord, chosenWord);
    assert.equal(tick.phase, 'DRAWING');
    assert.ok(hint.hintsRevealed >= 1);
    assert.ok(hint.maskedWord.includes('_'));
    assert.notEqual(hint.maskedWord, chosenWord);

    const roundEnd1 = await roundEnd1P;
    assert.equal(roundEnd1.reason, 'time_expired');
    assert.equal(roundEnd1.revealedWord, chosenWord);

    // Complete remaining 3 turns (Round 1 Turn 2 = Player2, Round 2 Turn 1 = Player1, Round 2 Turn 2 = Player2)
    round1Starts.push(rs1);
    const turnDrawers = [rs1.drawerId];

    const gameOverP = waitForEvent<GameOverPayload>(c1, 'game_over');

    for (let turn = 2; turn <= 4; turn += 1) {
      const nextStartP = waitForEvent<RoundStartPayload>(c1, 'round_start');
      const nextRs = await nextStartP;
      turnDrawers.push(nextRs.drawerId);

      const activeSocket = getSocketForPlayer(nextRs.drawerId);
      const otherSocket = nextRs.drawerId === playerIds[0] ? c2 : c1;

      const reqDrawerStateP = waitForEvent<GameStatePayload>(
        activeSocket,
        'game_state',
        (s) => s.phase === 'WORD_SELECTION' && s.isDrawer
      );
      activeSocket.emit('request_game_state');
      const stateDrawer = await reqDrawerStateP;
      assert.ok(stateDrawer.wordOptions && stateDrawer.wordOptions.length === 4);

      // Guesser state still hides wordOptions & secretWord
      const reqGuesserStateP = waitForEvent<GameStatePayload>(otherSocket, 'game_state');
      otherSocket.emit('request_game_state');
      const reqGuesserState = await reqGuesserStateP;
      assert.equal(reqGuesserState.isDrawer, false);
      assert.equal(reqGuesserState.wordOptions, undefined);
      assert.equal(reqGuesserState.secretWord, undefined);

      const pick = stateDrawer.wordOptions![0];
      assert.equal(drawerSelections.includes(pick), false);
      drawerSelections.push(pick);

      const endP = waitForEvent<RoundEndPayload>(c1, 'round_end');
      activeSocket.emit('word_chosen', { word: pick });
      await endP;
    }

    // 14 & 16. Fair drawer rotation across 2 rounds: [P1, P2, P1, P2]
    assert.deepEqual(turnDrawers, [playerIds[0], playerIds[1], playerIds[0], playerIds[1]]);

    // 17. Game over broadcast after all configured rounds complete
    const gameOver1 = await gameOverP;
    assert.equal(gameOver1.reason, 'rounds_completed');
    assert.equal(gameOver1.totalRounds, 2);
    assert.equal(gameOver1.rankings.length, 2);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});

test('Phase 3 hidden mode suppresses hints & category, and combination mode creates multi-word blank groups', async () => {
  const ctx = await startTestServer({
    gameTiming: {
      wordSelectionMs: 1500,
      drawTimeMsOverride: 500,
      turnEndMs: 100,
      tickIntervalMs: 100,
    },
  });

  const clients: ClientSocket[] = [];
  try {
    // Test HIDDEN mode
    const h1 = await connectClient(ctx.port);
    const h2 = await connectClient(ctx.port);
    clients.push(h1, h2);

    await setupReadyRoom([h1, h2], {
      rounds: 2,
      wordChoices: 2,
      hints: 4,
      wordCategory: 'food',
      gameMode: 'hidden',
      drawTimeSeconds: 60,
    });

    let hiddenHintEvents = 0;
    h2.on('hint_update', () => {
      hiddenHintEvents += 1;
    });

    const hiddenRoundStartP = waitForEvent<RoundStartPayload>(h2, 'round_start');
    const hiddenOptsP = waitForEvent<WordOptionsPayload>(h1, 'word_options');
    h1.emit('start_game');

    const [hiddenRs, hiddenOpts] = await Promise.all([hiddenRoundStartP, hiddenOptsP]);
    assert.equal(hiddenRs.category, null);
    assert.equal(hiddenOpts.options.length, 2);

    const hiddenChosenP = waitForEvent<WordChosenBroadcastPayload>(h2, 'word_chosen');
    const hiddenGuesserStateP = waitForEvent<GameStatePayload>(
      h2,
      'game_state',
      (s) => s.phase === 'DRAWING'
    );
    const hiddenRoundEndP = waitForEvent<RoundEndPayload>(h2, 'round_end');
    h1.emit('word_chosen', { word: hiddenOpts.options[0] });

    const [hiddenWc, hiddenGuesserState] = await Promise.all([
      hiddenChosenP,
      hiddenGuesserStateP,
    ]);
    assert.equal(hiddenWc.category, null);
    assert.equal(hiddenWc.hintsTotal, 0);
    assert.equal(hiddenGuesserState.category, null);
    assert.equal(hiddenGuesserState.hintsTotal, 0);
    assert.equal(hiddenGuesserState.hintsRevealed, 0);
    await hiddenRoundEndP;
    assert.equal(hiddenHintEvents, 0);

    // Test COMBINATION mode in a second room
    const k1 = await connectClient(ctx.port);
    const k2 = await connectClient(ctx.port);
    clients.push(k1, k2);

    await setupReadyRoom([k1, k2], {
      rounds: 2,
      wordChoices: 3,
      hints: 2,
      wordCategory: 'objects',
      gameMode: 'combination',
      drawTimeSeconds: 60,
    });

    const comboOptsP = waitForEvent<WordOptionsPayload>(k1, 'word_options');
    k1.emit('start_game');
    const comboOpts = await comboOptsP;
    assert.equal(comboOpts.options.length, 3);
    assert.ok(comboOpts.options[0].includes(' '));

    const comboWcP = waitForEvent<WordChosenBroadcastPayload>(k2, 'word_chosen');
    k1.emit('word_chosen', { word: comboOpts.options[0] });
    const comboWc = await comboWcP;

    assert.equal(comboWc.wordLengths.length, 2);
    assert.ok(comboWc.maskedWord.includes(' '));
    const groups = comboWc.maskedWord.split(' ');
    assert.equal(groups.length, 2);
    assert.equal(groups[0].length, comboWc.wordLengths[0]);
    assert.equal(groups[1].length, comboWc.wordLengths[1]);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});

test('Phase 3 skips disconnected players, rotates on drawer disconnect, and ends when players < 2', async () => {
  const ctx = await startTestServer({
    reconnectGraceMs: 150,
    gameTiming: {
      wordSelectionMs: 3000,
      drawTimeMsOverride: 2000,
      turnEndMs: 100,
      tickIntervalMs: 200,
    },
  });

  const clients: ClientSocket[] = [];
  try {
    const p1 = await connectClient(ctx.port);
    const p2 = await connectClient(ctx.port);
    const p3 = await connectClient(ctx.port);
    clients.push(p1, p2, p3);

    const { playerIds } = await setupReadyRoom([p1, p2, p3], {
      rounds: 2,
      wordChoices: 2,
      hints: 0,
      wordCategory: 'places',
      gameMode: 'normal',
      drawTimeSeconds: 60,
    });

    // Disconnect Player 2 before game starts? No, start first so P1 is drawer, then disconnect P2 so P2 is skipped!
    const rs1P = waitForEvent<RoundStartPayload>(p1, 'round_start');
    const opts1P = waitForEvent<WordOptionsPayload>(p1, 'word_options');
    p1.emit('start_game');
    const [rs1, opts1] = await Promise.all([rs1P, opts1P]);
    assert.equal(rs1.drawerId, playerIds[0]);

    // Disconnect P2 (who is next in queue) permanently -> P2 must be skipped, next drawer must be P3
    const p2LeftP = waitForEvent<any>(p1, 'player_left');
    p2.disconnect();
    await p2LeftP;

    const roundEnd1P = waitForEvent<RoundEndPayload>(p1, 'round_end');
    const rs2P = waitForEvent<RoundStartPayload>(p1, 'round_start', (r) => r.drawerId !== playerIds[0]);
    p1.emit('word_chosen', { word: opts1.options[0] });

    // Wait for P1's turn to end or force drawer P1 to leave once P3's turn starts
    await roundEnd1P;
    const rs2 = await rs2P;
    assert.equal(rs2.drawerId, playerIds[2]);

    // Now P3 is drawing; P3 leaves -> < 2 active players remain -> game_over with insufficient_players
    const gameOverP = waitForEvent<GameOverPayload>(p1, 'game_over');
    p3.emit('leave_room');
    const gameOver = await gameOverP;
    assert.equal(gameOver.reason, 'insufficient_players');
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});

test('Regression: selected word stays identical across drawer game_state, guesser maskedWord, and round_end reveal (manual & auto-select)', async () => {
  const ctx = await startTestServer({
    gameTiming: {
      wordSelectionMs: 450,
      drawTimeMsOverride: 350,
      turnEndMs: 120,
      tickIntervalMs: 100,
    },
  });

  const clients: ClientSocket[] = [];
  try {
    const drawer = await connectClient(ctx.port);
    const guesser = await connectClient(ctx.port);
    clients.push(drawer, guesser);

    await setupReadyRoom(clients, {
      rounds: 2,
      wordChoices: 3,
      hints: 0,
      wordCategory: 'animals',
      gameMode: 'normal',
      drawTimeSeconds: 60,
    });

    // Turn 1: Manual word selection of a specific offered word (index 1)
    const opts1P = waitForEvent<WordOptionsPayload>(drawer, 'word_options');
    drawer.emit('start_game');
    const opts1 = await opts1P;
    assert.equal(opts1.options.length, 3);

    const specificSelectedWord = opts1.options[1];

    const drawerDrawingP = waitForEvent<GameStatePayload>(
      drawer,
      'game_state',
      (s) => s.phase === 'DRAWING'
    );
    const guesserDrawingP = waitForEvent<GameStatePayload>(
      guesser,
      'game_state',
      (s) => s.phase === 'DRAWING'
    );
    const roundEnd1P = waitForEvent<RoundEndPayload>(guesser, 'round_end');
    const guesserTurnEndStateP = waitForEvent<GameStatePayload>(
      guesser,
      'game_state',
      (s) => s.phase === 'TURN_END'
    );

    drawer.emit('word_chosen', { word: specificSelectedWord });

    const [drawerDrawing, guesserDrawing] = await Promise.all([
      drawerDrawingP,
      guesserDrawingP,
    ]);

    assert.equal(drawerDrawing.secretWord, specificSelectedWord);
    assert.equal(guesserDrawing.secretWord, undefined);
    assert.equal(guesserDrawing.maskedWord, '_'.repeat(specificSelectedWord.length));
    assert.deepEqual(guesserDrawing.wordLengths, [specificSelectedWord.length]);

    const [roundEnd1, guesserTurnEndState] = await Promise.all([
      roundEnd1P,
      guesserTurnEndStateP,
    ]);
    assert.equal(roundEnd1.reason, 'time_expired');
    assert.equal(roundEnd1.revealedWord, specificSelectedWord);
    assert.equal(guesserTurnEndState.revealedWord, specificSelectedWord);

    // Turn 2: Automatic word selection on WORD_SELECTION timeout (Bob is drawer)
    const opts2P = waitForEvent<WordOptionsPayload>(guesser, 'word_options');
    const turn2DrawerDrawingP = waitForEvent<GameStatePayload>(
      guesser,
      'game_state',
      (s) => s.phase === 'DRAWING'
    );
    const turn2GuesserDrawingP = waitForEvent<GameStatePayload>(
      drawer,
      'game_state',
      (s) => s.phase === 'DRAWING'
    );
    const roundEnd2P = waitForEvent<RoundEndPayload>(drawer, 'round_end');

    const opts2 = await opts2P;
    const expectedAutoWord = opts2.options[0];

    const [turn2DrawerDrawing, turn2GuesserDrawing] = await Promise.all([
      turn2DrawerDrawingP,
      turn2GuesserDrawingP,
    ]);
    assert.equal(turn2DrawerDrawing.secretWord, expectedAutoWord);
    assert.equal(turn2GuesserDrawing.secretWord, undefined);
    assert.equal(turn2GuesserDrawing.maskedWord, '_'.repeat(expectedAutoWord.length));

    const roundEnd2 = await roundEnd2P;
    assert.equal(roundEnd2.reason, 'time_expired');
    assert.equal(roundEnd2.revealedWord, expectedAutoWord);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});
