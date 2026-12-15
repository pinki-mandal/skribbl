import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createApp } from '../src/app';
import { createSocketServer, type SocketServerContext } from '../src/socket';

const require = createRequire(__filename);
const { io: createClient } = require(
  path.resolve(__dirname, '../../frontend/node_modules/socket.io-client')
);

type ClientSocket = ReturnType<typeof createClient>;

function waitForEvent<T>(socket: ClientSocket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);

    const handler = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };

    socket.once(event, handler);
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

async function startTestServer(reconnectGraceMs = 250): Promise<{
  server: http.Server;
  socketCtx: SocketServerContext;
  port: number;
  close: () => Promise<void>;
}> {
  const app = createApp();
  const server = http.createServer(app);
  const socketCtx = createSocketServer(server, { reconnectGraceMs });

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

test('Phase 2 full room creation, joining, ready sync, host controls, start validation, and public listing', async () => {
  const ctx = await startTestServer(200);
  const clients: ClientSocket[] = [];

  try {
    const clientA = await connectClient(ctx.port);
    const clientB = await connectClient(ctx.port);
    const clientC = await connectClient(ctx.port);
    clients.push(clientA, clientB, clientC);

    // 1. Player A creates a public room with maxPlayers = 2
    const createdPromise = waitForEvent<any>(clientA, 'room_created');
    const listAfterCreatePromise = waitForEvent<{ rooms: any[] }>(clientC, 'room_list');
    clientA.emit('create_room', {
      playerName: '  Alice <script>  ',
      visibility: 'public',
      settings: { maxPlayers: 2, rounds: 4, drawTimeSeconds: 60 },
    });

    const created = await createdPromise;
    const roomCode = created.room.code;
    assert.match(roomCode, /^[A-Z2-9]{6}$/);
    assert.equal(created.room.players[0].username, 'Alice script');
    assert.equal(created.room.players[0].isHost, true);

    const listAfterCreate = await listAfterCreatePromise;
    assert.equal(listAfterCreate.rooms.some((r) => r.code === roomCode), true);

    // 2. Player B joins using the room code
    const joinedPromise = waitForEvent<any>(clientB, 'room_joined');
    const playerJoinedBroadcast = waitForEvent<any>(clientA, 'player_joined');
    const listAfterFullPromise = waitForEvent<{ rooms: any[] }>(clientC, 'room_list');

    clientB.emit('join_room', { roomCode, playerName: 'Bob' });

    const joined = await joinedPromise;
    const broadcast = await playerJoinedBroadcast;
    assert.equal(joined.room.players.length, 2);
    assert.equal(broadcast.player.username, 'Bob');

    // 13. Full rooms are excluded from public room listing
    const listAfterFull = await listAfterFullPromise;
    assert.equal(listAfterFull.rooms.some((r) => r.code === roomCode), false);

    // 11. Full rooms reject additional players
    const fullRejectPromise = waitForEvent<{ message: string }>(clientC, 'join_error');
    clientC.emit('join_room', { roomCode, playerName: 'Charlie' });
    const fullReject = await fullRejectPromise;
    assert.match(fullReject.message, /full/i);

    // 6. Non-host cannot update settings
    const nonHostSettingsErr = waitForEvent<{ message: string }>(clientB, 'room_error');
    clientB.emit('update_room_settings', { settings: { rounds: 8 } });
    assert.match((await nonHostSettingsErr).message, /host/i);

    // 5. Host can update settings
    const settingsUpdatedA = waitForEvent<any>(clientA, 'room_settings_updated');
    const settingsUpdatedB = waitForEvent<any>(clientB, 'room_settings_updated');
    clientA.emit('update_room_settings', {
      settings: { rounds: 5, gameMode: 'combination', wordCategory: 'animals' },
    });
    const updatedA = await settingsUpdatedA;
    const updatedB = await settingsUpdatedB;
    assert.equal(updatedA.settings.rounds, 5);
    assert.equal(updatedB.settings.gameMode, 'combination');
    assert.equal(updatedB.settings.wordCategory, 'animals');

    // 7. Non-host cannot start the game
    const nonHostStartErr = waitForEvent<{ reason: string }>(clientB, 'game_start_rejected');
    clientB.emit('start_game');
    assert.match((await nonHostStartErr).reason, /host/i);

    // Host cannot start while players are unready
    const unreadyStartErr = waitForEvent<{ reason: string }>(clientA, 'game_start_rejected');
    clientA.emit('start_game');
    assert.match((await unreadyStartErr).reason, /ready/i);

    // 4. Player ready / unready synchronization
    const readyA = waitForEvent<any>(clientB, 'player_ready');
    clientA.emit('player_ready');
    assert.equal((await readyA).isReady, true);

    const readyB = waitForEvent<any>(clientA, 'player_ready');
    clientB.emit('player_ready');
    assert.equal((await readyB).isReady, true);

    const unreadyB = waitForEvent<any>(clientA, 'player_unready');
    clientB.emit('player_unready');
    assert.equal((await unreadyB).isReady, false);

    const reReadyB = waitForEvent<any>(clientA, 'player_ready');
    clientB.emit('player_ready');
    assert.equal((await reReadyB).isReady, true);

    // 8. Host can start after validation passes
    const startedA = waitForEvent<any>(clientA, 'game_start_accepted');
    const startedB = waitForEvent<any>(clientB, 'game_start_accepted');
    clientA.emit('start_game');
    assert.equal((await startedA).phase, 'STARTING');
    assert.equal((await startedB).phase, 'STARTING');

    // Repeated start request is rejected
    const repeatStartErr = waitForEvent<{ reason: string }>(clientA, 'game_start_rejected');
    clientA.emit('start_game');
    assert.match((await repeatStartErr).reason, /already/i);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});

test('Phase 2 private room invite authorization, host transfer, leave, and permanent host disconnect', async () => {
  const ctx = await startTestServer(150);
  const clients: ClientSocket[] = [];

  try {
    const host = await connectClient(ctx.port);
    const intruder = await connectClient(ctx.port);
    const invited = await connectClient(ctx.port);
    const third = await connectClient(ctx.port);
    clients.push(host, intruder, invited, third);

    // Create private room
    const createdPromise = waitForEvent<any>(host, 'room_created');
    host.emit('create_room', {
      playerName: 'HostOne',
      visibility: 'private',
      settings: { maxPlayers: 5 },
    });
    const created = await createdPromise;
    const roomCode: string = created.room.code;
    const invitePath: string = created.room.invitePath;
    const inviteToken = new URL(`http://localhost${invitePath}`).searchParams.get('invite');
    assert.ok(inviteToken && inviteToken.length >= 16);

    // Private room must NOT appear in public room_list
    const listPromise = waitForEvent<{ rooms: any[] }>(intruder, 'room_list');
    intruder.emit('room_list');
    const listPayload = await listPromise;
    assert.equal(listPayload.rooms.some((r) => r.code === roomCode), false);

    // 10. Private room access without invitation authorization is rejected
    const rejectPromise = waitForEvent<{ message: string }>(intruder, 'join_error');
    intruder.emit('join_room', { roomCode, playerName: 'Intruder' });
    const rejected = await rejectPromise;
    assert.match(rejected.message, /invalid|not found/i);

    // 9. Private invitation link works
    const invitedJoinPromise = waitForEvent<any>(invited, 'room_joined');
    invited.emit('join_room', { roomCode, playerName: 'GuestTwo', inviteToken });
    const invitedJoined = await invitedJoinPromise;
    assert.equal(invitedJoined.room.players.length, 2);

    // Duplicate username in same room is rejected
    const dupPromise = waitForEvent<{ message: string }>(third, 'join_error');
    third.emit('join_room', { roomCode, playerName: 'guesttwo', inviteToken });
    assert.match((await dupPromise).message, /already in the room/i);

    // Third player joins cleanly
    const thirdJoinPromise = waitForEvent<any>(third, 'room_joined');
    third.emit('join_room', { roomCode, playerName: 'GuestThree', inviteToken });
    const thirdJoined = await thirdJoinPromise;
    assert.equal(thirdJoined.room.players.length, 3);

    // Explicit leave_room removes GuestThree
    const leftBroadcastHost = waitForEvent<any>(host, 'player_left');
    const leftBroadcastInvited = waitForEvent<any>(invited, 'player_left');
    third.emit('leave_room');
    const leftData = await leftBroadcastHost;
    await leftBroadcastInvited;
    assert.equal(leftData.playerId, thirdJoined.playerId);
    assert.equal(leftData.room.players.length, 2);

    // Explicit transfer_host from HostOne to GuestTwo and back
    const transferToGuestInvited = waitForEvent<any>(invited, 'host_changed');
    const transferToGuestHost = waitForEvent<any>(host, 'host_changed');
    host.emit('transfer_host', { targetPlayerId: invitedJoined.playerId });
    assert.equal((await transferToGuestInvited).newHostId, invitedJoined.playerId);
    await transferToGuestHost;

    const transferBackHost = waitForEvent<any>(host, 'host_changed');
    const transferBackInvited = waitForEvent<any>(invited, 'host_changed');
    invited.emit('transfer_host', { targetPlayerId: created.playerId });
    assert.equal((await transferBackHost).newHostId, created.playerId);
    await transferBackInvited;

    // Host disconnects permanently -> ownership transfers to GuestTwo after grace period
    const connLostPromise = waitForEvent<any>(invited, 'player_connection_changed');
    const hostGonePromise = waitForEvent<any>(invited, 'player_left');
    const hostChangedPromise = waitForEvent<any>(invited, 'host_changed');

    host.disconnect();

    const connLost = await connLostPromise;
    assert.equal(connLost.isConnected, false);

    const hostGone = await hostGonePromise;
    const hostChanged = await hostChangedPromise;
    assert.equal(hostGone.reason, 'disconnected');
    assert.equal(hostChanged.newHostId, invitedJoined.playerId);
    assert.equal(hostChanged.room.hostId, invitedJoined.playerId);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});

test('Phase 2 quick_join joins open public room and reconnection restores disconnected player', async () => {
  const ctx = await startTestServer(1000);
  const clients: ClientSocket[] = [];

  try {
    const host = await connectClient(ctx.port);
    const quickPlayer = await connectClient(ctx.port);
    clients.push(host, quickPlayer);

    const createdPromise = waitForEvent<any>(host, 'room_created');
    host.emit('create_room', {
      playerName: 'QuickHost',
      visibility: 'public',
    });
    const created = await createdPromise;

    const quickJoinedPromise = waitForEvent<any>(quickPlayer, 'room_joined');
    quickPlayer.emit('quick_join', { playerName: 'QuickGuest' });
    const quickJoined = await quickJoinedPromise;
    assert.equal(quickJoined.room.code, created.room.code);

    // Disconnect quickPlayer temporarily and reconnect with reconnectToken
    const offlineEvent = waitForEvent<any>(host, 'player_connection_changed');
    quickPlayer.disconnect();
    assert.equal((await offlineEvent).isConnected, false);

    const reconnectedSocket = await connectClient(ctx.port);
    clients.push(reconnectedSocket);

    const onlineEvent = waitForEvent<any>(host, 'player_connection_changed');
    const rejoinEvent = waitForEvent<any>(reconnectedSocket, 'room_joined');
    reconnectedSocket.emit('join_room', {
      roomCode: created.room.code,
      playerName: 'QuickGuest',
      playerId: quickJoined.playerId,
      reconnectToken: quickJoined.reconnectToken,
    });

    const rejoin = await rejoinEvent;
    const online = await onlineEvent;
    assert.equal(rejoin.playerId, quickJoined.playerId);
    assert.equal(online.isConnected, true);
  } finally {
    for (const c of clients) c.disconnect();
    await ctx.close();
  }
});
