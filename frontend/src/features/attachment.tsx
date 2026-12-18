import { useQuery } from '@tanstack/react-query';
import { ZoomIn, ZoomOut } from 'iconoir-react';
import { type DragEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { type ChatFile, describeFile, FileCard, FileViewer, IconButton } from '#ui';
import { type ApiMessage, type Channel, SINGLE_UPLOAD } from '../app/api';
import { useSpace } from '../app/space';

/** Images shown inline: only what the server itself read as a raster image. */
const INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function useObjectUrl(blob: Blob | null | undefined, type?: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return setUrl(undefined);
    // Typed by the server's reading of the bytes, never by the name.
    const next = URL.createObjectURL(type ? new Blob([blob], { type }) : blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob, type]);
  return url;
}

/** A file in a message, with the image itself or the first page of a PDF. */
export function Attachment({
  channel,
  message,
  file,
  onOpen,
  compact,
}: {
  channel: Channel;
  message: ApiMessage;
  file: ChatFile;
  onOpen: () => void;
  compact?: boolean;
}) {
  const { session } = useSpace();
  const name = file.name ?? 'Fichier';
  const { kind } = describeFile(name, file.mediaType);
  // Large files are only downloaded: showing them would read them whole.
  const stored = message.files.some((kept) => kept.id === file.id) && file.bytes <= SINGLE_UPLOAD;
  const image = stored && kind === 'image' && INLINE.has(file.mediaType ?? '');
  const pdf = stored && kind === 'pdf';
  const preview = useQuery({
    queryKey: session.key('file-preview', file.id),
    queryFn: () =>
      image
        ? session.api.download(channel.id, message.id, file.id)
        : session.api.preview(channel.id, message.id, file.id),
    enabled: image || pdf,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 4,
    retryDelay: (attempt) => 500 * 2 ** attempt,
  });
  const src = useObjectUrl(preview.data, image ? file.mediaType : 'image/png');
  const [viewing, setViewing] = useState(false);
  return (
    <>
      <FileCard
        name={name}
        bytes={file.bytes}
        mediaType={file.mediaType}
        preview={src ? { src, alt: image ? name : '' } : null}
        previewPending={(image || pdf) && preview.isPending}
        onOpen={onOpen}
        onView={image || pdf ? () => setViewing(true) : undefined}
        compact={compact}
      />
      {viewing && image && (
        <FileViewer
          name={name}
          bytes={file.bytes}
          mediaType={file.mediaType}
          onClose={() => setViewing(false)}
          onDownload={onOpen}
        >
          {src ? (
            <img
              src={src}
              alt={name}
              className="max-h-[calc(100dvh-7rem)] max-w-full object-contain shadow-3"
            />
          ) : (
            <Waiting />
          )}
        </FileViewer>
      )}
      {viewing && pdf && (
        <PdfViewer
          channel={channel}
          message={message}
          file={file}
          name={name}
          onClose={() => setViewing(false)}
          onDownload={onOpen}
        />
      )}
    </>
  );
}

