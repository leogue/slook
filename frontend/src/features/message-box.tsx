import { useQuery } from '@tanstack/react-query';
import { Attachment } from 'iconoir-react';
import { type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { type ChatAuthor, Composer, FileChip, IconButton } from '#ui';
import { type Channel, MAX_UPLOAD } from '../app/api';
import { CHANNEL_MENTION, filesText, isWritten, mentionedIn } from '../app/convert';
import { isCode } from '../app/errors';
import { place, type SpaceSession } from '../app/session';
import { useSpace } from '../app/space';
import { toast, toastError } from '../app/toast';
import { useGroups } from './groups';

const MAX_FILE = MAX_UPLOAD;
/** The server keeps at most this many files per message. */
const MAX_FILES = 10;
const MAX_TEXT = 16 * 1024;
const SAVE_AFTER_MS = 800;

/**
 * The private draft follows the person from one device to another. What is being typed here
 * always wins over a draft arriving from elsewhere.
 */
function useDraft(session: SpaceSession, channel: string, thread?: string) {
  const [text, setText] = useState('');
  const revision = useRef<string | undefined>(undefined);
  const touched = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const { data } = useQuery({
    queryKey: session.key('draft', channel, thread ?? 'channel'),
    queryFn: async () => {
      try {
        return await session.api.draft(channel, thread);
      } catch (error) {
        if (isCode(error, 'not_found')) return null;
        throw error;
      }
    },
    // Another device may have written since.
    staleTime: 0,
  });
  useEffect(() => {
    if (data === undefined || touched.current) return;
    revision.current = data?.revision;
    setText(data?.text ?? '');
  }, [data]);

  const store = useMemo(() => {
    const write = async (value: string) => {
      try {
        if (value.trim()) {
          const saved = await session.api.saveDraft(channel, thread, value, revision.current);
          revision.current = saved.revision;
        } else if (revision.current) {
          await session.api.deleteDraft(channel, thread, revision.current);
          revision.current = undefined;
        }
      } catch (error) {
        if (!isCode(error, 'version_mismatch') && !isCode(error, 'not_found')) return;
        // Another device wrote first. Keep this text on screen; adopt the new revision so
        // that only a further keystroke here replaces the other draft.
        const current = await session.api.draft(channel, thread).catch(() => null);
        revision.current = current?.revision;
      }
    };
    // One request at a time: each one needs the revision of the previous one.
    return (value: string, delay: number) => {
      clearTimeout(timer.current);
      const run = () => {
        timer.current = undefined;
        queue.current = queue.current.then(() => write(value));
      };
      if (delay) timer.current = setTimeout(run, delay);
      else run();
    };
  }, [session, channel, thread]);

  const latest = useRef(text);
  latest.current = text;
  // Leaving the conversation saves at once what was waiting.
  useEffect(
    () => () => {
      if (timer.current !== undefined) store(latest.current, 0);
    },
    [store],
  );

  return {
    text,
    change(value: string) {
      touched.current = true;
      setText(value);
      store(value, SAVE_AFTER_MS);
    },
    clear() {
      setText('');
      store('', 0);
      touched.current = false;
    },
  };
}

export type MessageBoxHandle = {
  /** Files dropped on the conversation; only the first one is kept. */
  attach: (files: File[]) => void;
};

export function MessageBox({
  channel,
  thread,
  label,
  placeholder,
  ref,
}: {
  channel: Channel;
  thread?: string;
  label: string;
  placeholder: string;
  ref?: Ref<MessageBoxHandle>;
}) {
  const { session, people, me } = useSpace();
  const draft = useDraft(session, channel.id, thread);
  const [files, setFiles] = useState<File[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  function take(chosen: File[]) {
    const fitting = chosen.filter((file) => file.size > 0 && file.size <= MAX_FILE);
    if (fitting.length < chosen.length)
      toast(
        chosen.length === 1
          ? 'Choisissez un fichier non vide de 1 Go au maximum.'
          : 'Les fichiers vides ou de plus de 1 Go sont ignorés.',
      );
    const same = (a: File, b: File) =>
      a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
    const added = fitting.filter((file) => !files.some((kept) => same(kept, file)));
    if (files.length + added.length > MAX_FILES)
      toast(`${MAX_FILES} fichiers au plus par message.`);
    setFiles([...files, ...added].slice(0, MAX_FILES));
  }
  useImperativeHandle(ref, () => ({ attach: take }));
  const participants = useQuery({
    queryKey: session.key('participants', channel.id),
    queryFn: () => session.api.participants(channel.id),
  });
  const groups = useGroups();
  const direct = channel.kind === 'direct' || channel.kind === 'group_direct';
  const mentionable = useMemo(() => {
    const ids = new Set(
      participants.data?.filter((p) => p.kind === 'human' && !p.self).map((p) => p.id),
    );
    const present = people
      .filter((person) => ids.has(person.id))
      .map((person) => ({ ...person, role: undefined }));
    if (direct) return present;
    // Whole channel: its owner only, as the server allows.
    const everyone: ChatAuthor[] =
      channel.role === 'owner'
        ? [
            {
              id: 'channel',
              name: CHANNEL_MENTION,
              kind: 'person',
              initials: '#',
              role: 'Tous les participants',
            },
          ]
        : [];
    const teams: ChatAuthor[] = (groups.data ?? []).map((group) => ({
      id: `group:${group.id}`,
      name: group.handle,
      kind: 'person',
      initials: '@',
      role:
        group.members.length === 1
          ? 'Groupe · 1 personne'
          : `Groupe · ${group.members.length} personnes`,
    }));
    return [...everyone, ...teams, ...present];
  }, [participants.data, people, groups.data, direct, channel.role]);

  function send(written: string) {
    // The server requires a text: files sent alone are announced by name or by number.
    const text = written || (files.length ? filesText(files.map((file) => file.name)) : '');
    if (!text) return;
    if (new TextEncoder().encode(text).length > MAX_TEXT) {
      toast('Ce message est trop long. Raccourcissez-le ou joignez un fichier.');
      // The field empties itself after sending: put the text back.
      setTimeout(() => draft.change(written));
      return;
    }
    const named = mentionedIn(text, mentionable);
    const group = named.find((id) => id.startsWith('group:'))?.slice('group:'.length);
    const persons = named.filter((id) => id !== 'channel' && !id.startsWith('group:'));
    const everyone = named.includes('channel') && isWritten(text, CHANNEL_MENTION);
    // The server takes a group alone: its members are the ones notified.
    if (group && (persons.length || everyone))
      toast('Seuls les membres du groupe mentionné seront notifiés.');
    session.send({
      channel: channel.id,
      thread,
      text,
      mentions: group ? [] : persons,
      mentionChannel: !group && everyone,
      mentionGroup: group,
      files,
    });
    setFiles([]);
    draft.clear();
  }

  return (
    // Files pasted into the field below.
    <div
      className="shrink-0 px-3 pb-2 sm:px-6"
      onPaste={(event) => {
        const files = [...event.clipboardData.files];
        if (!files.length) return;
        event.preventDefault();
        take(files);
      }}
    >
      {files.length > 0 && (
        <ul aria-label="Fichiers joints" className="mb-2 flex flex-wrap gap-2">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.size}-${file.lastModified}`}>
              <FileChip
                name={file.name}
                bytes={file.size}
                type={file.type}
                onRemove={() => setFiles((current) => current.filter((_, at) => at !== index))}
              />
            </li>
          ))}
        </ul>
      )}
      <Composer
        value={draft.text}
        onValueChange={(value) => {
          if (value) draft.change(value);
          else if (draft.text) draft.clear();
          session.announceTyping(channel.id, thread, value.trim() !== '');
        }}
        label={label}
        placeholder={placeholder}
        mentionable={mentionable}
        allowEmpty={files.length > 0}
        onSend={send}
        actions={
          <>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              aria-label="Fichier à joindre"
              onChange={(event) => {
                const chosen = [...(event.target.files ?? [])];
                event.target.value = '';
                take(chosen);
              }}
            />
            <IconButton label="Joindre un fichier" onClick={() => picker.current?.click()}>
              <Attachment className="icon" aria-hidden="true" />
            </IconButton>
          </>
        }
      />
      <Typing where={place(channel.id, thread)} self={me?.id} />
    </div>
  );
}

function Typing({ where, self }: { where: string; self?: string }) {
  const { session, authorOf } = useSpace();
  const writing = Object.keys(session.typing.use()[where] ?? {})
    .filter((id) => id !== self)
    .map((id): ChatAuthor => authorOf(id));
  const names = writing.map((person) => person.name);
  return (
    <p aria-live="polite" className="h-5 truncate px-3 pt-0.5 text-label-sm text-ink-muted">
      {names.length === 1 && `${names[0]} écrit…`}
      {names.length === 2 && `${names[0]} et ${names[1]} écrivent…`}
      {names.length > 2 && 'Plusieurs personnes écrivent…'}
    </p>
  );
}

/** Instead of the field, when the reader may not write. */
export function ReadOnlyNotice({ channel }: { channel: Channel }) {
  const { session } = useSpace();
  const [busy, setBusy] = useState(false);
  const canJoin = !channel.joined && !channel.archived && channel.kind === 'public_channel';
  return (
    <div className="mx-3 mb-6 flex items-center justify-between gap-4 rounded-xl bg-surface-container px-5 py-3 sm:mx-6">
      <p className="text-ink-muted">
        {channel.archived
          ? 'Ce canal est archivé : il se lit sans se modifier.'
          : canJoin
            ? 'Vous lisez ce canal sans y participer.'
            : 'Seuls les gestionnaires publient dans ce canal.'}
      </p>
      {canJoin && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await session.api.join(channel.id);
              await session.cache.invalidateQueries({ queryKey: session.key('channels') });
            } catch (error) {
              toastError(error);
            } finally {
              setBusy(false);
            }
          }}
          className="state-layer focus-ring shrink-0 rounded-pill bg-primary px-5 py-2 text-label text-on-primary"
        >
          Rejoindre
        </button>
      )}
    </div>
  );
}
