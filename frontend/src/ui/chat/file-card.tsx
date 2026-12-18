import { clsx } from 'clsx';
import {
  Archive,
  Code,
  Download,
  EmptyPage,
  Journal,
  MediaImage,
  MediaVideo,
  MusicDoubleNote,
  Page,
  Presentation,
  Refresh,
  Table2Columns,
  Text,
  Xmark,
} from 'iconoir-react';
import type { ComponentType, ReactNode, SVGProps } from 'react';
import { IconButton } from '../components/icon-button';
import { formatBytes } from './format';

export type FileKind =
  | 'pdf'
  | 'image'
  | 'archive'
  | 'document'
  | 'sheet'
  | 'slides'
  | 'text'
  | 'code'
  | 'audio'
  | 'video'
  | 'other';

type Look = { label: string; icon: ComponentType<SVGProps<SVGSVGElement>>; tile: string };

/** Tile colors use the theme's container tokens so that both themes stay readable. */
const looks: Record<FileKind, Look> = {
  pdf: { label: 'PDF', icon: Page, tile: 'bg-danger text-on-danger' },
  image: { label: 'Image', icon: MediaImage, tile: 'bg-tertiary text-on-tertiary' },
  archive: {
    label: 'Archive',
    icon: Archive,
    tile: 'bg-warning-container text-on-warning-container',
  },
  document: { label: 'Document', icon: Journal, tile: 'bg-primary text-on-primary' },
  sheet: { label: 'Feuille de calcul', icon: Table2Columns, tile: 'bg-success text-on-success' },
  slides: {
    label: 'Présentation',
    icon: Presentation,
    tile: 'bg-warning-container text-on-warning-container',
  },
  text: { label: 'Texte', icon: Text, tile: 'bg-secondary text-on-secondary' },
  code: { label: 'Code', icon: Code, tile: 'bg-secondary text-on-secondary' },
  audio: { label: 'Audio', icon: MusicDoubleNote, tile: 'bg-tertiary text-on-tertiary' },
  video: { label: 'Vidéo', icon: MediaVideo, tile: 'bg-tertiary text-on-tertiary' },
  other: { label: 'Fichier', icon: EmptyPage, tile: 'bg-surface-container-high text-ink' },
};

const byExtension: Record<string, [FileKind, string?]> = {
  pdf: ['pdf'],
  png: ['image', 'Image PNG'],
  jpg: ['image', 'Image JPEG'],
  jpeg: ['image', 'Image JPEG'],
  gif: ['image', 'Image GIF'],
  webp: ['image', 'Image WebP'],
  svg: ['image', 'Image SVG'],
  heic: ['image', 'Image HEIC'],
  zip: ['archive', 'Archive ZIP'],
  rar: ['archive', 'Archive RAR'],
  '7z': ['archive', 'Archive 7z'],
  gz: ['archive', 'Archive GZ'],
  tar: ['archive', 'Archive TAR'],
  doc: ['document', 'Document Word'],
  docx: ['document', 'Document Word'],
  odt: ['document', 'Document ODT'],
  rtf: ['document', 'Document RTF'],
  pages: ['document', 'Document Pages'],
  xls: ['sheet', 'Feuille Excel'],
  xlsx: ['sheet', 'Feuille Excel'],
  ods: ['sheet', 'Feuille ODS'],
  csv: ['sheet', 'CSV'],
  numbers: ['sheet', 'Feuille Numbers'],
  ppt: ['slides', 'Présentation PowerPoint'],
  pptx: ['slides', 'Présentation PowerPoint'],
  odp: ['slides', 'Présentation ODP'],
  key: ['slides', 'Présentation Keynote'],
  txt: ['text', 'Texte'],
  md: ['text', 'Markdown'],
  json: ['code', 'JSON'],
  js: ['code', 'JavaScript'],
  ts: ['code', 'TypeScript'],
  py: ['code', 'Python'],
  rs: ['code', 'Rust'],
  sql: ['code', 'SQL'],
  html: ['code', 'HTML'],
  css: ['code', 'CSS'],
  yaml: ['code', 'YAML'],
  yml: ['code', 'YAML'],
  sh: ['code', 'Shell'],
  mp3: ['audio', 'Audio MP3'],
  wav: ['audio', 'Audio WAV'],
  m4a: ['audio', 'Audio M4A'],
  mp4: ['video', 'Vidéo MP4'],
  mov: ['video', 'Vidéo MOV'],
  webm: ['video', 'Vidéo WebM'],
};

