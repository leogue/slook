/** Day separator between two runs of messages. */
export function DayDivider({ label }: { label: string }) {
  return (
    <li className="flex justify-center py-3">
      <span className="rounded-pill bg-surface-container-high px-3 py-1 text-label-sm text-ink">
        {label}
      </span>
    </li>
  );
}

/** Marks where the unread messages start. */
export function UnreadDivider() {
  return (
    <li className="flex items-center gap-3 py-2" aria-label="Nouveaux messages">
      <span className="h-px flex-1 bg-danger" />
      <span className="text-label-sm text-danger">Nouveaux</span>
    </li>
  );
}
