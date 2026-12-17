import { clsx } from 'clsx';
import type { ReactNode } from 'react';

export type AvatarProps = {
  label: string;
  kind?: 'person' | 'agent';
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  src?: string;
  /** What the color is computed from; defaults to `label`. Give it when `label` is empty. */
  seed?: string;
  /** Dot in the corner; say the state in words next to it. */
  presence?: 'active' | 'away';
  className?: string;
  children?: ReactNode;
};

const sizes = {
  xs: 'size-6 text-label-sm tracking-tight',
  sm: 'size-8 text-label-sm',
  md: 'size-10 text-label',
  lg: 'size-14 text-title',
  xl: 'size-24 font-display text-headline',
};
const agentRadius = {
  xs: 'rounded-[6px]',
  sm: 'rounded-xs',
  md: 'rounded-sm',
  lg: 'rounded-md',
  xl: 'rounded-xl',
};

/** Literal class names, so Tailwind generates all eight. */
const tones = [
  'bg-avatar-1 text-on-avatar-1',
  'bg-avatar-2 text-on-avatar-2',
  'bg-avatar-3 text-on-avatar-3',
  'bg-avatar-4 text-on-avatar-4',
  'bg-avatar-5 text-on-avatar-5',
  'bg-avatar-6 text-on-avatar-6',
  'bg-avatar-7 text-on-avatar-7',
  'bg-avatar-8 text-on-avatar-8',
] as const;

/**
 * Index (0 to 7) of a person's avatar color, always the same for the same name: FNV-1a over
 * the trimmed, case-folded, NFC name. A color helps to scan a conversation; it never proves
 * who someone is, since two people may share a name or a color.
 */
export function avatarTone(seed: string): number {
  const text = seed.normalize('NFC').trim().toLocaleLowerCase('fr');
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % tones.length;
}

/** A person is a disc colored from their name, an agent a rounded square in the agent color. */
export function Avatar({
  label,
  kind = 'person',
  size = 'md',
  src,
  seed,
  presence,
  className,
  children,
}: AvatarProps) {
  const name = seed ?? label;
  const picture = (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is only set together with role img
    <span
      // Without a label the avatar is decorative: the name is written next to it.
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center overflow-hidden',
        sizes[size],
        kind === 'agent'
          ? ['bg-agent-container text-on-agent-container', agentRadius[size]]
          : [
              'rounded-pill',
              name ? tones[avatarTone(name)] : 'bg-surface-container-high text-ink-muted',
            ],
        className,
      )}
    >
      {src ? <img src={src} alt="" className="size-full object-cover" /> : children}
    </span>
  );
  if (!presence) return picture;
  return (
    <span className="relative inline-flex shrink-0">
      {picture}
      <span
        aria-hidden="true"
        className={clsx(
          'absolute rounded-pill ring-2 ring-surface',
          size === 'xl' ? 'right-1.5 bottom-1.5 size-4' : '-right-0.5 -bottom-0.5 size-2.5',
          presence === 'active' ? 'bg-success' : 'bg-outline',
        )}
      />
    </span>
  );
}
