import { clsx } from 'clsx';

export type ClassificationLevel = 1 | 2 | 3 | 4;

export type ClassificationBadgeProps = {
  level: ClassificationLevel;
  name: string;
  className?: string;
};

const levels = {
  1: 'bg-level-1 text-on-level-1',
  2: 'bg-level-2 text-on-level-2',
  3: 'bg-level-3 text-on-level-3',
  4: 'bg-level-4 text-on-level-4',
};

/**
 * Confidentiality level C1 to C4, inherited from Sky: Slook has no classification rule yet.
 * The code is always written, the name only when it differs; C4 carries a padlock.
 */
export function ClassificationBadge({ level, name, className }: ClassificationBadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex h-6 items-center gap-1 rounded-xs px-2 text-label-sm whitespace-nowrap [&_.icon]:size-3.5',
        levels[level],
        className,
      )}
    >
      {level === 4 && (
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="11" width="14" height="9" rx="2.5" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      )}
      <span className="font-mono font-bold tracking-normal">C{level}</span>
      {name.trim().toUpperCase() !== `C${level}` && name}
    </span>
  );
}
