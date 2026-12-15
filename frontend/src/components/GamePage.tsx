import { useEffect, useState } from 'react';
import { getSocket } from '../services/socket';
import {
  DRAW_PALETTE,
  type ActiveDrawTool,
  type ChatMessage,
  type CompletedRoundReplay,
  type GameStatePayload,
  type PlayerSnapshot,
  type ReportReason,
  type RoomSnapshot,
  type TurnEndReason,
  type VoteKickState,
} from '../types/domain';
import type {
  GameOverPayload,
  GuessResultPayload,
  ModerationStatePayload,
  RoundEndPayload,
} from '../types/socket';
import { AvatarPreview } from './AvatarPreview';
import { ChatPanel } from './ChatPanel';
import { DrawingCanvas } from './DrawingCanvas';
import { DrawingToolbar } from './DrawingToolbar';
import { LeaderboardPanel } from './LeaderboardPanel';
import { ModerationPanel } from './ModerationPanel';
import { ReplayViewer } from './ReplayViewer';
import { ReportPlayerModal } from './ReportPlayerModal';
import { SpectatorBadge } from './SpectatorBadge';
import { SpectatorList } from './SpectatorList';
import { VoteKickModal } from './VoteKickModal';

interface GamePageProps {
  room: RoomSnapshot;
  currentPlayerId: string;
  isSpectator: boolean;
  isMuted: boolean;
  gameState: GameStatePayload;
  wordOptions: string[];
  roundEndInfo: RoundEndPayload | null;
  gameOverInfo: GameOverPayload | null;
  chatMessages: ChatMessage[];
  guessFeedback: GuessResultPayload | null;
  activeVoteKick: VoteKickState | null;
  moderationState: ModerationStatePayload | null;
  moderationNotice: { ok: boolean; message: string } | null;
  completedReplays: CompletedRoundReplay[];
  replayLoading: boolean;
  socketConnected: boolean;
  pendingAction: string | null;
  errorMessage: string | null;
  onClearError: () => void;
  onClearModerationNotice: () => void;
  onChooseWord: (word: string) => void;
  onSendChat: (message: string) => void;
  onSendGuess: (text: string) => void;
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
  onRequestReplay: (roundIndex?: number) => void;
}

const TURN_END_REASON_LABELS: Record<TurnEndReason, string> = {
  time_expired: 'Time ran out!',
  drawer_left: 'The drawer left the room.',
  drawer_disconnected: 'The drawer disconnected.',
  all_guessed: 'Everyone guessed the word!',
};

function renderMaskedWordGroups(maskedWord: string): string[][] {
  return maskedWord
    .split(' ')
    .filter((group) => group.length > 0)
    .map((group) => group.split(''));
}

