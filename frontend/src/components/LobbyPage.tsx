import { useEffect, useState } from 'react';
import type {
  PlayerSnapshot,
  ReportReason,
  RoomSettings,
  RoomSnapshot,
  VoteKickState,
} from '../types/domain';
import type { ModerationStatePayload } from '../types/socket';
import { AvatarPreview } from './AvatarPreview';
import { ModerationPanel } from './ModerationPanel';
import { ReportPlayerModal } from './ReportPlayerModal';
import { RoomSettingsForm } from './RoomSettingsForm';
import { SpectatorBadge } from './SpectatorBadge';
import { SpectatorList } from './SpectatorList';
import { VoteKickModal } from './VoteKickModal';

interface LobbyPageProps {
  room: RoomSnapshot;
  currentPlayerId: string;
  isSpectator: boolean;
  socketConnected: boolean;
  pendingAction: string | null;
  errorMessage: string | null;
  onClearError: () => void;
  activeVoteKick: VoteKickState | null;
  moderationState: ModerationStatePayload | null;
  moderationNotice: { ok: boolean; message: string } | null;
  onClearModerationNotice: () => void;
  onToggleReady: (nextReady: boolean) => void;
  onUpdateSettings: (settings: RoomSettings) => void;
  onTransferHost: (targetPlayerId: string) => void;
  onStartGame: () => void;
  onLeaveRoom: () => void;
  onKickPlayer: (targetPlayerId: string) => void;
  onBanPlayer: (targetPlayerId: string, reason?: string) => void;
  onUnbanPlayer: (target: { username?: string; targetPlayerId?: string }) => void;
  onMutePlayer: (targetPlayerId: string, muted: boolean) => void;
  onStartVoteKick: (targetPlayerId: string, reason?: string) => void;
  onCastVoteKickVote: (vote: 'yes' | 'no') => void;
  onReportPlayer: (
    targetPlayerId: string,
    reason: ReportReason,
    description?: string
  ) => void;
  onRequestModerationState: () => void;
}

