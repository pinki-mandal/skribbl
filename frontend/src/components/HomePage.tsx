import { useState, type FormEvent } from 'react';
import type {
  AvatarConfig,
  PublicRoomSummary,
  RoomSettings,
  RoomVisibility,
} from '../types/domain';
import { validatePlayerNameClient, type InviteParams } from '../utils/session';
import { AvatarCustomizer } from './AvatarCustomizer';
import { CreateRoomModal } from './CreateRoomModal';
import { GameHistoryPanel } from './GameHistoryPanel';
import { PublicRoomBrowser } from './PublicRoomBrowser';

interface HomePageProps {
  playerName: string;
  onPlayerNameChange: (name: string) => void;
  avatar: AvatarConfig;
  onAvatarChange: (avatar: AvatarConfig) => void;
  socketConnected: boolean;
  publicRooms: PublicRoomSummary[];
  pendingAction: string | null;
  errorMessage: string | null;
  onClearError: () => void;
  inviteParams: InviteParams | null;
  onClearInvite: () => void;
  onCreateRoom: (visibility: RoomVisibility, settings: RoomSettings) => void;
  onJoinRoom: (roomCode: string, inviteToken?: string) => void;
  onJoinAsSpectator: (roomCode: string, inviteToken?: string) => void;
  onQuickJoin: () => void;
  onRefreshRooms: () => void;
}

