import type { AvatarConfig } from '../types/domain';

interface AvatarPreviewProps {
  avatar: AvatarConfig;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarPreviewProps['size']>, string> = {
  sm: 'h-9 w-9',
  md: 'h-12 w-12',
  lg: 'h-20 w-20',
};

export function AvatarPreview({ avatar, size = 'md', className = '' }: AvatarPreviewProps) {
  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center rounded-2xl border-2 border-white/15 shadow-inner select-none ${SIZE_CLASSES[size]} ${className}`}
      style={{ backgroundColor: avatar.color }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" className="h-full w-full">
        {/* Accessory above head */}
        {avatar.accessory === 'crown' && (
          <path
            d="M18 17 L22 7 L32 14 L42 7 L46 17 Z"
            fill="#fbbf24"
            stroke="#78350f"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        )}
        {avatar.accessory === 'cap' && (
          <g>
            <path d="M16 20 C18 10, 46 10, 48 20 Z" fill="#0f172a" />
            <path d="M14 20 L54 20" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
          </g>
        )}
        {avatar.accessory === 'headband' && (
          <rect x="12" y="15" width="40" height="6" rx="3" fill="#f8fafc" opacity="0.9" />
        )}

        {/* Eyes */}
        {avatar.eyes === 'classic' && (
          <g fill="#0f172a">
            <circle cx="23" cy="29" r="3.5" />
            <circle cx="41" cy="29" r="3.5" />
          </g>
        )}
        {avatar.eyes === 'happy' && (
          <g fill="none" stroke="#0f172a" strokeWidth="3" strokeLinecap="round">
            <path d="M19 30 Q23 24 27 30" />
            <path d="M37 30 Q41 24 45 30" />
          </g>
        )}
        {avatar.eyes === 'wink' && (
          <g>
            <circle cx="23" cy="29" r="3.5" fill="#0f172a" />
            <path
              d="M37 29 Q41 25 45 29"
              fill="none"
              stroke="#0f172a"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </g>
        )}
        {avatar.eyes === 'wide' && (
          <g>
            <circle cx="23" cy="29" r="5.5" fill="#ffffff" />
            <circle cx="41" cy="29" r="5.5" fill="#ffffff" />
            <circle cx="23" cy="29" r="2.5" fill="#0f172a" />
            <circle cx="41" cy="29" r="2.5" fill="#0f172a" />
          </g>
        )}
        {avatar.eyes === 'cool' && (
          <g fill="#0f172a">
            <rect x="16" y="25" width="13" height="8" rx="2.5" />
            <rect x="35" y="25" width="13" height="8" rx="2.5" />
            <path d="M29 28 L35 28" stroke="#0f172a" strokeWidth="2.5" />
          </g>
        )}

        {/* Glasses accessory */}
        {avatar.accessory === 'glasses' && (
          <g fill="none" stroke="#f8fafc" strokeWidth="2.2">
            <circle cx="23" cy="29" r="6.5" />
            <circle cx="41" cy="29" r="6.5" />
            <path d="M29.5 29 L34.5 29" />
          </g>
        )}

        {/* Mouth */}
        {avatar.mouth === 'smile' && (
          <path
            d="M23 41 Q32 49 41 41"
            fill="none"
            stroke="#0f172a"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        )}
        {avatar.mouth === 'grin' && (
          <path
            d="M21 40 Q32 52 43 40 Z"
            fill="#ffffff"
            stroke="#0f172a"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        )}
        {avatar.mouth === 'surprised' && (
          <ellipse cx="32" cy="43" rx="4.5" ry="5.5" fill="#0f172a" />
        )}
        {avatar.mouth === 'chill' && (
          <path
            d="M24 43 L40 41"
            fill="none"
            stroke="#0f172a"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        )}
        {avatar.mouth === 'cat' && (
          <path
            d="M23 42 Q27.5 46 32 41 Q36.5 46 41 42"
            fill="none"
            stroke="#0f172a"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        )}
      </svg>
    </div>
  );
}