/**
 * Kind and label of a file, for display only. The type the server read from the bytes
 * comes first: a renamed file shows what it is, not what its name claims. The extension
 * only refines what the bytes cannot tell (a ZIP that is a Word document, text that is CSV).
 */
export function describeFile(name: string, mediaType?: string): { kind: FileKind; label: string } {
  const extension = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  const [guessed, precise] = byExtension[extension] ?? ['other'];
  const proven: FileKind | undefined =
    mediaType === 'application/pdf' ? 'pdf' : mediaType?.startsWith('image/') ? 'image' : undefined;
  if (proven) {
    const label =
      proven === guessed && precise ? precise : proven === 'pdf' ? 'PDF' : imageLabel(mediaType);
    return { kind: proven, label };
  }
  const agrees =
    !mediaType ||
    mediaType === 'application/octet-stream' ||
    (mediaType === 'application/zip' &&
      ['archive', 'document', 'sheet', 'slides'].includes(guessed)) ||
    (mediaType === 'text/plain' && ['text', 'code', 'sheet'].includes(guessed));
  // Bytes that are not a PDF or an image never get those looks from a name alone.
  if (agrees && guessed !== 'pdf' && guessed !== 'image')
    return { kind: guessed, label: precise ?? looks[guessed].label };
  if (mediaType === 'application/zip') return { kind: 'archive', label: 'Archive ZIP' };
  if (mediaType === 'text/plain') return { kind: 'text', label: 'Texte' };
  return { kind: 'other', label: extension ? `Fichier ${extension.toUpperCase()}` : 'Fichier' };
}

function imageLabel(mediaType?: string) {
  const sub = mediaType?.split('/')[1];
  return sub
    ? `Image ${sub === 'jpeg' ? 'JPEG' : sub === 'webp' ? 'WebP' : sub.toUpperCase()}`
    : 'Image';
}

export function FileIcon({ kind, size = 'md' }: { kind: FileKind; size?: 'sm' | 'md' }) {
  const { icon: Icon, tile } = looks[kind];
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'grid shrink-0 place-items-center rounded-sm',
        size === 'md' ? 'size-10 [&_.icon]:size-5' : 'size-8 [&_.icon]:size-4',
        tile,
      )}
    >
      <Icon className="icon" />
    </span>
  );
}

export type FileCardProps = {
  name: string;
  bytes: number;
  mediaType?: string;
  /** An image or the first page of a PDF, shown under the header. */
  preview?: { src: string; alt: string } | null;
  /** Shown while the preview is on its way. */
  previewPending?: boolean;
  /** Downloads the file. */
  onOpen?: () => void;
  /** Opens the file in the viewer; without it, a click downloads. */
  onView?: () => void;
  /** Smaller, for a message with several files side by side. */
  compact?: boolean;
};

/** A file in a message: icon by kind, name, kind and size, then a preview when there is one. */
export function FileCard({
  name,
  bytes,
  mediaType,
  preview,
  previewPending,
  onOpen,
  onView,
  compact = false,
}: FileCardProps) {
  const { kind, label } = describeFile(name, mediaType);
  const meta = `${label} · ${formatBytes(bytes)}`;
  const primary = onView ?? onOpen;
  const verb = onView ? 'Ouvrir' : 'Télécharger';
  const download = onView && (
    <IconButton size="sm" label={`Télécharger ${name}`} onClick={onOpen} className="shrink-0">
      <Download className="icon" aria-hidden="true" />
    </IconButton>
  );
  if (kind === 'image' && (preview || previewPending)) {
    return (
      <figure className="group/file relative w-fit max-w-full">
        <button
          type="button"
          onClick={primary}
          aria-label={`${verb} ${name}, ${meta}`}
          className="focus-ring block cursor-zoom-in overflow-hidden rounded-md border border-outline-soft bg-surface-container"
        >
          {preview ? (
            <img
              src={preview.src}
              alt={preview.alt}
              className={clsx(
                'max-w-full object-contain',
                compact ? 'max-h-48 sm:max-w-64' : 'max-h-80 sm:max-w-md',
              )}
            />
          ) : (
            <span className="block h-48 w-72 animate-pulse" />
          )}
        </button>
        <figcaption className="mt-1 flex items-center gap-2 text-label-sm text-ink-muted">
          <span className="truncate">{name}</span>
          <span className="shrink-0">{formatBytes(bytes)}</span>
          {download}
        </figcaption>
      </figure>
    );
  }
  return (
    <div
      className={clsx(
        'overflow-hidden rounded-md border border-outline-soft bg-surface-container',
        compact ? 'w-72 max-w-full' : 'w-full max-w-md',
      )}
    >
      <div className="flex items-center pr-2">
        <button
          type="button"
          onClick={primary}
          aria-label={`${verb} ${name}, ${meta}`}
          className="state-layer focus-ring flex min-w-0 flex-1 items-center gap-3 p-3 text-left"
        >
          <FileIcon kind={kind} />
          <span className="grid min-w-0 flex-1">
            <span className="truncate text-label text-ink">{name}</span>
            <span className="truncate text-label-sm text-ink-muted">{meta}</span>
          </span>
          {!onView && <Download className="icon shrink-0 text-ink-muted" aria-hidden="true" />}
        </button>
        {download}
      </div>
      {kind === 'pdf' &&
        (preview ? (
          <button
            type="button"
            onClick={primary}
            tabIndex={-1}
            aria-hidden="true"
            className={clsx(
              'block w-full cursor-zoom-in overflow-hidden border-t border-outline-soft',
              compact ? 'max-h-40' : 'max-h-72',
            )}
          >
            <img src={preview.src} alt="" className="w-full object-cover object-top" />
          </button>
        ) : previewPending ? (
          <span className="block h-40 animate-pulse border-t border-outline-soft bg-surface-container-high" />
        ) : null)}
    </div>
  );
}

