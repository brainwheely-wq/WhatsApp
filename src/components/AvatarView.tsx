import type { PresenceStatus, ProfileTheme } from '../shared/types';

interface AvatarViewProps {
  src: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  presence?: PresenceStatus;
  frameStyle?: ProfileTheme['frameStyle'];
  primaryColor?: string;
  showPresence?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarViewProps['size']>, string> = {
  xs: 'w-7 h-7 text-xs',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-24 h-24 text-2xl',
};

const PRESENCE_DOT: Record<PresenceStatus, string> = {
  online: 'bg-emerald-500',
  busy: 'bg-rose-500',
  away: 'bg-amber-500',
  dnd: 'bg-red-600',
  invisible: 'bg-slate-400',
  offline: 'bg-slate-500',
};

export function AvatarView({
  src,
  name,
  size = 'md',
  presence = 'offline',
  frameStyle = 'none',
  primaryColor = '#10b981',
  showPresence = true,
}: AvatarViewProps) {
  const initials = (name || 'U')
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  let ringClass = '';
  let ringStyle: React.CSSProperties | undefined;
  if (frameStyle === 'minimal') ringClass = 'ring-2 ring-slate-300 dark:ring-slate-700';
  else if (frameStyle === 'emerald') ringClass = 'ring-2 ring-emerald-500';
  else if (frameStyle === 'gold') ringClass = 'ring-2 ring-amber-400';
  else if (frameStyle === 'obsidian') ringClass = 'ring-2 ring-slate-900 dark:ring-white';
  else if (frameStyle === 'double') {
    ringClass = 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0F17]';
    ringStyle = { ['--tw-ring-color' as string]: primaryColor };
  }

  return (
    <div className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${SIZE_CLASSES[size]}`}>
      <div
        className={`w-full h-full rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 flex items-center justify-center font-display font-semibold text-slate-700 dark:text-slate-200 ${ringClass}`}
        style={ringStyle}
      >
        {src ? (
          <img
            src={src}
            alt={name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : (
          <span>{initials}</span>
        )}
      </div>
      {showPresence && (
        <span
          title={presence}
          className={`absolute bottom-0 right-0 rounded-full border-2 border-white dark:border-[#0B0F17] ${
            size === 'xl' || size === 'lg' ? 'w-4 h-4' : 'w-2.5 h-2.5'
          } ${PRESENCE_DOT[presence]}`}
        />
      )}
    </div>
  );
}