function Waiting() {
  return (
    <span className="block h-[70vh] w-[min(90vw,48rem)] animate-pulse rounded-md bg-surface-raised/60" />
  );
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/**
 * A PDF read by scrolling, all pages one under the other. Each page is rendered by the
 * isolated service once it comes near the screen, one request at a time.
 */
function PdfViewer({
  channel,
  message,
  file,
  name,
  onClose,
  onDownload,
}: {
  channel: Channel;
  message: ApiMessage;
  file: ChatFile;
  name: string;
  onClose: () => void;
  onDownload: () => void;
}) {
  const { session } = useSpace();
  const scroller = useRef<HTMLDivElement>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [count, setCount] = useState<number>();
  const [ratio, setRatio] = useState(Math.SQRT2);
  const [zoom, setZoom] = useState(2);
  const [current, setCurrent] = useState(0);
  // The renderer takes one document at a time: pages wait for each other.
  const load = (page: number) => {
    const next = queue.current
      .catch(() => {})
      .then(() => session.api.page(channel.id, message.id, file.id, page));
    queue.current = next;
    return next;
  };
  const width = `calc(min(100vw - 2rem, 56rem) * ${ZOOMS[zoom] ?? 1})`;
  const pages = Array.from({ length: count ?? 1 }, (_, index) => index);
  // Zooming keeps the page being read at the top of the screen.
  const reading = useRef(0);
  reading.current = current;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on zoom only
  useEffect(() => {
    const element = scroller.current?.querySelector<HTMLElement>(
      `[data-page="${reading.current}"]`,
    );
    if (element && scroller.current && reading.current > 0)
      scroller.current.scrollTop = element.offsetTop - 80;
  }, [zoom]);
  function follow() {
    const box = scroller.current;
    if (!box) return;
    const middle = box.scrollTop + box.clientHeight / 3;
    let seen = 0;
    for (const element of box.querySelectorAll<HTMLElement>('[data-page]')) {
      if (element.offsetTop <= middle) seen = Number(element.dataset.page);
    }
    setCurrent(seen);
  }
  return (
    <FileViewer
      name={name}
      bytes={file.bytes}
      mediaType={file.mediaType}
      onClose={onClose}
      onDownload={onDownload}
      layout="flow"
      scrollRef={scroller}
      onScroll={follow}
      controls={
        <>
          <span className="hidden px-2 text-label text-ink-muted tabular-nums sm:inline">
            {count === undefined ? 'Chargement…' : `${current + 1} / ${count}`}
          </span>
          <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-outline-soft sm:block" />
          <IconButton
            label="Dézoomer"
            disabled={zoom === 0}
            onClick={() => setZoom((level) => Math.max(0, level - 1))}
          >
            <ZoomOut className="icon" aria-hidden="true" />
          </IconButton>
          <button
            type="button"
            onClick={() => setZoom(2)}
            aria-label="Ajuster à la largeur"
            className="state-layer focus-ring min-w-14 rounded-md px-2 py-1.5 text-label text-ink tabular-nums"
          >
            {Math.round((ZOOMS[zoom] ?? 1) * 100)} %
          </button>
          <IconButton
            label="Zoomer"
            disabled={zoom === ZOOMS.length - 1}
            onClick={() => setZoom((level) => Math.min(ZOOMS.length - 1, level + 1))}
          >
            <ZoomIn className="icon" aria-hidden="true" />
          </IconButton>
        </>
      }
    >
      {pages.map((index) => (
        <PdfPage
          key={index}
          index={index}
          name={name}
          width={width}
          ratio={ratio}
          root={scroller}
          query={{
            queryKey: session.key('file-page', file.id, String(index)),
            queryFn: () => load(index),
          }}
          onLoad={(page, shape) => {
            if (index === 0) {
              setCount(page.count);
              setRatio(shape);
            }
          }}
        />
      ))}
      {count !== undefined && (
        <p className="rounded-full bg-surface-raised px-3 py-1 text-label-sm text-ink-muted">
          {count === 1 ? '1 page' : `${count} pages`}
        </p>
      )}
    </FileViewer>
  );
}

function PdfPage({
  index,
  name,
  width,
  ratio,
  root,
  query,
  onLoad,
}: {
  index: number;
  name: string;
  width: string;
  ratio: number;
  root: RefObject<HTMLDivElement | null>;
  query: {
    queryKey: readonly unknown[];
    queryFn: () => Promise<{ png: Blob; count: number } | null>;
  };
  onLoad: (page: { count: number }, ratio: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(index === 0);
  useEffect(() => {
    const element = box.current;
    if (near || !element) return;
    // Rendered a screen ahead, so scrolling rarely meets a blank page.
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { root: root.current, rootMargin: '100% 0px' },
    );
    watch.observe(element);
    return () => watch.disconnect();
  }, [near, root]);
  const page = useQuery({
    ...query,
    enabled: near,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 5 * 60_000,
    retry: 3,
    retryDelay: (attempt) => 500 * 2 ** attempt,
  });
  const src = useObjectUrl(page.data?.png, 'image/png');
  return (
    <div
      ref={box}
      data-page={index}
      style={{ width, aspectRatio: src ? undefined : `1 / ${ratio}` }}
      className="relative shrink-0 overflow-hidden bg-surface-raised shadow-3"
    >
      {src ? (
        <img
          src={src}
          alt={`${name}, page ${index + 1}`}
          className="block w-full"
          onLoad={(event) => {
            const image = event.currentTarget;
            if (page.data) onLoad(page.data, image.naturalHeight / image.naturalWidth);
          }}
        />
      ) : page.data === null || page.isError ? (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-body text-ink-muted">
          Cette page ne peut pas être affichée ici. Téléchargez le fichier pour la lire.
        </p>
      ) : (
        <span className="absolute inset-0 animate-pulse bg-surface-container" />
      )}
    </div>
  );
}

/**
 * Files dropped anywhere on a conversation. Only drags that carry files light it up, so
 * moving text around the page is not mistaken for an upload.
 */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  return {
    over,
    handlers: {
      onDragEnter: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        depth.current += 1;
        setOver(true);
      },
      onDragOver: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      },
      onDragLeave: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        const files = [...event.dataTransfer.files];
        if (files.length) onFiles(files);
      },
    },
  };
}

export function DropOverlay({ label }: { label: string }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-2 z-40 grid place-items-center rounded-lg border-2 border-primary border-dashed bg-surface/90"
    >
      <p className="text-center font-display text-title-md text-ink">{label}</p>
    </div>
  );
}
