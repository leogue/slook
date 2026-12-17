import { useQuery } from '@tanstack/react-query';
import { type DragEvent, useEffect, useRef, useState } from 'react';
import { type ChatFile, describeFile, FileCard } from '#ui';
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
  return (
    <FileCard
      name={name}
      bytes={file.bytes}
      mediaType={file.mediaType}
      preview={src ? { src, alt: image ? name : '' } : null}
      previewPending={(image || pdf) && preview.isPending}
      onOpen={onOpen}
    />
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
