import {
  AVATAR_ACCESSORIES,
  AVATAR_COLORS,
  AVATAR_EYES,
  AVATAR_MOUTHS,
  type AvatarConfig,
} from '../types/domain';
import { AvatarPreview } from './AvatarPreview';

interface AvatarCustomizerProps {
  avatar: AvatarConfig;
  onChange: (next: AvatarConfig) => void;
}

function cycleValue<T extends string>(options: readonly T[], current: string, step: 1 | -1): T {
  const index = Math.max(0, options.indexOf(current as T));
  const nextIndex = (index + step + options.length) % options.length;
  return options[nextIndex];
}

export function AvatarCustomizer({ avatar, onChange }: AvatarCustomizerProps) {
  const handleRandomize = () => {
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
    onChange({
      color: pick(AVATAR_COLORS),
      eyes: pick(AVATAR_EYES),
      mouth: pick(AVATAR_MOUTHS),
      accessory: pick(AVATAR_ACCESSORIES),
    });
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Customize Avatar
        </span>
        <button
          type="button"
          onClick={handleRandomize}
          className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-indigo-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          Randomize
        </button>
      </div>

      <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row">
        <AvatarPreview avatar={avatar} size="lg" />

        <div className="w-full flex-1 space-y-3">
          <div>
            <p className="mb-1.5 text-xs text-slate-400">Color</p>
            <div className="flex flex-wrap gap-2">
              {AVATAR_COLORS.map((color) => {
                const selected = avatar.color === color;
                return (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Select avatar color ${color}`}
                    aria-pressed={selected}
                    onClick={() => onChange({ ...avatar, color })}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      selected
                        ? 'scale-110 border-white ring-2 ring-indigo-400/60'
                        : 'border-slate-700 hover:scale-105'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5">
              <button
                type="button"
                aria-label="Previous eyes"
                onClick={() =>
                  onChange({ ...avatar, eyes: cycleValue(AVATAR_EYES, avatar.eyes, -1) })
                }
                className="px-1 text-slate-400 hover:text-white"
              >
                &lsaquo;
              </button>
              <span className="capitalize text-slate-200">{avatar.eyes}</span>
              <button
                type="button"
                aria-label="Next eyes"
                onClick={() =>
                  onChange({ ...avatar, eyes: cycleValue(AVATAR_EYES, avatar.eyes, 1) })
                }
                className="px-1 text-slate-400 hover:text-white"
              >
                &rsaquo;
              </button>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5">
              <button
                type="button"
                aria-label="Previous mouth"
                onClick={() =>
                  onChange({ ...avatar, mouth: cycleValue(AVATAR_MOUTHS, avatar.mouth, -1) })
                }
                className="px-1 text-slate-400 hover:text-white"
              >
                &lsaquo;
              </button>
              <span className="capitalize text-slate-200">{avatar.mouth}</span>
              <button
                type="button"
                aria-label="Next mouth"
                onClick={() =>
                  onChange({ ...avatar, mouth: cycleValue(AVATAR_MOUTHS, avatar.mouth, 1) })
                }
                className="px-1 text-slate-400 hover:text-white"
              >
                &rsaquo;
              </button>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5">
              <button
                type="button"
                aria-label="Previous accessory"
                onClick={() =>
                  onChange({
                    ...avatar,
                    accessory: cycleValue(AVATAR_ACCESSORIES, avatar.accessory, -1),
                  })
                }
                className="px-1 text-slate-400 hover:text-white"
              >
                &lsaquo;
              </button>
              <span className="capitalize text-slate-200">{avatar.accessory}</span>
              <button
                type="button"
                aria-label="Next accessory"
                onClick={() =>
                  onChange({
                    ...avatar,
                    accessory: cycleValue(AVATAR_ACCESSORIES, avatar.accessory, 1),
                  })
                }
                className="px-1 text-slate-400 hover:text-white"
              >
                &rsaquo;
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
