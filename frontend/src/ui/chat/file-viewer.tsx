import { clsx } from 'clsx';
import { Download, Xmark } from 'iconoir-react';
import { type ReactNode, type Ref, type UIEvent, useEffect, useRef } from 'react';
import { IconButton } from '../components/icon-button';
import { describeFile, FileIcon } from './file-card';
import { formatBytes } from './format';

export type FileViewerProps = {
  name: string;
  bytes: number;
  mediaType?: string;
  onClose: () => void;
  onDownload: () => void;
  /** Controls in the middle of the bar, such as the page and the zoom of a PDF. */
  controls?: ReactNode;
  /** The image, or the pages one under the other. */
  children: ReactNode;
  /** `center` for a single image, `flow` for pages read by scrolling. */
  layout?: 'center' | 'flow';
  scrollRef?: Ref<HTMLDivElement>;
  onScroll?: (event: UIEvent<HTMLDivElement>) => void;
};

/**
 * Full-window view of a file on the native `<dialog>`: focus stays inside, Escape closes,
 * the arrow and page keys scroll. A click on the dark area around the file closes it.
 */
export function FileViewer({
  name,
  bytes,
  mediaType,
  onClose,
  onDownload,
  controls,
  children,
  layout = 'center',
  scrollRef,
  onScroll,
}: FileViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { kind, label } = describeFile(name, mediaType);
  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    element.showModal();
    element.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);
  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      aria-label={name}
      onClose={onClose}
      className="fixed inset-0 m-0 h-dvh max-h-none w-dvw max-w-none bg-scrim text-ink backdrop:bg-scrim backdrop:backdrop-blur-md open:flex open:flex-col"
    >
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center p-3">
        <div className="pointer-events-auto flex w-full max-w-5xl items-center gap-2 rounded-lg bg-surface-raised/95 py-1.5 pr-1.5 pl-3 shadow-2 backdrop-blur">
          <FileIcon kind={kind} size="sm" />
          <div className="grid min-w-0 flex-1">
            <h2 className="truncate text-label text-ink">{name}</h2>
            <p className="truncate text-label-sm text-ink-muted">
              {label} · {formatBytes(bytes)}
            </p>
          </div>
          {controls && <div className="flex shrink-0 items-center gap-1">{controls}</div>}
          <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-outline-soft" />
          <IconButton label="Télécharger" onClick={onDownload}>
            <Download className="icon" aria-hidden="true" />
          </IconButton>
          <IconButton label="Fermer" onClick={close}>
            <Xmark className="icon" aria-hidden="true" />
          </IconButton>
        </div>
      </header>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape and the close button do the same */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the area around the file only */}
      <div
        ref={scrollRef}
        // Focusable, so the keyboard scrolls the pages without a click first.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region
        tabIndex={0}
        data-autofocus
        onScroll={onScroll}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        className={clsx(
          // Two layers of scrim: the conversation behind fades out of the way.
          'min-h-0 flex-1 overflow-auto overscroll-contain bg-scrim outline-none',
          layout === 'center'
            ? 'grid place-items-center px-4 pt-20 pb-6 sm:px-8'
            : 'flex flex-col items-center gap-4 px-4 pt-20 pb-10 sm:px-8',
        )}
      >
        {children}
      </div>
    </dialog>
  );
}