export function LobbyPage({
  room,
  currentPlayerId,
  isSpectator,
  socketConnected,
  pendingAction,
  errorMessage,
  onClearError,
  activeVoteKick,
  moderationState,
  moderationNotice,
  onClearModerationNotice,
  onToggleReady,
  onUpdateSettings,
  onTransferHost,
  onStartGame,
  onLeaveRoom,
  onKickPlayer,
  onBanPlayer,
  onUnbanPlayer,
  onMutePlayer,
  onStartVoteKick,
  onCastVoteKickVote,
  onReportPlayer,
  onRequestModerationState,
}: LobbyPageProps) {
  const [draftSettings, setDraftSettings] = useState<RoomSettings>(room.settings);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [reportTarget, setReportTarget] = useState<PlayerSnapshot | null>(null);

  useEffect(() => {
    setDraftSettings(room.settings);
  }, [room.settings]);

  const currentPlayer = room.players.find((p) => p.id === currentPlayerId);
  const isHost = room.hostId === currentPlayerId;
  const readyCount = room.players.filter((p) => p.isReady).length;
  const connectedCount = room.players.filter((p) => p.isConnected).length;
  const allReady =
    room.players.length >= 2 &&
    connectedCount === room.players.length &&
    readyCount === room.players.length;

  const fullInviteUrl = room.invitePath
    ? `${window.location.origin}${room.invitePath}`
    : `${window.location.origin}/?room=${encodeURIComponent(room.code)}`;

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(fullInviteUrl);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      // Fallback: select/prompt is unnecessary if clipboard fails silently; keep clean state
    }
  };

  const settingsDirty =
    JSON.stringify(draftSettings) !== JSON.stringify(room.settings);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
        {/* Top Lobby Bar */}
        <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-xl sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                Lobby{' '}
                <span className="rounded-lg bg-indigo-500/20 px-2.5 py-0.5 font-mono tracking-widest text-indigo-300">
                  {room.code}
                </span>
              </h1>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${
                  room.visibility === 'private'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                {room.visibility}
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                {room.players.length} / {room.settings.maxPlayers} Players
              </span>
              {room.spectators.length > 0 && (
                <SpectatorBadge compact spectatorCount={room.spectators.length} />
              )}
            </div>
            <p className="text-xs text-slate-400">
              {room.visibility === 'private'
                ? 'Private room — share the secure invitation link below to invite players.'
                : 'Public room — listed in the public room browser while in lobby.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              readOnly
              aria-label="Room invitation link"
              value={fullInviteUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="w-56 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-[11px] text-slate-300 focus:border-indigo-500 focus:outline-none sm:w-64"
            />
            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-4 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
            >
              {copiedInvite ? 'Copied Invitation Link!' : 'Copy Invitation Link'}
            </button>
            <button
              type="button"
              onClick={onLeaveRoom}
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
            >
              Leave Room
            </button>
          </div>
        </header>

        {!socketConnected && (
          <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-200">
            Connection lost — attempting to reconnect to room {room.code}...
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onClearError}
              className="rounded-lg px-2 py-1 text-xs font-semibold hover:bg-rose-500/20"
            >
              Dismiss
            </button>
          </div>
        )}

        {isSpectator && <SpectatorBadge spectatorCount={room.spectators.length} />}

        <VoteKickModal
          votekick={activeVoteKick}
          currentPlayerId={currentPlayerId}
          isSpectator={isSpectator}
          onCastVote={onCastVoteKickVote}
        />

        {moderationNotice && (
          <div
            role="status"
            className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
              moderationNotice.ok
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            <span>{moderationNotice.message}</span>
            <button
              type="button"
              onClick={onClearModerationNotice}
              className="rounded-lg px-2 py-1 text-xs font-semibold hover:bg-slate-800"
            >
              Dismiss
            </button>
          </div>
        )}

        {room.phase === 'STARTING' ? (
          <section className="mt-6 rounded-2xl border border-emerald-500/40 bg-slate-900/80 p-8 text-center shadow-xl">
            <span className="inline-block rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-300">
              Game Starting
            </span>
            <h2 className="mt-3 text-2xl font-extrabold text-white">
              Match Confirmed for Room {room.code}
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              The host has started the match with {room.players.length} ready players ({room.settings.rounds} rounds, {room.settings.drawTimeSeconds}s draw time, {room.settings.gameMode} mode).
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Word selection and drawing canvas gameplay will activate in Phase 3.
            </p>

            <div className="mx-auto mt-6 grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
              {room.players.map((player) => (
                <div
                  key={player.id}
                  className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-left"
                >
                  <AvatarPreview avatar={player.avatar} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-white">
                      {player.username}
                      {player.id === currentPlayerId ? ' (You)' : ''}
                    </div>
                    <div className="text-xs text-slate-400">
                      {player.isHost ? 'Host' : 'Player'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <main className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Players Panel */}
            <section
              aria-labelledby="players-panel-heading"
              className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-xl lg:col-span-7"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h2 id="players-panel-heading" className="text-base font-bold text-white">
                    Players ({room.players.length}/{room.settings.maxPlayers})
                  </h2>
                  <p className="text-xs text-slate-400">
                    {readyCount} of {room.players.length} players ready
                  </p>
                </div>
                {currentPlayer && !isSpectator && (
                  <button
                    type="button"
                    disabled={pendingAction === 'ready' || !socketConnected}
                    onClick={() => onToggleReady(!currentPlayer.isReady)}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
                      currentPlayer.isReady
                        ? 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                        : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    }`}
                  >
                    {currentPlayer.isReady ? 'Set Unready' : 'Mark Ready'}
                  </button>
                )}
              </div>

              <ul className="mt-4 space-y-2.5">
                {room.players.map((player) => {
                  const isSelf = player.id === currentPlayerId;
                  return (
                    <li
                      key={player.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
                    >
                      <div className="flex items-center gap-3">
                        <AvatarPreview avatar={player.avatar} size="md" />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-white">
                              {player.username}
                            </span>
                            {isSelf && (
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                                YOU
                              </span>
                            )}
                            {player.isHost && (
                              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                                Host
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-xs">
                            <span
                              className={`inline-flex items-center gap-1 ${
                                player.isConnected ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  player.isConnected ? 'bg-emerald-400' : 'bg-amber-400'
                                }`}
                              />
                              {player.isConnected ? 'Connected' : 'Reconnecting'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                            player.isReady
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-700 bg-slate-800/80 text-slate-400'
                          }`}
                        >
                          {player.isReady ? 'Ready' : 'Not Ready'}
                        </span>

                        {isHost && !isSelf && player.isConnected && (
                          <button
                            type="button"
                            disabled={pendingAction === 'transfer_host'}
                            onClick={() => onTransferHost(player.id)}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-amber-400 hover:text-amber-200 disabled:opacity-50"
                          >
                            Make Host
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-5">
                <SpectatorList
                  spectators={room.spectators}
                  currentPlayerId={currentPlayerId}
                  allowSpectators={room.settings.allowSpectators}
                  isHost={isHost}
                  onMutePlayer={onMutePlayer}
                  onKickPlayer={onKickPlayer}
                  onBanPlayer={(id) => onBanPlayer(id)}
                />
              </div>
            </section>

            {/* Settings & Start Game Panel */}
            <section
              aria-labelledby="settings-panel-heading"
              className="flex flex-col justify-between space-y-5 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-xl lg:col-span-5"
            >
              <div>
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <h2 id="settings-panel-heading" className="text-base font-bold text-white">
                      Room Settings
                    </h2>
                    <p className="text-xs text-slate-400">
                      {isHost
                        ? 'You are the host. Adjust match rules below.'
                        : 'Only the host can modify room settings.'}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  <RoomSettingsForm
                    settings={draftSettings}
                    onChange={setDraftSettings}
                    disabled={!isHost || pendingAction === 'update_settings'}
                  />
                </div>

                {isHost && (
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      disabled={!settingsDirty || pendingAction === 'update_settings'}
                      onClick={() => onUpdateSettings(draftSettings)}
                      className="rounded-xl border border-indigo-500/50 bg-indigo-500/20 px-4 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {pendingAction === 'update_settings' ? 'Saving...' : 'Save Settings'}
                    </button>
                  </div>
                )}
              </div>

              <div className="border-t border-slate-800 pt-4">
                {isHost ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={pendingAction === 'start_game' || !socketConnected}
                      onClick={onStartGame}
                      className={`w-full rounded-xl px-5 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        allReady
                          ? 'bg-indigo-500 text-white hover:bg-indigo-400'
                          : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {pendingAction === 'start_game' ? 'Starting Match...' : 'Start Game'}
                    </button>
                    <p className="text-center text-xs text-slate-400">
                      {room.players.length < 2
                        ? 'Need at least 2 players to start.'
                        : allReady
                          ? 'All players are ready!'
                          : `Waiting for all players to be ready (${readyCount}/${room.players.length}).`}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-center text-xs text-slate-400">
                    Waiting for host to start the game...
                  </div>
                )}
              </div>
            </section>
          </main>
        )}

        <div className="mt-6">
          <ModerationPanel
            players={room.players}
            spectators={room.spectators}
            currentPlayerId={currentPlayerId}
            isHost={isHost}
            moderationState={moderationState}
            onRefreshState={onRequestModerationState}
            onKickPlayer={onKickPlayer}
            onBanPlayer={onBanPlayer}
            onUnbanPlayer={onUnbanPlayer}
            onMutePlayer={onMutePlayer}
            onStartVoteKick={(id) => onStartVoteKick(id)}
            onOpenReportModal={setReportTarget}
          />
        </div>
      </div>

      <ReportPlayerModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmit={onReportPlayer}
      />
    </div>
  );
}
