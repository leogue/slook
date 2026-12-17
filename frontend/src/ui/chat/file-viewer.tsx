import { Download, NavArrowLeft, NavArrowRight, Xmark } from 'iconoir-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { IconButton } from '../components/icon-button';
import { describeFile, FileIcon } from './file-card';
import { formatBytes } from './format';

export type FileViewerProps = {
  name: string;
  bytes: number;
  mediaType?: string;
  onClose: () => void;
  onDownload: () => void;
  /** The image or the current page, or what to show while it loads. */
  children: ReactNode;
  /** Pages of a PDF: current one counted from 0, and the total once known. */
  pages?: { current: number; count?: number; onChange: (page: number) => void };
};

/**
 * Full-window view of a file, on the native `<dialog>`: focus stays inside, Escape closes.
 * Arrow keys turn the pages of a PDF.
 */
export function FileViewer({
  name,
  bytes,
  mediaType,
  onClose,
  onDownload,
  children,
  pages,
}: FileViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { kind, label } = describeFile(name, mediaType);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  const can = (step: number) => {
    if (!pages) return false;
    const next = pages.current + step;
    return next >= 0 && (pages.count === undefined || next < pages.count);
  };
  const turn = (step: number) => {
    if (pages && can(step)) pages.onChange(pages.current + step);
  };
  return (
    <dialog
      ref={dialog}
      aria-label={name}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') turn(1);
        if (event.key === 'ArrowLeft') turn(-1);
      }}
      className="fixed inset-0 m-0 flex h-dvh max-h-none w-dvw max-w-none flex-col bg-transparent text-ink backdrop:bg-scrim backdrop:backdrop-blur-sm open:flex"
    >
      <header className="flex shrink-0 items-center gap-3 bg-surface-raised px-4 py-2 shadow-1">
        <FileIcon kind={kind} size="sm" />
        <div className="grid min-w-0 flex-1">
          <h2 className="truncate text-label text-ink">{name}</h2>
          <p className="truncate text-label-sm text-ink-muted">
            {label} · {formatBytes(bytes)}
          </p>
        </div>
        <IconButton label="Télécharger" onClick={onDownload}>
          <Download className="icon" aria-hidden="true" />
        </IconButton>
        <IconButton label="Fermer" onClick={() => dialog.current?.close()} data-autofocus>
          <Xmark className="icon" aria-hidden="true" />
        </IconButton>
      </header>
      {/* A click beside the file closes the viewer, like Escape. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape and the close button do the same */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: backdrop area only */}
      <div
        className="grid min-h-0 flex-1 place-items-center overflow-auto p-4 sm:p-8"
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        {children}
      </div>
      {pages && (
        <footer className="flex shrink-0 items-center justify-center gap-3 pb-4">
          <div className="flex items-center gap-1 rounded-full bg-surface-raised p-1 shadow-2">
            <IconButton label="Page précédente" disabled={!can(-1)} onClick={() => turn(-1)}>
              <NavArrowLeft className="icon" aria-hidden="true" />
            </IconButton>
            <span className="min-w-24 text-center text-label text-ink" aria-live="polite">
              Page {pages.current + 1}
              {pages.count !== undefined && ` sur ${pages.count}`}
            </span>
            <IconButton label="Page suivante" disabled={!can(1)} onClick={() => turn(1)}>
              <NavArrowRight className="icon" aria-hidden="true" />
            </IconButton>
          </div>
        </footer>
      )}
    </dialog>
  );
}
