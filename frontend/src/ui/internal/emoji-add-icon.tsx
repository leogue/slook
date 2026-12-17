/** A smiley with a plus: « add a reaction ». Same 24px grid and stroke as Iconoir. */
export function EmojiAddIcon({ className = 'icon' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-9-9" />
      <path d="M9 9.5v.5M15 9.5v.5" />
      <path d="M8.5 14.5a4 4 0 0 0 7 0" />
      <path d="M19 2v5M16.5 4.5h5" />
    </svg>
  );
}
