/** A speech bubble with a dot: « mark as unread ». Iconoir grid and stroke. */
export function UnreadIcon({ className = 'icon' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M13 4H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2v3l4-3h6a2 2 0 0 0 2-2v-4" />
      <circle cx="18" cy="6" r="2.5" />
    </svg>
  );
}