export function GamePage({
  room,
  currentPlayerId,
  isSpectator,
  isMuted,
  gameState,
  wordOptions,
  roundEndInfo,
  gameOverInfo,
  chatMessages,
  guessFeedback,
  activeVoteKick,
  moderationState,
  moderationNotice,
  completedReplays,
  replayLoading,
  socketConnected,
  pendingAction,
  errorMessage,
  onClearError,
  onClearModerationNotice,
  onChooseWord,
  onSendChat,
  onSendGuess,
  onLeaveRoom,
  onKickPlayer,
  onBanPlayer,
  onUnbanPlayer,
  onMutePlayer,
  onStartVoteKick,
  onCastVoteKickVote,
  onReportPlayer,
  onRequestModerationState,
  onRequestReplay,
}: GamePageProps) {
  const [tool, setTool] = useState<ActiveDrawTool>('brush');
  const [color, setColor] = useState<string>(DRAW_PALETTE[0]);
  const [brushSize, setBrushSize] = useState<number>(8);
  const [showModeration, setShowModeration] = useState(false);
  const [reportTarget, setReportTarget] = useState<PlayerSnapshot | null>(null);

  const isHost = room.hostId === currentPlayerId;
  const canDraw = !isSpectator && gameState.isDrawer && gameState.phase === 'DRAWING';
  const selfLeaderboardEntry = gameState.players.find(
    (p) => p.playerId === currentPlayerId
  );
  const hasGuessed = selfLeaderboardEntry?.hasGuessed ?? false;

  // Reset tool back to brush at the start of each new round/turn.
  useEffect(() => {
    setTool('brush');
  }, [gameState.currentRound, gameState.currentDrawerId]);

  const handleUndo = () => {
    if (!canDraw) return;
    getSocket().emit('draw_undo');
  };

  const handleRedo = () => {
    if (!canDraw) return;
    getSocket().emit('draw_redo');
  };

  const handleClear = () => {
    if (!canDraw) return;
    getSocket().emit('canvas_clear');
  };

  const timerPercent =
    gameState.totalSeconds > 0
      ? Math.max(0, Math.min(100, (gameState.remainingSeconds / gameState.totalSeconds) * 100))
      : 0;

  const isTimerUrgent =
    gameState.phase === 'DRAWING' && gameState.remainingSeconds <= 10;

  const maskedGroups = gameState.maskedWord
    ? renderMaskedWordGroups(gameState.maskedWord)
    : [];

  const rankings = gameOverInfo?.rankings ?? gameState.rankings ?? gameState.players;
  const winner = gameOverInfo?.winner ?? gameState.winner ?? rankings[0] ?? null;
  const tiedTopWinners =
    winner !== null
      ? rankings.filter((entry) => entry.score === winner.score)
      : [];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:py-7">
        {/* Top Game HUD */}
        <header className="rounded-2xl border border-slate-800 bg-slate-900/85 p-4 shadow-xl">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-lg bg-indigo-500/20 px-2.5 py-1 font-mono text-xs font-bold tracking-widest text-indigo-300">
                {room.code}
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-bold text-white">
                Round {gameState.currentRound} / {gameState.totalRounds}
              </span>
              <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-semibold capitalize text-indigo-200">
                {gameState.gameMode} Mode
              </span>
              {gameState.category ? (
                <span className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-medium capitalize text-slate-300">
                  Category: {gameState.category}
                </span>
              ) : (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-200">
                  Category Hidden
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
              {room.spectators.length > 0 && (
                <SpectatorBadge compact spectatorCount={room.spectators.length} />
              )}
              <button
                type="button"
                onClick={() => setShowModeration((prev) => !prev)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-indigo-400"
              >
                {showModeration ? 'Hide Safety' : 'Safety & Kick'}
              </button>
              {gameState.phase !== 'GAME_END' && (
                <div
                  aria-label="Round countdown timer"
                  className={`flex items-center gap-2 rounded-xl border px-3.5 py-1.5 font-mono text-sm font-bold ${
                    isTimerUrgent
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                      : 'border-slate-700 bg-slate-950 text-white'
                  }`}
                >
                  <span className="text-xs font-sans font-medium text-slate-400">Time</span>
                  <span>{gameState.remainingSeconds}s</span>
                </div>
              )}
              <button
                type="button"
                onClick={onLeaveRoom}
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
              >
                Leave Room
              </button>
            </div>
          </div>

          {gameState.phase !== 'GAME_END' && (
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-300 ${
                  isTimerUrgent ? 'bg-rose-500' : 'bg-indigo-500'
                }`}
                style={{ width: `${timerPercent}%` }}
              />
            </div>
          )}
        </header>

        {!socketConnected && (
          <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-200">
            Connection lost — reconnecting to room {room.code}...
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

        {showModeration && (
          <div className="mt-4">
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
        )}

        {gameState.phase === 'GAME_END' ? (
          <section
            aria-labelledby="game-over-heading"
            className="mt-6 rounded-2xl border border-indigo-500/30 bg-slate-900/85 p-6 shadow-2xl sm:p-8"
          >
            <div className="text-center">
              <span className="inline-block rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-300">
                Game Over
              </span>
              <h1 id="game-over-heading" className="mt-3 text-2xl font-extrabold text-white sm:text-3xl">
                {gameState.gameOverReason === 'insufficient_players'
                  ? 'Match Ended — Not Enough Active Players'
                  : 'Final Standings'}
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                Completed {gameState.currentRound} of {gameState.totalRounds} configured rounds
              </p>
            </div>

            {winner && (
              <div className="mx-auto mt-6 flex max-w-md items-center gap-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
                <AvatarPreview avatar={winner.avatar} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    {tiedTopWinners.length > 1 ? 'Co-Winners (Tied #1)' : 'Winner'}
                  </div>
                  <div className="truncate text-lg font-extrabold text-white">
                    {tiedTopWinners.map((w) => w.username).join(' & ')}
                  </div>
                </div>
                <div className="text-right font-mono text-lg font-bold text-amber-300">
                  {winner.score} pts
                </div>
              </div>
            )}

            <ol className="mx-auto mt-6 max-w-2xl space-y-2.5">
              {rankings.map((entry) => (
                <li
                  key={entry.playerId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/75 px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-center font-mono text-sm font-bold text-slate-400">
                      #{entry.rank}
                    </span>
                    <AvatarPreview avatar={entry.avatar} size="sm" />
                    <div>
                      <div className="text-sm font-bold text-white">
                        {entry.username}
                        {entry.playerId === currentPlayerId ? ' (You)' : ''}
                      </div>
                      <div className="text-xs text-slate-400">
                        {entry.isHost ? 'Host' : 'Player'} • {entry.correctGuesses} solved
                      </div>
                    </div>
                  </div>
                  <div className="font-mono text-sm font-bold text-emerald-300">
                    {entry.score} pts
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={onLeaveRoom}
                className="rounded-xl bg-indigo-500 px-6 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-400"
              >
                Return to Home
              </button>
            </div>

            <div className="mx-auto mt-8 max-w-3xl">
              <ReplayViewer
                replays={completedReplays}
                loading={replayLoading}
                onRequestRefresh={() => onRequestReplay()}
              />
            </div>
          </section>
        ) : (
          <main className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Sidebar: Live Leaderboard & Spectators */}
            <div className="space-y-4 lg:col-span-3">
              <LeaderboardPanel
                players={gameState.players}
                currentPlayerId={currentPlayerId}
              />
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

            {/* Center Stage: Drawer Banner, Word Selection, Blanks, Toolbar & Canvas */}
            <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 shadow-xl lg:col-span-5">
              {/* Active Drawer Bar */}
              {gameState.currentDrawerName && gameState.currentDrawerAvatar && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <AvatarPreview avatar={gameState.currentDrawerAvatar} size="sm" />
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Current Drawer
                      </p>
                      <p className="text-sm font-bold text-white">
                        {gameState.currentDrawerName}
                        {gameState.isDrawer ? ' (You)' : ''}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-300">
                    {gameState.phase === 'WORD_SELECTION'
                      ? 'Choosing Word'
                      : gameState.phase === 'DRAWING'
                        ? 'Turn Active'
                        : 'Round Transition'}
                  </span>
                </div>
              )}

              {/* Phase: WORD_SELECTION */}
              {gameState.phase === 'WORD_SELECTION' && (
                <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-6 text-center">
                  {gameState.isDrawer ? (
                    <>
                      <h2 className="text-xl font-extrabold text-white">
                        Choose a Word to Draw
                      </h2>
                      <p className="mt-1 text-xs text-slate-400">
                        Select one option before the {gameState.remainingSeconds}s timer expires.
                      </p>
                      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {wordOptions.map((option) => (
                          <button
                            key={option}
                            type="button"
                            disabled={pendingAction === 'choose_word'}
                            onClick={() => onChooseWord(option)}
                            className="rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-4 py-4 text-base font-bold capitalize text-white transition hover:border-indigo-400 hover:bg-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {option}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <h2 className="text-xl font-extrabold text-white">
                        {gameState.currentDrawerName ?? 'Drawer'} is choosing a word...
                      </h2>
                      <p className="mt-2 text-sm text-slate-400">
                        Word blanks and round timer will start as soon as a word is selected.
                      </p>
                    </>
                  )}
                </div>
              )}

              {/* Phase: DRAWING */}
              {gameState.phase === 'DRAWING' && (
                <div className="space-y-5">
                  <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-6 text-center">
                    {gameState.isDrawer ? (
                      <>
                        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                          Your Secret Word
                        </p>
                        <div className="mt-2 text-3xl font-extrabold tracking-wide text-white capitalize">
                          {gameState.secretWord ?? ''}
                        </div>
                        {gameState.maskedWord && (
                          <p className="mt-3 text-xs text-slate-400">
                            Guessers see:{' '}
                            <span className="font-mono tracking-widest text-slate-200">
                              {gameState.maskedWord}
                            </span>
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Word to Guess
                        </p>
                        <div
                          aria-label="Masked secret word"
                          className="mt-4 flex flex-wrap items-center justify-center gap-6"
                        >
                          {maskedGroups.map((chars, groupIdx) => (
                            <div key={groupIdx} className="flex items-center gap-1.5">
                              {chars.map((ch, charIdx) => (
                                <span
                                  key={charIdx}
                                  className={`inline-flex h-10 w-8 items-center justify-center rounded-lg border font-mono text-lg font-bold uppercase ${
                                    ch === '_'
                                      ? 'border-slate-700 bg-slate-900 text-slate-400'
                                      : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                  }`}
                                >
                                  {ch === '_' ? '' : ch}
                                </span>
                              ))}
                              <span className="ml-1 rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                                {chars.length}
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {/* Hint metadata */}
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-xs">
                      {gameState.gameMode === 'hidden' ? (
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-amber-200">
                          Hidden Mode — category and progressive hints are disabled
                        </span>
                      ) : gameState.hintsTotal === 0 ? (
                        <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-slate-400">
                          Hints disabled for this match
                        </span>
                      ) : (
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-emerald-300">
                          Hints Revealed: {gameState.hintsRevealed} / {gameState.hintsTotal}
                        </span>
                      )}
                    </div>
                  </div>

                  <DrawingToolbar
                    canDraw={canDraw}
                    tool={tool}
                    color={color}
                    brushSize={brushSize}
                    onSelectTool={setTool}
                    onSelectColor={setColor}
                    onChangeBrushSize={setBrushSize}
                    onUndo={handleUndo}
                    onRedo={handleRedo}
                    onClear={handleClear}
                  />

                  <DrawingCanvas
                    key={`${room.code}-${gameState.currentRound}-${gameState.currentDrawerId ?? ''}`}
                    roomCode={room.code}
                    currentRound={gameState.currentRound}
                    phase={gameState.phase}
                    canDraw={canDraw}
                    tool={tool}
                    color={color}
                    brushSize={brushSize}
                  />
                </div>
              )}

              {/* Phase: TURN_END */}
              {gameState.phase === 'TURN_END' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-amber-500/30 bg-slate-950/70 p-6 text-center">
                    <span className="inline-block rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-300">
                      Round Transition
                    </span>
                    <h2 className="mt-3 text-xl font-extrabold text-white">
                      {roundEndInfo?.reason
                        ? TURN_END_REASON_LABELS[roundEndInfo.reason]
                        : gameState.turnEndReason
                          ? TURN_END_REASON_LABELS[gameState.turnEndReason]
                          : 'Turn Complete'}
                    </h2>
                    {(roundEndInfo?.revealedWord ?? gameState.revealedWord) && (
                      <p className="mt-2 text-sm text-slate-300">
                        The word was:{' '}
                        <span className="font-bold capitalize text-emerald-300">
                          {roundEndInfo?.revealedWord ?? gameState.revealedWord}
                        </span>
                      </p>
                    )}
                    <p className="mt-3 text-xs text-slate-400">
                      Advancing to the next turn in {gameState.remainingSeconds}s...
                    </p>
                  </div>

                  {completedReplays.length > 0 && (
                    <ReplayViewer
                      replays={completedReplays}
                      loading={replayLoading}
                      onRequestRefresh={() => onRequestReplay()}
                    />
                  )}
                </div>
              )}
            </section>

            {/* Right Column: Guessing & Room Chat */}
            <div className="lg:col-span-4">
              <ChatPanel
                messages={chatMessages}
                phase={gameState.phase}
                isDrawer={gameState.isDrawer}
                isSpectator={isSpectator}
                isMuted={isMuted}
                hasGuessed={hasGuessed}
                guessFeedback={guessFeedback}
                socketConnected={socketConnected}
                onSendGuess={onSendGuess}
                onSendChat={onSendChat}
              />
            </div>
          </main>
        )}
      </div>

      <ReportPlayerModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmit={onReportPlayer}
      />
    </div>
  );
}
