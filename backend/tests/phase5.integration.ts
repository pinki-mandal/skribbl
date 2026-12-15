import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createApp } from '../src/app';
import type { GameTimingConfig } from '../src/core';
import { wordMatcher } from '../src/services/WordMatcher';
import { createSocketServer, type SocketServerContext } from '../src/socket';
import type { ChatMessage } from '../src/types/domain';
import type {
  AllGuessedPayload,
  CorrectGuessPayload,
  GameOverPayload,
  GuessResultPayload,
  LeaderboardUpdatePayload,
  PlayerGuessedPayload,
  RoundEndPayload,
  RoundStartPayload,
  ScoreUpdatePayload,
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
    reconnectGraceMs: options.reconnectGraceMs ?? 250,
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

test('WordMatcher unit verification: case, whitespace, Unicode, combination, and conservative partial matching', () => {
  assert.equal(wordMatcher.evaluate('  TiGeR  ', 'tiger').status, 'correct');
  assert.equal(wordMatcher.evaluate('CAFÉ!!', 'cafe').status, 'correct');
  assert.equal(
    wordMatcher.evaluate('  flying   TURTLE! ', 'flying turtle').status,
    'correct'
  );
  // Conservative partial matching
  assert.equal(wordMatcher.evaluate('tigr', 'tiger').status, 'close');
  assert.equal(wordMatcher.evaluate('turtle', 'flying turtle').status, 'close');
  // Avoid false positives for unrelated words
  assert.equal(wordMatcher.evaluate('chair', 'table').status, 'incorrect');
  assert.equal(wordMatcher.evaluate('cat', 'elephant').status, 'incorrect');
  assert.equal(
    wordMatcher.evaluate('tigr', 'tiger', { enablePartialMatch: false }).status,
    'incorrect'
  );
});

test('Phase 5 chat, validation, guessing, scoring, leaderboard, all_guessed early end, timer cleanup, and game over', async () => {
  const ctx = await startTestServer({
    gameTiming: {
      wordSelectionMs: 2500,
      drawTimeMsOverride: 2500,
      turnEndMs: 120,
      tickIntervalMs: 250,
    },
  });

  const clients: ClientSocket[] = [];
  try {
    const p1 = await connectClient(ctx.port);
    const p2 = await connectClient(ctx.port);
    const p3 = await connectClient(ctx.port);
    const spectator = await connectClient(ctx.port);
    clients.push(p1, p2, p3, spectator);

    // Setup 3 active players + 1 spectator
    const createdP = waitForEvent<any>(p1, 'room_created');
    p1.emit('create_room', {
      playerName: 'Alice',
      visibility: 'public',
      settings: { rounds: 2, wordChoices: 3, hints: 0, allowSpectators: true },
    });
    const created = await createdP;
    const roomCode: string = created.room.code;

    for (const [idx, c] of [p2, p3].entries()) {
      const jp = waitForEvent<any>(c, 'room_joined');
      c.emit('join_room', { roomCode, playerName: idx === 0 ? 'Bob' : 'Charlie' });
      await jp;
    }

    const specJoinP = waitForEvent<any>(spectator, 'room_joined');
    spectator.emit('join_room', { roomCode, playerName: 'Spec', role: 'spectator' });
    await specJoinP;

    // 1. General chat between multiple players
    const chatB = waitForEvent<ChatMessage>(p2, 'chat_message', (m) => m.type === 'chat');
    const chatC = waitForEvent<ChatMessage>(p3, 'chat_message', (m) => m.type === 'chat');
    p1.emit('chat', { message: 'Hello <script>everyone</script>!' });
    const [msgB, msgC] = await Promise.all([chatB, chatC]);
    assert.equal(msgB.senderName, 'Alice');
    assert.equal(msgB.content, 'Hello scripteveryone/script!');
    assert.ok(msgB.timestamp);
    assert.ok(msgB.senderAvatar);
    assert.equal(msgC.content, msgB.content);

    // 3 & 4. Empty message and excessive length rejection
    const emptyErrP = waitForEvent<{ message: string }>(p1, 'room_error');
    p1.emit('chat', { message: '   ' });
    assert.match((await emptyErrP).message, /empty/i);

    const longErrP = waitForEvent<{ message: string }>(p1, 'room_error');
    p1.emit('chat', { message: 'x'.repeat(121) });
    assert.match((await longErrP).message, /120/i);

    // Ready all 3 active players & start game
    for (const c of [p1, p2, p3]) {
      const rp = waitForEvent<any>(p1, 'player_ready');
      c.emit('player_ready');
      await rp;
    }

    const opts1P = waitForEvent<WordOptionsPayload>(p1, 'word_options');
    p1.emit('start_game');
    const opts1 = await opts1P;
    const secret1 = opts1.options[0];

    const wc1P = waitForEvent<any>(p2, 'word_chosen');
    p1.emit('word_chosen', { word: secret1 });
    await wc1P;

    // 24. Secret word blocked in general chat
    const leakErrP = waitForEvent<{ message: string }>(p2, 'room_error');
    p2.emit('chat', { message: secret1 });
    assert.match((await leakErrP).message, /secret word/i);

    // 12. Drawer cannot guess
    const drawerGuessRejectP = waitForEvent<GuessResultPayload>(p1, 'guess_result');
    p1.emit('guess', { text: secret1 });
    const drawerReject = await drawerGuessRejectP;
    assert.equal(drawerReject.accepted, false);
    assert.equal(drawerReject.status, 'rejected');

    // 13. Spectators cannot earn points
    const specRejectP = waitForEvent<GuessResultPayload>(spectator, 'guess_result');
    spectator.emit('guess', { text: secret1 });
    const specReject = await specRejectP;
    assert.equal(specReject.accepted, false);
    assert.equal(specReject.status, 'rejected');

    // 10. Incorrect guess broadcasts guess_incorrect chat_message
    const wrongResultP = waitForEvent<GuessResultPayload>(p2, 'guess_result');
    const wrongChatP = waitForEvent<ChatMessage>(
      p3,
      'chat_message',
      (m) => m.type === 'guess_incorrect'
    );
    p2.emit('guess', { text: 'zzzzunrelated' });
    const [wrongRes, wrongChat] = await Promise.all([wrongResultP, wrongChatP]);
    assert.equal(wrongRes.status, 'incorrect');
    assert.equal(wrongChat.content, 'zzzzunrelated');

    // 9. Close partial match gives private close feedback without leaking to room chat
    const closeWord =
      secret1.length >= 2 ? `${secret1.slice(0, secret1.length - 1)}q` : `${secret1}q`;
    if (wordMatcher.evaluate(closeWord, secret1).status === 'close') {
      const closeResP = waitForEvent<GuessResultPayload>(p2, 'guess_result');
      const closePrivateChatP = waitForEvent<ChatMessage>(
        p2,
        'chat_message',
        (m) => m.type === 'close_guess'
      );
      p2.emit('guess', { text: closeWord });
      const [closeRes, closeChat] = await Promise.all([closeResP, closePrivateChatP]);
      assert.equal(closeRes.status, 'close');
      assert.match(closeChat.content, /close/i);
    }

    // 5, 6, 7, 11, 15, 17, 18, 19. First correct guess (case-insensitive + whitespace)
    const p2CorrectResP = waitForEvent<GuessResultPayload>(p2, 'guess_result');
    const correctBroadcastP = waitForEvent<CorrectGuessPayload>(p3, 'correct_guess');
    const playerGuessedP = waitForEvent<PlayerGuessedPayload>(p1, 'player_guessed');
    const scoreUpdate1P = waitForEvent<ScoreUpdatePayload>(p3, 'score_update');
    const lbUpdate1P = waitForEvent<LeaderboardUpdatePayload>(p1, 'leaderboard_update');
    const correctChatP = waitForEvent<ChatMessage>(
      p3,
      'chat_message',
      (m) => m.type === 'guess_correct'
    );

    p2.emit('guess', { text: `  ${secret1.toUpperCase()}  ` });

    const [p2Res, cg1, pg1, su1, lb1, cChat1] = await Promise.all([
      p2CorrectResP,
      correctBroadcastP,
      playerGuessedP,
      scoreUpdate1P,
      lbUpdate1P,
      correctChatP,
    ]);

    assert.equal(p2Res.status, 'correct');
    assert.ok((p2Res.pointsAwarded ?? 0) > 100);
    assert.equal(cg1.username, 'Bob');
    assert.equal(cg1.guessOrder, 1);
    assert.ok(cg1.drawerPointsAwarded > 0);
    assert.equal(pg1.hasGuessed, true);
    assert.equal(su1.score, p2Res.pointsAwarded);
    assert.ok(su1.drawerScore > 0);
    assert.equal(lb1.leaderboard.some((e) => e.username === 'Spec'), false);
    assert.equal(cChat1.content.toLowerCase().includes(secret1.toLowerCase()), false);

    // 14. Duplicate correct guess by Bob is rejected and awards 0 extra points
    const dupResP = waitForEvent<GuessResultPayload>(p2, 'guess_result');
    p2.emit('guess', { text: secret1 });
    const dupRes = await dupResP;
    assert.equal(dupRes.accepted, false);
    assert.equal(dupRes.status, 'rejected');

    // 16, 20, 21. Second correct guess (Charlie) -> lower points than 1st, triggers all_guessed early end
    const p3CorrectResP = waitForEvent<GuessResultPayload>(p3, 'guess_result');
    const allGuessedP = waitForEvent<AllGuessedPayload>(p1, 'all_guessed');
    const roundEnd1P = waitForEvent<RoundEndPayload>(p2, 'round_end');

    p3.emit('guess', { text: secret1 });

    const [p3Res, allGuessed, roundEnd1] = await Promise.all([
      p3CorrectResP,
      allGuessedP,
      roundEnd1P,
    ]);

    assert.equal(p3Res.status, 'correct');
    assert.ok((p3Res.pointsAwarded ?? 0) > 0);
    assert.ok((p2Res.pointsAwarded ?? 0) > (p3Res.pointsAwarded ?? 0));
    assert.equal(allGuessed.round, 1);
    assert.equal(roundEnd1.reason, 'all_guessed');
    assert.equal(roundEnd1.revealedWord, secret1);

    // Complete remaining 5 turns quickly via all_guessed until game_over
    const gameOverP = waitForEvent<GameOverPayload>(p1, 'game_over', undefined, 8000);
    const socketByName: Record<string, ClientSocket> = {
      Alice: p1,
      Bob: p2,
      Charlie: p3,
    };

    for (let turn = 2; turn <= 6; turn += 1) {
      const rsP = waitForEvent<RoundStartPayload>(p1, 'round_start');
      const optsTurnP = Promise.race(
        [p1, p2, p3].map((sock) =>
          waitForEvent<WordOptionsPayload>(sock, 'word_options', undefined, 5000).then(
            (opts) => ({ sock, opts })
          )
        )
      );

      const [rs, { sock: drawerSocket, opts }] = await Promise.all([rsP, optsTurnP]);
      assert.equal(socketByName[rs.drawerName], drawerSocket);
      const word = opts.options[0];

      const wcDone = waitForEvent<any>(p1, 'word_chosen');
      drawerSocket.emit('word_chosen', { word });
      await wcDone;

      const endDone = waitForEvent<RoundEndPayload>(p1, 'round_end');
      for (const [name, sock] of Object.entries(socketByName)) {
        if (name !== rs.drawerName) {
          sock.emit('guess', { text: word });
        }
      }
      const endPayload = await endDone;
      assert.equal(endPayload.reason, 'all_guessed');
    }

    // 23. Game over displays final winner and rankings (excluding spectator)
    const gameOver = await gameOverP;
    assert.equal(gameOver.reason, 'rounds_completed');
    assert.ok(gameOver.winner && gameOver.winner.score > 0);
    assert.equal(gameOver.rankings.length, 3);
    assert.equal(gameOver.rankings[0].rank, 1);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});

test('Phase 5 disconnect during guessing triggers all_guessed when remaining eligible guessers have answered', async () => {
  const ctx = await startTestServer({
    reconnectGraceMs: 120,
    gameTiming: {
      wordSelectionMs: 2500,
      drawTimeMsOverride: 4000,
      turnEndMs: 120,
      tickIntervalMs: 250,
    },
  });

  const clients: ClientSocket[] = [];
  try {
    const p1 = await connectClient(ctx.port);
    const p2 = await connectClient(ctx.port);
    const p3 = await connectClient(ctx.port);
    clients.push(p1, p2, p3);

    const createdP = waitForEvent<any>(p1, 'room_created');
    p1.emit('create_room', {
      playerName: 'Alice',
      visibility: 'public',
      settings: { rounds: 2, wordChoices: 2, hints: 0, gameMode: 'combination' },
    });
    const created = await createdP;
    const roomCode: string = created.room.code;

    for (const [idx, c] of [p2, p3].entries()) {
      const jp = waitForEvent<any>(c, 'room_joined');
      c.emit('join_room', { roomCode, playerName: idx === 0 ? 'Bob' : 'Charlie' });
      await jp;
    }

    for (const c of [p1, p2, p3]) {
      const rp = waitForEvent<any>(p1, 'player_ready');
      c.emit('player_ready');
      await rp;
    }

    const optsP = waitForEvent<WordOptionsPayload>(p1, 'word_options');
    p1.emit('start_game');
    const opts = await optsP;
    const comboWord = opts.options[0];
    assert.ok(comboWord.includes(' '));

    const wcP = waitForEvent<any>(p2, 'word_chosen');
    p1.emit('word_chosen', { word: comboWord });
    await wcP;

    // 8. Combination word matching
    const bobResP = waitForEvent<GuessResultPayload>(p2, 'guess_result');
    p2.emit('guess', { text: `  ${comboWord.replace(' ', '   ')}  ` });
    assert.equal((await bobResP).status, 'correct');

    // 22. Unguessed player (Charlie) disconnects -> remaining eligible guesser (Bob) already guessed -> all_guessed!
    const allGuessedP = waitForEvent<AllGuessedPayload>(p1, 'all_guessed');
    const roundEndP = waitForEvent<RoundEndPayload>(p2, 'round_end');
    p3.disconnect();

    const [allGuessed, roundEnd] = await Promise.all([allGuessedP, roundEndP]);
    assert.equal(allGuessed.round, 1);
    assert.equal(roundEnd.reason, 'all_guessed');
    assert.equal(roundEnd.revealedWord, comboWord);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});
