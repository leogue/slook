import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type DragEvent, useEffect, useRef, useState } from 'react';
import { type ChatFile, describeFile, FileCard, FileViewer } from '#ui';
import type { ApiMessage, Channel } from '../app/api';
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
}: {
  channel: Channel;
  message: ApiMessage;
  file: ChatFile;
  onOpen: () => void;
}) {
  const { session } = useSpace();
  const name = file.name ?? 'Fichier';
  const { kind } = describeFile(name, file.mediaType);
  const stored = file.id === message.file?.id;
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
    retry: false,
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
            <img src={src} alt={name} className="max-h-full max-w-full object-contain shadow-3" />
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
          fallback={src}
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

/** A PDF page by page, each rendered on demand by the isolated service. */
function PdfViewer({
  channel,
  message,
  file,
  name,
  fallback,
  onClose,
  onDownload,
}: {
  channel: Channel;
  message: ApiMessage;
  file: ChatFile;
  name: string;
  /** The small first page already shown in the conversation. */
  fallback?: string;
  onClose: () => void;
  onDownload: () => void;
}) {
  const { session } = useSpace();
  const cache = useQueryClient();
  const [current, setCurrent] = useState(0);
  const [count, setCount] = useState<number>();
  const pageQuery = (page: number) => ({
    queryKey: session.key('file-page', file.id, String(page)),
    queryFn: () => session.api.page(channel.id, message.id, file.id, page),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 5 * 60_000,
    retry: false,
  });
  const page = useQuery(pageQuery(current));
  const known = page.data?.count;
  useEffect(() => {
    if (known) setCount(known);
  }, [known]);
  // One page ahead, once this one is there: the renderer handles one document at a time.
  useEffect(() => {
    if (page.isSuccess && count !== undefined && current + 1 < count)
      void cache.prefetchQuery(pageQuery(current + 1));
  });
  const src = useObjectUrl(page.data?.png, 'image/png');
  return (
    <FileViewer
      name={name}
      bytes={file.bytes}
      mediaType={file.mediaType}
      onClose={onClose}
      onDownload={onDownload}
      pages={{ current, count, onChange: setCurrent }}
    >
      {src ? (
        <img
          src={src}
          alt={`${name}, page ${current + 1}`}
          className="max-w-full bg-white shadow-3 sm:max-w-[min(100%,56rem)]"
        />
      ) : page.isPending ? (
        <Waiting />
      ) : (
        <div className="grid max-w-md justify-items-center gap-4 text-center">
          {current === 0 && fallback && (
            <img src={fallback} alt={`${name}, page 1`} className="max-w-full bg-white shadow-3" />
          )}
          <p className="rounded-md bg-surface-raised px-4 py-3 text-body text-ink">
            Cette page ne peut pas être affichée ici. Téléchargez le fichier pour la lire.
          </p>
        </div>
      )}
    </FileViewer>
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
