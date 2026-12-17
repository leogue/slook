/** A curved arrow to the right: « forward this message ». Iconoir grid and stroke. */
export function ForwardIcon({ className = 'icon' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14.5 5l5.5 5.5-5.5 5.5" />
      <path d="M20 10.5h-8.5A6.5 6.5 0 0 0 5 17v2" />
    </svg>
  );
}
