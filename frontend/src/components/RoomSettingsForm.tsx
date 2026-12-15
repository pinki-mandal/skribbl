import { useState } from 'react';
import {
  GAME_MODES,
  ROOM_SETTING_BOUNDS,
  WORD_CATEGORIES,
  type GameMode,
  type RoomSettings,
  type RoomVisibility,
  type WordCategory,
} from '../types/domain';

interface RoomSettingsFormProps {
  settings: RoomSettings;
  onChange: (next: RoomSettings) => void;
  disabled?: boolean;
  visibility?: RoomVisibility;
  onVisibilityChange?: (visibility: RoomVisibility) => void;
  showVisibilityToggle?: boolean;
}

const GAME_MODE_LABELS: Record<GameMode, string> = {
  normal: 'Normal',
  hidden: 'Hidden',
  combination: 'Combination',
};

const CATEGORY_LABELS: Record<WordCategory, string> = {
  general: 'All Categories (Mixed)',
  animals: 'Animals',
  objects: 'Objects',
  food: 'Food',
  places: 'Places',
  actions: 'Actions',
};

const MAX_CUSTOM_WORD_LENGTH = 24;
const MAX_CUSTOM_WORDS = 100;

export function RoomSettingsForm({
  settings,
  onChange,
  disabled = false,
  visibility = 'public',
  onVisibilityChange,
  showVisibilityToggle = false,
}: RoomSettingsFormProps) {
  const [wordDraft, setWordDraft] = useState('');
  const [wordError, setWordError] = useState<string | null>(null);

  const updateField = <K extends keyof RoomSettings>(key: K, value: RoomSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  const handleAddCustomWords = () => {
    if (disabled) return;
    const rawItems = wordDraft
      .split(',')
      .map((item) => item.replace(/\s+/g, ' ').trim().toLowerCase())
      .filter((item) => item.length > 0);

    if (rawItems.length === 0) {
      setWordError('Enter a custom word (2–24 characters).');
      return;
    }

    const nextWords = [...settings.customWords];
    for (const candidate of rawItems) {
      if (candidate.length < 2 || candidate.length > MAX_CUSTOM_WORD_LENGTH) {
        setWordError(`"${candidate}" must be 2–${MAX_CUSTOM_WORD_LENGTH} characters.`);
        return;
      }
      if (!/^[a-z0-9' -]+$/.test(candidate) || !/[a-z0-9]{2,}/.test(candidate)) {
        setWordError('Words may only contain letters, numbers, spaces, hyphens, or apostrophes.');
        return;
      }
      if (nextWords.includes(candidate)) {
        setWordError(`Duplicate custom word "${candidate}".`);
        return;
      }
      if (nextWords.length >= MAX_CUSTOM_WORDS) {
        setWordError(`Maximum of ${MAX_CUSTOM_WORDS} custom words allowed.`);
        return;
      }
      nextWords.push(candidate);
    }

    setWordError(null);
    setWordDraft('');
    updateField('customWords', nextWords);
  };

  const handleRemoveCustomWord = (wordToRemove: string) => {
    if (disabled) return;
    const filtered = settings.customWords.filter((w) => w !== wordToRemove);
    onChange({
      ...settings,
      customWords: filtered,
      useCustomWordsOnly: filtered.length === 0 ? false : settings.useCustomWordsOnly,
    });
    setWordError(null);
  };

  return (
    <div className="space-y-4">
      {showVisibilityToggle && onVisibilityChange && (
        <div>
          <span className="block text-xs font-medium text-slate-300">Room Visibility</span>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {(['public', 'private'] as const).map((option) => {
              const active = visibility === option;
              return (
                <button
                  key={option}
                  type="button"
                  disabled={disabled}
                  onClick={() => onVisibilityChange(option)}
                  aria-pressed={active}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                    active
                      ? 'border-indigo-500 bg-indigo-500/15 text-white'
                      : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <div className="font-semibold capitalize">{option}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {option === 'public'
                      ? 'Listed in public browser'
                      : 'Invite link required'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-xs">
          <span className="font-medium text-slate-300">
            Max Players ({ROOM_SETTING_BOUNDS.maxPlayers.min}–{ROOM_SETTING_BOUNDS.maxPlayers.max})
          </span>
          <input
            type="number"
            min={ROOM_SETTING_BOUNDS.maxPlayers.min}
            max={ROOM_SETTING_BOUNDS.maxPlayers.max}
            value={settings.maxPlayers}
            disabled={disabled}
            onChange={(e) => {
              const parsed = Number.parseInt(e.target.value, 10);
              if (!Number.isNaN(parsed)) updateField('maxPlayers', parsed);
            }}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
          />
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-300">
            Rounds ({ROOM_SETTING_BOUNDS.rounds.min}–{ROOM_SETTING_BOUNDS.rounds.max})
          </span>
          <input
            type="number"
            min={ROOM_SETTING_BOUNDS.rounds.min}
            max={ROOM_SETTING_BOUNDS.rounds.max}
            value={settings.rounds}
            disabled={disabled}
            onChange={(e) => {
              const parsed = Number.parseInt(e.target.value, 10);
              if (!Number.isNaN(parsed)) updateField('rounds', parsed);
            }}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
          />
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-300">
            Draw Time ({ROOM_SETTING_BOUNDS.drawTimeSeconds.min}–{ROOM_SETTING_BOUNDS.drawTimeSeconds.max}s)
          </span>
          <input
            type="number"
            min={ROOM_SETTING_BOUNDS.drawTimeSeconds.min}
            max={ROOM_SETTING_BOUNDS.drawTimeSeconds.max}
            step={5}
            value={settings.drawTimeSeconds}
            disabled={disabled}
            onChange={(e) => {
              const parsed = Number.parseInt(e.target.value, 10);
              if (!Number.isNaN(parsed)) updateField('drawTimeSeconds', parsed);
            }}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
          />
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-300">
            Word Choices ({ROOM_SETTING_BOUNDS.wordChoices.min}–{ROOM_SETTING_BOUNDS.wordChoices.max})
          </span>
          <select
            value={settings.wordChoices}
            disabled={disabled}
            onChange={(e) => updateField('wordChoices', Number.parseInt(e.target.value, 10))}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
          >
            {[1, 2, 3, 4, 5].map((count) => (
              <option key={count} value={count}>
                {count} {count === 1 ? 'Word' : 'Words'}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-300">Hints</span>
          <select
            value={settings.hints}
            disabled={disabled}
            onChange={(e) => updateField('hints', Number.parseInt(e.target.value, 10))}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
          >
            {[0, 1, 2, 3, 4, 5].map((hint) => (
              <option key={hint} value={hint}>
                {hint === 0 ? 'Disabled (0)' : `${hint} ${hint === 1 ? 'Hint' : 'Hints'}`}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs">
          <span className="font-medium text-slate-300">Word Category</span>
          <select
            value={settings.wordCategory}
            disabled={disabled}
            onChange={(e) => updateField('wordCategory', e.target.value as WordCategory)}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
          >
            {WORD_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="block text-xs">
        <span className="font-medium text-slate-300">Game Mode</span>
        <select
          value={settings.gameMode}
          disabled={disabled}
          onChange={(e) => updateField('gameMode', e.target.value as GameMode)}
          className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
        >
          {GAME_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {GAME_MODE_LABELS[mode]}
            </option>
          ))}
        </select>
      </label>

      <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-xs">
        <div>
          <span className="font-semibold text-slate-200">Allow Spectators</span>
          <p className="text-[11px] text-slate-400">
            Let viewers watch active rounds without joining the player queue
          </p>
        </div>
        <input
          type="checkbox"
          checked={settings.allowSpectators}
          disabled={disabled}
          onChange={(e) => updateField('allowSpectators', e.target.checked)}
          className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-indigo-500 focus:ring-indigo-500 disabled:opacity-50"
        />
      </label>

      {/* Custom Word Management */}
      <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold text-slate-200">
              Custom Words ({settings.customWords.length}/{MAX_CUSTOM_WORDS})
            </span>
            <p className="text-[11px] text-slate-400">
              Add room-specific words (comma-separated supported, 2–{MAX_CUSTOM_WORD_LENGTH} chars).
            </p>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
            <input
              type="checkbox"
              checked={settings.useCustomWordsOnly}
              disabled={disabled || settings.customWords.length === 0}
              onChange={(e) => updateField('useCustomWordsOnly', e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-indigo-500 disabled:opacity-40"
            />
            Custom Only
          </label>
        </div>

        {!disabled && (
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={120}
              aria-label="Add custom word"
              placeholder="e.g. blockchain, origami, volcano"
              value={wordDraft}
              onChange={(e) => {
                setWordDraft(e.target.value);
                if (wordError) setWordError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomWords();
                }
              }}
              className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddCustomWords}
              className="shrink-0 rounded-xl border border-indigo-500/40 bg-indigo-500/20 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/30"
            >
              Add Word
            </button>
          </div>
        )}

        {wordError && (
          <p role="alert" className="text-[11px] font-medium text-rose-300">
            {wordError}
          </p>
        )}

        {settings.customWords.length > 0 && (
          <ul className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pt-1">
            {settings.customWords.map((word) => (
              <li
                key={word}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-200"
              >
                <span>{word}</span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={`Remove custom word ${word}`}
                    onClick={() => handleRemoveCustomWord(word)}
                    className="font-bold text-slate-400 hover:text-rose-300"
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