/** A file on its way to a message: how much is sent, then a retry if it failed. */
export function UploadCard({
  name,
  bytes,
  sent,
  failed,
  onCancel,
  onRetry,
  compact = false,
}: {
  name: string;
  bytes: number;
  sent: number;
  failed: boolean;
  onCancel: () => void;
  onRetry: () => void;
  compact?: boolean;
}): ReactNode {
  const { kind } = describeFile(name);
  const percent = Math.min(100, Math.floor((sent / bytes) * 100));
  return (
    <div
      className={clsx(
        'flex items-center gap-3 rounded-md border border-outline-soft bg-surface-container p-3 pr-2',
        compact ? 'w-72 max-w-full' : 'w-full max-w-md',
      )}
    >
      <FileIcon kind={kind} />
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="truncate text-label text-ink">{name}</span>
        <span
          role="progressbar"
          aria-label={`Envoi de ${name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="block h-1 overflow-hidden rounded-full bg-surface-container-high"
        >
          <span
            className={clsx(
              'block h-full rounded-full transition-[width]',
              failed ? 'bg-danger' : 'bg-primary',
            )}
            style={{ width: `${failed ? 100 : percent}%` }}
          />
        </span>
        <span className={clsx('truncate text-label-sm', failed ? 'text-danger' : 'text-ink-muted')}>
          {failed
            ? 'Échec de l’envoi'
            : `${formatBytes(sent)} sur ${formatBytes(bytes)} · ${percent} %`}
        </span>
      </span>
      {failed && (
        <IconButton size="sm" label={`Réessayer l’envoi de ${name}`} onClick={onRetry}>
          <Refresh className="icon" aria-hidden="true" />
        </IconButton>
      )}
      <IconButton size="sm" label={`Annuler l’envoi de ${name}`} onClick={onCancel}>
        <Xmark className="icon" aria-hidden="true" />
      </IconButton>
    </div>
  );
}

/** The file waiting in the composer, before sending. */
export function FileChip({
  name,
  bytes,
  type,
  onRemove,
}: {
  name: string;
  bytes: number;
  /** The browser's guess, enough to pick an icon before the server reads the bytes. */
  type?: string;
  onRemove: () => void;
}): ReactNode {
  const { kind, label } = describeFile(
    name,
    type === 'application/pdf' || type?.startsWith('image/') ? type : undefined,
  );
  return (
    <div className="flex w-72 max-w-full items-center gap-3 rounded-md border border-outline-soft bg-surface-container py-2 pr-1 pl-2">
      <FileIcon kind={kind} />
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-label text-ink">{name}</span>
        <span className="truncate text-label-sm text-ink-muted">
          {label} · {formatBytes(bytes)}
        </span>
      </span>
      <IconButton size="sm" label={`Retirer ${name}`} onClick={onRemove}>
        <Xmark className="icon" aria-hidden="true" />
      </IconButton>
    </div>
  );
}
