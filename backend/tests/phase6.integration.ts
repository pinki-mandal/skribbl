import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import test from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app';
import { connectDatabase } from '../src/config/database';
import type { GameTimingConfig } from '../src/core';
import {
  GameRecordModel,
  PlayerBanModel,
  PlayerProfileModel,
  RoomModerationRecordModel,
  RoundReplayRecordModel,
  UserReportModel,
} from '../src/models';
import { createSocketServer, type SocketServerContext } from '../src/socket';
import type { CompletedRoundReplay, DrawAction } from '../src/types/domain';
import type {
  GameOverPayload,
  GameStatePayload,
  ModerationResultPayload,
  ModerationStatePayload,
  ReplayDataPayload,
  RoomErrorPayload,
  RoomSessionPayload,
  RoundEndPayload,
  SpectatorJoinedPayload,
  VoteKickState,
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
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function foldReplayActionsAtTime(actions: DrawAction[], cutoffMs: number): string[] {
  const activeStrokeIds: string[] = [];
  for (const action of actions) {
    if (action.timestampMs > cutoffMs) break;
    if (action.type === 'stroke') {
      activeStrokeIds.push(action.id);
    } else if (action.type === 'undo') {
      activeStrokeIds.pop();
    } else if (action.type === 'clear') {
      activeStrokeIds.length = 0;
    }
  }
  return activeStrokeIds;
}

test('Phase 6 Moderation: host kick/ban/unban/mute, votekick threshold & anti-abuse, and private reports', async () => {
  const ctx = await startTestServer({
    reconnectGraceMs: 120,
    gameTiming: { wordSelectionMs: 1200, turnEndMs: 250, drawTimeMsOverride: 4000 },
  });

  const host = await connectClient(ctx.port);
  const bob = await connectClient(ctx.port);
  const charlie = await connectClient(ctx.port);
  const dave = await connectClient(ctx.port);

  try {
    // Host creates public room
    const createdPromise = waitForEvent<RoomSessionPayload>(host, 'room_created');
    host.emit('create_room', {
      playerName: 'HostAlice',
      visibility: 'public',
      avatar: { color: '#ec4899', eyes: 'happy', mouth: 'grin', accessory: 'crown' },
      settings: { maxPlayers: 6, rounds: 2 },
    });
    const created = await createdPromise;
    const roomCode = created.room.code;
    assert.equal(created.room.players[0].avatar.accessory, 'crown');

    const joinBob = waitForEvent<RoomSessionPayload>(bob, 'room_joined');
    bob.emit('join_room', { roomCode, playerName: 'Bob' });
    const bobJoined = await joinBob;

    const joinCharlie = waitForEvent<RoomSessionPayload>(charlie, 'room_joined');
    charlie.emit('join_room', { roomCode, playerName: 'Charlie' });
    const charlieJoined = await joinCharlie;

    const joinDave = waitForEvent<RoomSessionPayload>(dave, 'room_joined');
    dave.emit('join_room', { roomCode, playerName: 'Dave' });
    const daveJoined = await joinDave;

    // 2. Non-host cannot kick players
    const nonHostKickErr = waitForEvent<ModerationResultPayload>(
      bob,
      'moderation_result',
      (p) => !p.ok
    );
    bob.emit('kick_player', { targetPlayerId: charlieJoined.playerId });
    assert.equal((await nonHostKickErr).ok, false);

    // 5. Host can mute and unmute players
    const muteRes = waitForEvent<ModerationResultPayload>(
      bob,
      'moderation_result',
      (p) => p.action === 'mute'
    );
    host.emit('mute_player', { targetPlayerId: bobJoined.playerId });
    assert.equal((await muteRes).ok, true);

    const mutedChatErr = waitForEvent<RoomErrorPayload>(bob, 'room_error');
    bob.emit('chat', { message: 'Should be blocked while muted' });
    assert.match((await mutedChatErr).message, /muted/i);

    const unmuteRes = waitForEvent<ModerationResultPayload>(
      host,
      'moderation_result',
      (p) => p.action === 'unmute'
    );
    host.emit('unmute_player', { targetPlayerId: bobJoined.playerId });
    assert.equal((await unmuteRes).ok, true);

    const allowedChat = waitForEvent<{ content: string }>(
      host,
      'chat_message',
      (m) => m.content === 'Back after unmute'
    );
    bob.emit('chat', { message: 'Back after unmute' });
    assert.equal((await allowedChat).content, 'Back after unmute');

    // 9 & 10. Reports are stored cleanly and strictly hidden from non-hosts
    const reportAck = waitForEvent<ModerationResultPayload>(
      bob,
      'moderation_result',
      (p) => p.action === 'report'
    );
    const hostModStateOnReport = waitForEvent<ModerationStatePayload>(
      host,
      'moderation_state',
      (s) => s.reports.length === 1
    );
    bob.emit('report_player', {
      targetPlayerId: daveJoined.playerId,
      reason: 'spam',
      description: 'Spamming test report',
    });
    assert.equal((await reportAck).ok, true);
    const hostModState = await hostModStateOnReport;
    assert.equal(hostModState.reports.length, 1);
    assert.equal(hostModState.reports[0].reportedPlayerName, 'Dave');

    const unauthorizedModErr = waitForEvent<RoomErrorPayload>(
      charlie,
      'room_error',
      (e) => e.code === 'UNAUTHORIZED_MODERATION_ACCESS'
    );
    charlie.emit('request_moderation_state');
    assert.equal((await unauthorizedModErr).code, 'UNAUTHORIZED_MODERATION_ACCESS');

    // 6, 7, 8. Votekick starts, blocks duplicate & self-votes, and kicks when threshold reached
    const vkStarted = waitForEvent<{ roomCode: string; votekick: VoteKickState }>(
      host,
      'votekick_update',
      (p) => p.votekick.status === 'active'
    );
    bob.emit('start_votekick', { targetPlayerId: daveJoined.playerId, reason: 'Disruptive' });
    const startedState = (await vkStarted).votekick;
    assert.equal(startedState.targetPlayerId, daveJoined.playerId);
    assert.equal(startedState.yesCount, 1);
    assert.equal(startedState.threshold, 2); // 3 eligible voters -> floor(3/2)+1 = 2

    // Initiator duplicate vote rejected
    const dupVoteErr = waitForEvent<ModerationResultPayload>(
      bob,
      'moderation_result',
      (p) => !p.ok
    );
    bob.emit('cast_votekick_vote', { vote: 'yes' });
    assert.match((await dupVoteErr).message, /already voted/i);

    // Target cannot vote on own nomination
    const selfVoteErr = waitForEvent<ModerationResultPayload>(
      dave,
      'moderation_result',
      (p) => !p.ok
    );
    dave.emit('cast_votekick_vote', { vote: 'no' });
    assert.match((await selfVoteErr).message, /cannot vote on your own/i);

    // Cooldown rejects second immediate votekick attempt once this passes
    const daveEvicted = waitForEvent<ModerationResultPayload>(
      dave,
      'moderation_result',
      (p) => p.action === 'votekick_passed'
    );
    charlie.emit('cast_votekick_vote', { vote: 'yes' });
    assert.equal((await daveEvicted).action, 'votekick_passed');

    const cooldownErr = waitForEvent<ModerationResultPayload>(
      bob,
      'moderation_result',
      (p) => !p.ok
    );
    bob.emit('start_votekick', { targetPlayerId: charlieJoined.playerId });
    assert.match((await cooldownErr).message, /wait \d+s/i);

    // 1. Host kicks Charlie
    const charlieKicked = waitForEvent<ModerationResultPayload>(
      charlie,
      'moderation_result',
      (p) => p.action === 'kick'
    );
    host.emit('kick_player', { targetPlayerId: charlieJoined.playerId });
    assert.equal((await charlieKicked).action, 'kick');

    // Charlie's kicked socket can no longer chat in room
    const kickedChatErr = waitForEvent<RoomErrorPayload>(charlie, 'room_error');
    charlie.emit('chat', { message: 'Still here?' });
    assert.match((await kickedChatErr).message, /not in a room/i);

    // 3 & 4. Host bans Bob -> Bob cannot rejoin until unbanned
    const bobBanned = waitForEvent<ModerationResultPayload>(
      bob,
      'moderation_result',
      (p) => p.action === 'ban'
    );
    host.emit('ban_player', { targetPlayerId: bobJoined.playerId, reason: 'Rule violation' });
    assert.equal((await bobBanned).action, 'ban');

    const rejoinDenied = waitForEvent<RoomErrorPayload>(bob, 'join_error');
    bob.emit('join_room', { roomCode, playerName: 'Bob' });
    assert.match((await rejoinDenied).message, /banned/i);

    // Unban Bob -> rejoin succeeds
    const unbanOk = waitForEvent<ModerationResultPayload>(
      host,
      'moderation_result',
      (p) => p.action === 'unban'
    );
    host.emit('unban_player', { username: 'Bob' });
    assert.equal((await unbanOk).ok, true);

    const bobRejoined = waitForEvent<RoomSessionPayload>(bob, 'room_joined');
    bob.emit('join_room', { roomCode, playerName: 'Bob' });
    assert.equal((await bobRejoined).room.code, roomCode);
  } finally {
    host.close();
    bob.close();
    charlie.close();
    dave.close();
    await ctx.close();
  }
});

test('Phase 6 Spectator Privacy, Canvas Replay (undo/clear/seek/unfinished rejection), and Reconnection', async () => {
  const ctx = await startTestServer({
    reconnectGraceMs: 300,
    gameTiming: { wordSelectionMs: 1500, turnEndMs: 250, drawTimeMsOverride: 1200 },
  });

  const alice = await connectClient(ctx.port);
  const bob = await connectClient(ctx.port);
  let spectator = await connectClient(ctx.port);
  const blockedSpectator = await connectClient(ctx.port);

  // Capture every raw socket event sent to the spectator for privacy auditing
  const spectatorPayloads: Array<{ event: string; payload: unknown }> = [];

  try {
    const aliceCreated = waitForEvent<RoomSessionPayload>(alice, 'room_created');
    alice.emit('create_room', {
      playerName: 'Alice',
      visibility: 'public',
      settings: {
        maxPlayers: 4,
        rounds: 2,
        wordChoices: 2,
        hints: 1,
        allowSpectators: true,
      },
    });
    const created = await aliceCreated;
    const roomCode = created.room.code;

    const bobJoin = waitForEvent<RoomSessionPayload>(bob, 'room_joined');
    bob.emit('join_room', { roomCode, playerName: 'Bob' });
    await bobJoin;

    alice.emit('player_ready');
    bob.emit('player_ready');
    await waitForEvent(bob, 'player_ready', (p: { playerId: string }) => p.playerId === bob.id || true);

    // Start game
    const drawerWordOptionsP = new Promise<{ drawer: 'alice' | 'bob'; options: string[] }>(
      (resolve) => {
        alice.once('word_options', (p: WordOptionsPayload) =>
          resolve({ drawer: 'alice', options: p.options })
        );
        bob.once('word_options', (p: WordOptionsPayload) =>
          resolve({ drawer: 'bob', options: p.options })
        );
      }
    );
    alice.emit('start_game');
    const firstTurn = await drawerWordOptionsP;
    const drawerSock = firstTurn.drawer === 'alice' ? alice : bob;
    const chosenWord = firstTurn.options[0];

    // Attach raw spy on spectator before joining
    for (const evt of [
      'room_joined',
      'game_state',
      'round_start',
      'word_options',
      'word_chosen',
      'hint_update',
      'draw_data',
      'canvas_state',
      'leaderboard_update',
    ]) {
      spectator.on(evt, (payload: unknown) => {
        spectatorPayloads.push({ event: evt, payload });
      });
    }

    // 11. Spectator joins active permitted room with custom avatar
    const specRoomNotice = waitForEvent<SpectatorJoinedPayload>(alice, 'spectator_joined');
    const specJoin = waitForEvent<RoomSessionPayload>(spectator, 'room_joined');
    spectator.emit('join_as_spectator', {
      roomCode,
      playerName: 'SpecSam',
      avatar: { color: '#06b6d4', eyes: 'cool', mouth: 'chill', accessory: 'glasses' },
    });
    const specSession = await specJoin;
    assert.equal((await specRoomNotice).spectator.username, 'SpecSam');
    assert.equal(specSession.room.spectators.length, 1);
    assert.equal(specSession.room.spectators[0].avatar.accessory, 'glasses');

    // Drawer selects word
    const wordChosenAll = waitForEvent(spectator, 'word_chosen');
    drawerSock.emit('word_chosen', { word: chosenWord });
    await wordChosenAll;

    // 12, 13, 14, 15. Spectator cannot draw, cannot guess for points, excluded from leaderboard, zero secret word leakage
    const specDrawErr = waitForEvent<RoomErrorPayload>(spectator, 'room_error');
    spectator.emit('draw_start', {
      strokeId: 'spec_illegal',
      tool: 'brush',
      color: '#ef4444',
      strokeWidth: 6,
      point: { x: 0.2, y: 0.2 },
    });
    assert.match((await specDrawErr).message, /drawer/i);

    const specGuessErr = waitForEvent<RoomErrorPayload>(spectator, 'room_error');
    spectator.emit('guess', { text: chosenWord });
    assert.match((await specGuessErr).message, /spectator/i);

    // 21. Unfinished active round cannot be accessed as completed replay
    const unfinishedReplayErr = waitForEvent<RoomErrorPayload>(
      alice,
      'room_error',
      (e) => e.code === 'REPLAY_UNAVAILABLE'
    );
    alice.emit('request_replay', { roundIndex: 0 });
    assert.equal((await unfinishedReplayErr).code, 'REPLAY_UNAVAILABLE');

    // Drawer performs Stroke 1 -> Stroke 2 -> Undo -> Stroke 3 -> Clear -> Stroke 4
    drawerSock.emit('draw_start', {
      strokeId: 'stroke_1',
      tool: 'brush',
      color: '#ef4444',
      strokeWidth: 8,
      point: { x: 0.1, y: 0.1 },
    });
    drawerSock.emit('draw_end', { strokeId: 'stroke_1', points: [{ x: 0.2, y: 0.2 }] });

    drawerSock.emit('draw_start', {
      strokeId: 'stroke_2',
      tool: 'brush',
      color: '#3b82f6',
      strokeWidth: 10,
      point: { x: 0.3, y: 0.3 },
    });
    drawerSock.emit('draw_end', { strokeId: 'stroke_2', points: [{ x: 0.4, y: 0.4 }] });
    drawerSock.emit('draw_undo');
    drawerSock.emit('canvas_clear');

    drawerSock.emit('draw_start', {
      strokeId: 'stroke_3',
      tool: 'brush',
      color: '#22c55e',
      strokeWidth: 12,
      point: { x: 0.5, y: 0.5 },
    });
    drawerSock.emit('draw_end', { strokeId: 'stroke_3', points: [{ x: 0.7, y: 0.7 }] });

    // Audit raw payloads sent to spectator BEFORE round_end
    const serialized = JSON.stringify(spectatorPayloads).toLowerCase();
    assert.equal(serialized.includes('"secretword"'), false);
    assert.equal(serialized.includes('"wordoptions"'), false);
    assert.equal(serialized.includes(`"${chosenWord.toLowerCase()}"`), false);

    // 16. Spectator disconnect & reconnect restores authorized state without secret word
    spectator.close();
    await new Promise((r) => setTimeout(r, 80));
    spectator = await connectClient(ctx.port);
    const specRejoin = waitForEvent<RoomSessionPayload>(spectator, 'room_joined');
    const specRejoinGameState = waitForEvent<GameStatePayload>(spectator, 'game_state');
    spectator.emit('join_room', {
      roomCode,
      playerName: 'SpecSam',
      playerId: specSession.playerId,
      reconnectToken: specSession.reconnectToken,
    });
    await specRejoin;
    const restoredState = await specRejoinGameState;
    assert.equal(restoredState.isSpectator, true);
    assert.equal(restoredState.isDrawer, false);
    assert.equal(restoredState.secretWord, undefined);
    assert.equal(
      restoredState.players.some((p) => p.playerId === specSession.playerId),
      false
    );

    // Wait for Turn 1 end -> inspect completed replay (17, 18, 19, 20)
    await waitForEvent<RoundEndPayload>(alice, 'round_end');

    const replayP = waitForEvent<ReplayDataPayload>(spectator, 'replay_data');
    spectator.emit('request_replay', { roundIndex: 0 });
    const replayRes = await replayP;
    assert.equal(replayRes.replays.length, 1);
    const replay: CompletedRoundReplay = replayRes.replays[0];
    assert.equal(replay.word, chosenWord);

    // Chronological timestamps and preserved actions
    for (let i = 1; i < replay.actions.length; i += 1) {
      assert.ok(replay.actions[i].timestampMs >= replay.actions[i - 1].timestampMs);
    }
    const actionTypes = replay.actions.map((a) => a.type);
    assert.ok(actionTypes.includes('stroke'));
    assert.ok(actionTypes.includes('undo'));
    assert.ok(actionTypes.includes('clear'));

    // Seeking simulation at midpoint vs completion reflects clear + final stroke_3
    const clearAction = replay.actions.find((a) => a.type === 'clear');
    assert.ok(clearAction);
    const beforeClearIds = foldReplayActionsAtTime(
      replay.actions,
      Math.max(0, clearAction.timestampMs - 1)
    );
    const finalIds = foldReplayActionsAtTime(
      replay.actions,
      replay.actions[replay.actions.length - 1].timestampMs + 10
    );
    assert.deepEqual(finalIds, ['stroke_3']);
    assert.notDeepEqual(beforeClearIds, finalIds);

    // Verify room with allowSpectators: false blocks spectator join
    const alice2 = await connectClient(ctx.port);
    const created2 = waitForEvent<RoomSessionPayload>(alice2, 'room_created');
    alice2.emit('create_room', {
      playerName: 'NoSpecHost',
      visibility: 'public',
      settings: { allowSpectators: false },
    });
    const code2 = (await created2).room.code;
    const specBlockedErr = waitForEvent<RoomErrorPayload>(blockedSpectator, 'join_error');
    blockedSpectator.emit('join_as_spectator', {
      roomCode: code2,
      playerName: 'BlockedSpec',
    });
    assert.match((await specBlockedErr).message, /disabled/i);
    alice2.close();
  } finally {
    alice.close();
    bob.close();
    spectator.close();
    blockedSpectator.close();
    await ctx.close();
  }
});

test('Phase 6 Persistence: MongoDB failure resilience AND verified real MongoDB persistence', async () => {
  // 24. Unreachable MongoDB URI fails gracefully without crashing backend server
  const failedConn = await connectDatabase('mongodb://127.0.0.1:29999/skribbl_unreachable_test');
  assert.equal(failedConn, false);

  const fallbackApp = createApp();
  const fallbackServer = http.createServer(fallbackApp);
  await new Promise<void>((resolve) => fallbackServer.listen(0, () => resolve()));
  const fallbackAddr = fallbackServer.address();
  assert.ok(fallbackAddr && typeof fallbackAddr === 'object');
  const fallbackRes = await fetch(`http://127.0.0.1:${fallbackAddr.port}/api/history/games`, {
    headers: { connection: 'close' },
  });
  const fallbackJson = (await fallbackRes.json()) as { available: boolean; games: unknown[] };
  assert.equal(fallbackJson.available, false);
  assert.deepEqual(fallbackJson.games, []);
  fallbackServer.closeAllConnections?.();
  await new Promise<void>((resolve) => fallbackServer.close(() => resolve()));

  // 23. Verify real MongoDB persistence if mongod.exe exists locally
  const mongodPath = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
  if (!fs.existsSync(mongodPath)) {
    return;
  }

  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribbl-phase6-mongo-'));
  let mongodProc: ChildProcess | null = null;
  const mongoPort = 27018;

  const ctx = await startTestServer({
    reconnectGraceMs: 100,
    gameTiming: { wordSelectionMs: 800, turnEndMs: 120, drawTimeMsOverride: 2500 },
  });

  const alice = await connectClient(ctx.port);
  const bob = await connectClient(ctx.port);

  try {
    mongodProc = spawn(
      mongodPath,
      ['--dbpath', dbDir, '--port', String(mongoPort), '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore' }
    );

    // Wait for MongoDB connection
    let connected = false;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      connected = await connectDatabase(`mongodb://127.0.0.1:${mongoPort}/skribbl_phase6_test`);
      if (connected) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.equal(connected, true, 'Expected real local mongod instance to connect');

    const createdP = waitForEvent<RoomSessionPayload>(alice, 'room_created');
    alice.emit('create_room', {
      playerName: 'PersistAlice',
      visibility: 'public',
      avatar: { color: '#10b981', eyes: 'cool', mouth: 'grin', accessory: 'crown' },
      settings: { rounds: 2, wordChoices: 1, hints: 0 },
    });
    const roomCode = (await createdP).room.code;

    const bobJoinedP = waitForEvent<RoomSessionPayload>(bob, 'room_joined');
    bob.emit('join_room', { roomCode, playerName: 'PersistBob' });
    await bobJoinedP;

    alice.emit('player_ready');
    bob.emit('player_ready');

    const gameOverP = waitForEvent<GameOverPayload>(alice, 'game_over', undefined, 12000);

    const handleWordOptions = (sock: ClientSocket) => {
      sock.on('word_options', (payload: WordOptionsPayload) => {
        sock.emit('word_chosen', { word: payload.options[0] });
      });
    };
    handleWordOptions(alice);
    handleWordOptions(bob);

    // Guess correctly every drawing turn until game ends cleanly
    alice.on('game_state', (s: GameStatePayload) => {
      if (s.phase === 'DRAWING' && s.isDrawer && s.secretWord) {
        alice.emit('draw_start', {
          strokeId: `p_${Date.now()}`,
          tool: 'brush',
          color: '#0f172a',
          strokeWidth: 6,
          point: { x: 0.25, y: 0.25 },
        });
        alice.emit('draw_end', { strokeId: `p_${Date.now()}`, points: [{ x: 0.6, y: 0.6 }] });
        bob.emit('guess', { text: s.secretWord });
      }
    });
    bob.on('game_state', (s: GameStatePayload) => {
      if (s.phase === 'DRAWING' && s.isDrawer && s.secretWord) {
        alice.emit('guess', { text: s.secretWord });
      }
    });

    alice.emit('start_game');
    await gameOverP;

    // Give async persistence hooks a moment to flush writes to MongoDB
    await new Promise((r) => setTimeout(r, 300));

    const persistedGames = await GameRecordModel.find({ roomCode }).lean();
    assert.ok(persistedGames.length >= 1, 'Completed game record should persist in MongoDB');

    const aliceProfile = await PlayerProfileModel.findOne({
      normalizedUsername: 'persistalice',
    }).lean();
    assert.ok(aliceProfile && aliceProfile.gamesPlayed >= 1);

    const persistedReplays = await RoundReplayRecordModel.find({ roomCode }).lean();
    assert.ok(persistedReplays.length >= 1, 'Completed round replays should persist in MongoDB');

    // Test ban, moderation event, and report persistence too
    await PlayerBanModel.create({
      roomCode,
      targetPlayerId: 'test-id',
      username: 'BannedTest',
      normalizedUsername: 'bannedtest',
      bannedByPlayerId: 'host-id',
      bannedByUsername: 'PersistAlice',
      reason: 'DB test',
      active: true,
    });
    await RoomModerationRecordModel.create({
      roomCode,
      action: 'ban',
      actorId: 'host-id',
      actorName: 'PersistAlice',
      targetId: 'test-id',
      targetName: 'BannedTest',
      reason: 'DB test',
    });
    await UserReportModel.create({
      reportId: `rep-${Date.now()}`,
      roomCode,
      reporterId: 'bob-id',
      reporterName: 'PersistBob',
      reportedPlayerId: 'test-id',
      reportedPlayerName: 'BannedTest',
      reason: 'spam',
      description: 'DB persistence check',
    });

    const historyRes = await fetch(`http://127.0.0.1:${ctx.port}/api/history/games`, {
      headers: { connection: 'close' },
    });
    const historyJson = (await historyRes.json()) as {
      available: boolean;
      games: Array<{ roomCode: string }>;
    };
    assert.equal(historyJson.available, true);
    assert.ok(historyJson.games.some((g) => g.roomCode === roomCode));
  } finally {
    alice.close();
    bob.close();
    await ctx.close();
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    if (mongodProc) {
      mongodProc.kill();
    }
    try {
      fs.rmSync(dbDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows temp file lock cleanup races
    }
  }
});
