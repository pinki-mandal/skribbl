import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatMessage, GamePhase } from '../types/domain';
import type { GuessResultPayload } from '../types/socket';
import { AvatarPreview } from './AvatarPreview';

interface ChatPanelProps {
  messages: ChatMessage[];
  phase: GamePhase;
  isDrawer: boolean;
  isSpectator: boolean;
  isMuted?: boolean;
  hasGuessed: boolean;
  guessFeedback: GuessResultPayload | null;
  socketConnected: boolean;
  onSendGuess: (text: string) => void;
  onSendChat: (text: string) => void;
}

const MAX_MESSAGE_LENGTH = 120;

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChatPanel({
  messages,
  phase,
  isDrawer,
  isSpectator,
  isMuted = false,
  hasGuessed,
  guessFeedback,
  socketConnected,
  onSendGuess,
  onSendChat,
}: ChatPanelProps) {
  const [guessInput, setGuessInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const canGuess =
    socketConnected &&
    !isMuted &&
    phase === 'DRAWING' &&
    !isDrawer &&
    !isSpectator &&
    !hasGuessed;

  const guessPlaceholder = !socketConnected
    ? 'Reconnecting...'
    : isMuted
      ? 'You are muted by the room host'
      : phase !== 'DRAWING'
        ? 'Guessing opens when drawing starts'
        : isDrawer
          ? 'Drawer cannot guess their own word'
          : isSpectator
            ? 'Spectators cannot submit guesses'
            : hasGuessed
              ? 'You guessed the word!'
              : 'Type your word guess...';

  const handleGuessSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canGuess) return;

    const trimmed = guessInput.trim();
    if (!trimmed) {
      setLocalError('Please enter a guess before submitting.');
      return;
    }
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setLocalError(`Guess must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
      return;
    }

    setLocalError(null);
    onSendGuess(trimmed);
    setGuessInput('');
  };

  const handleChatSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!socketConnected || isMuted) return;

    const trimmed = chatInput.trim();
    if (!trimmed) {
      setLocalError('Message cannot be empty.');
      return;
    }
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setLocalError(`Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
      return;
    }

    setLocalError(null);
    onSendChat(trimmed);
    setChatInput('');
  };

  return (
    <section
      aria-labelledby="chat-panel-heading"
      className="flex h-[540px] flex-col rounded-2xl border border-slate-800 bg-slate-900/75 p-4 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <h2 id="chat-panel-heading" className="text-sm font-bold text-white">
          Guessing &amp; Room Chat
        </h2>
        <span className="text-[11px] text-slate-400">
          {messages.length} {messages.length === 1 ? 'message' : 'messages'}
        </span>
      </div>

      {/* Scrollable Message History */}
      <div
        ref={listRef}
        aria-label="Chat message history"
        className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1"
      >
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-4 text-center text-xs text-slate-500">
            No messages yet. Guess the word or chat with players below!
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.type === 'system') {
              return (
                <div
                  key={msg.id}
                  className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-200"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{msg.content}</span>
                    <span className="shrink-0 font-mono text-[10px] text-indigo-300/70">
                      {formatTime(msg.timestamp)}
                    </span>
                  </div>
                </div>
              );
            }

            if (msg.type === 'guess_correct') {
              return (
                <div
                  key={msg.id}
                  className="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200"
                >
                  {msg.senderAvatar && <AvatarPreview avatar={msg.senderAvatar} size="sm" />}
                  <div className="min-w-0 flex-1">
                    <span className="font-bold">{msg.content}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-emerald-300/80">
                    {formatTime(msg.timestamp)}
                  </span>
                </div>
              );
            }

            if (msg.type === 'close_guess') {
              return (
                <div
                  key={msg.id}
                  className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-200"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{msg.content}</span>
                    <span className="shrink-0 font-mono text-[10px] text-amber-300/80">
                      {formatTime(msg.timestamp)}
                    </span>
                  </div>
                </div>
              );
            }

            const isIncorrectGuess = msg.type === 'guess_incorrect';
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs ${
                  isIncorrectGuess
                    ? 'border-slate-700/80 bg-slate-950/90 text-slate-200'
                    : 'border-slate-800 bg-slate-950/60 text-slate-200'
                }`}
              >
                {msg.senderAvatar && <AvatarPreview avatar={msg.senderAvatar} size="sm" />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-white">{msg.senderName}</span>
                      {isIncorrectGuess && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                          Guess
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-slate-500">
                      {formatTime(msg.timestamp)}
                    </span>
                  </div>
                  <p className="mt-0.5 break-words text-slate-300">{msg.content}</p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Feedback Banner */}
      {(localError || guessFeedback) && (
        <div
          role="status"
          className={`mt-2.5 rounded-xl border px-3 py-2 text-xs font-medium ${
            localError || guessFeedback?.status === 'rejected'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              : guessFeedback?.status === 'correct'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : guessFeedback?.status === 'close'
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
          }`}
        >
          {localError ?? guessFeedback?.message}
        </div>
      )}

      {/* Word Guess Input */}
      <form onSubmit={handleGuessSubmit} className="mt-3 space-y-1.5 border-t border-slate-800 pt-3">
        <label htmlFor="word-guess-input" className="block text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
          Word Guess
        </label>
        <div className="flex gap-2">
          <input
            id="word-guess-input"
            type="text"
            maxLength={MAX_MESSAGE_LENGTH}
            disabled={!canGuess}
            placeholder={guessPlaceholder}
            value={guessInput}
            onChange={(e) => {
              setGuessInput(e.target.value);
              if (localError) setLocalError(null);
            }}
            className="w-full rounded-xl border border-emerald-500/30 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none disabled:cursor-not-allowed disabled:border-slate-800 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!canGuess}
            className="shrink-0 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Guess
          </button>
        </div>
      </form>

      {/* General Chat Input */}
      <form onSubmit={handleChatSubmit} className="mt-2.5 space-y-1.5">
        <label htmlFor="general-chat-input" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          General Chat
        </label>
        <div className="flex gap-2">
          <input
            id="general-chat-input"
            type="text"
            maxLength={MAX_MESSAGE_LENGTH}
            disabled={!socketConnected || isMuted}
            placeholder={isMuted ? 'You are muted by the room host' : 'Chat with the room...'}
            value={chatInput}
            onChange={(e) => {
              setChatInput(e.target.value);
              if (localError) setLocalError(null);
            }}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!socketConnected || isMuted}
            className="shrink-0 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition hover:border-indigo-400 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
    </section>
  );
}