export function HomePage({
  playerName,
  onPlayerNameChange,
  avatar,
  onAvatarChange,
  socketConnected,
  publicRooms,
  pendingAction,
  errorMessage,
  onClearError,
  inviteParams,
  onClearInvite,
  onCreateRoom,
  onJoinRoom,
  onJoinAsSpectator,
  onQuickJoin,
  onRefreshRooms,
}: HomePageProps) {
  const [roomCodeInput, setRoomCodeInput] = useState(inviteParams?.roomCode ?? '');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const isBusy = pendingAction !== null || !socketConnected;
  const displayedError = validationError ?? errorMessage;

  const ensureValidName = (): boolean => {
    const error = validatePlayerNameClient(playerName);
    if (error) {
      setValidationError(error);
      return false;
    }
    setValidationError(null);
    onClearError();
    return true;
  };

  const handleOpenCreateModal = () => {
    if (!ensureValidName()) return;
    setIsCreateModalOpen(true);
  };

  const parseValidatedCode = (): { normalizedCode: string; tokenToUse?: string } | null => {
    if (!ensureValidName()) return null;

    const normalizedCode = roomCodeInput.trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(normalizedCode)) {
      setValidationError('Enter a valid 6-character room code.');
      return null;
    }

    const tokenToUse =
      inviteParams && inviteParams.roomCode === normalizedCode
        ? inviteParams.inviteToken
        : undefined;

    return { normalizedCode, tokenToUse };
  };

  const handleJoinSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseValidatedCode();
    if (!parsed) return;
    if (inviteParams?.spectate && inviteParams.roomCode === parsed.normalizedCode) {
      onJoinAsSpectator(parsed.normalizedCode, parsed.tokenToUse);
      return;
    }
    onJoinRoom(parsed.normalizedCode, parsed.tokenToUse);
  };

  const handleWatchByCode = () => {
    const parsed = parseValidatedCode();
    if (!parsed) return;
    onJoinAsSpectator(parsed.normalizedCode, parsed.tokenToUse);
  };

  const handleQuickJoinClick = () => {
    if (!ensureValidName()) return;
    onQuickJoin();
  };

  const handleJoinPublicRoom = (code: string) => {
    if (!ensureValidName()) return;
    onJoinRoom(code);
  };

  const handleWatchPublicRoom = (code: string) => {
    if (!ensureValidName()) return;
    onJoinAsSpectator(code);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-12">
        {/* Header / Brand Logo */}
        <header className="flex flex-col items-start justify-between gap-4 border-b border-slate-800/90 pb-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-pink-500 shadow-lg shadow-indigo-500/20"
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" className="h-7 w-7 text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487z" />
              </svg>
            </div>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Skribbl Arena
              </h1>
              <p className="text-xs text-slate-400 sm:text-sm">
                Real-time multiplayer drawing &amp; guessing lobbies
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900 px-3.5 py-1.5 text-xs font-medium">
            <span
              className={`h-2 w-2 rounded-full ${
                socketConnected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
              }`}
            />
            <span className={socketConnected ? 'text-emerald-300' : 'text-amber-300'}>
              {socketConnected ? 'Server Connected' : 'Connecting to server...'}
            </span>
          </div>
        </header>

        {inviteParams && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-3 text-sm text-indigo-200">
            <div>
              <span className="font-semibold">Invitation link detected:</span> Room{' '}
              <span className="font-mono font-bold text-white">{inviteParams.roomCode}</span>
              {inviteParams.inviteToken ? ' (private invite authorized)' : ''}
            </div>
            <button
              type="button"
              onClick={() => {
                onClearInvite();
                setRoomCodeInput('');
              }}
              className="rounded-lg border border-indigo-400/40 px-2.5 py-1 text-xs font-medium hover:bg-indigo-500/20"
            >
              Clear Invite
            </button>
          </div>
        )}

        {displayedError && (
          <div
            role="alert"
            className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <span>{displayedError}</span>
            <button
              type="button"
              onClick={() => {
                setValidationError(null);
                onClearError();
              }}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Player Identity & Room Actions */}
          <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/75 p-6 shadow-xl lg:col-span-6">
            <div>
              <label htmlFor="player-name-input" className="block text-sm font-semibold text-white">
                Player Name
              </label>
              <input
                id="player-name-input"
                type="text"
                maxLength={20}
                placeholder="Enter your nickname (2–20 chars)"
                value={playerName}
                onChange={(e) => {
                  onPlayerNameChange(e.target.value);
                  if (validationError) setValidationError(null);
                  if (errorMessage) onClearError();
                }}
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <AvatarCustomizer avatar={avatar} onChange={onAvatarChange} />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleQuickJoinClick}
                className="rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pendingAction === 'quick_join' ? 'Finding Room...' : 'Quick Join'}
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={handleOpenCreateModal}
                className="rounded-xl bg-indigo-500 px-4 py-3 text-sm font-bold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pendingAction === 'create_room' ? 'Creating...' : 'Create Room'}
              </button>
            </div>

            <form onSubmit={handleJoinSubmit} className="border-t border-slate-800 pt-4">
              <label htmlFor="room-code-input" className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Join with Room Code
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="room-code-input"
                  type="text"
                  maxLength={6}
                  placeholder="e.g. AB3K9P"
                  value={roomCodeInput}
                  onChange={(e) => {
                    setRoomCodeInput(e.target.value.toUpperCase());
                    if (validationError) setValidationError(null);
                    if (errorMessage) onClearError();
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 font-mono text-sm uppercase tracking-widest text-white placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
                <button
                  type="submit"
                  disabled={isBusy}
                  className="shrink-0 rounded-xl border border-slate-700 bg-slate-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:border-indigo-400 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {pendingAction === 'join_room' ? 'Joining...' : 'Join'}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleWatchByCode}
                  className="shrink-0 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2.5 text-sm font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {pendingAction === 'join_spectator' ? 'Watching...' : 'Watch'}
                </button>
              </div>
            </form>
          </section>

          {/* Right Column: Live Public Rooms Browser */}
          <div className="lg:col-span-6">
            <PublicRoomBrowser
              rooms={publicRooms}
              isBusy={isBusy}
              onRefresh={onRefreshRooms}
              onJoinRoom={handleJoinPublicRoom}
              onWatchRoom={handleWatchPublicRoom}
            />
          </div>
        </main>

        <GameHistoryPanel />
      </div>

      <CreateRoomModal
        isOpen={isCreateModalOpen}
        isSubmitting={pendingAction === 'create_room'}
        onClose={() => setIsCreateModalOpen(false)}
        onCreate={(visibility, settings) => {
          onCreateRoom(visibility, settings);
          setIsCreateModalOpen(false);
        }}
      />
    </div>
  );
}
