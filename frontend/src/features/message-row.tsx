import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import {
  type BubblePosition,
  Button,
  type ChatMessage,
  Dialog,
  EmojiPicker,
  ForwardDialog,
  formatDay,
  formatTime,
  Message,
  UploadCard,
} from '#ui';
import { type ApiMessage, type Channel, SINGLE_UPLOAD } from '../app/api';
import { recent } from '../app/auth';
import { fileName, isDirect, kindOf, toChatMessage } from '../app/convert';
import { useSpace } from '../app/space';
import { createStore } from '../app/store';
import { toast, toastError } from '../app/toast';
import { Attachment } from './attachment';
import { linkTo, useGo } from './navigation';

type Target = { channel: Channel; message: ApiMessage };
/** What a message opened outside of its row. One instance each, whatever the row. */
const picking = createStore<(Target & { anchor: HTMLElement }) | null>(null);
const deleting = createStore<(Target & { moderate: boolean }) | null>(null);
const forwarding = createStore<Target | null>(null);

export function copy(text: string, done: string) {
  const failed = () =>
    toast('La copie a échoué. Vérifiez que le navigateur autorise le presse-papiers.');
  if (!navigator.clipboard) return failed();
  navigator.clipboard.writeText(text).then(() => toast(done), failed);
}

/** A message of the server, with every action the reader's rights allow. */
export function MessageRow({
  channel,
  message,
  view,
  position,
  inThread = false,
}: {
  channel: Channel;
  message: ApiMessage;
  view: ChatMessage;
  position: BubblePosition;
  inThread?: boolean;
}) {
  const { session, authorOf, me, channels, labelOf } = useSpace();
  const { api } = session;
  // Files still on their way, shown after those already there.
  const uploads = session.uploads.use().filter((upload) => upload.message === message.id);
  const sending = new Map(uploads.map((upload) => [`upload:${upload.key}`, upload]));
  const shown: ChatMessage = uploads.length
    ? {
        ...view,
        files: [
          ...(view.files ?? []),
          ...uploads.map((upload) => ({
            id: `upload:${upload.key}`,
            bytes: upload.bytes,
            name: upload.name,
          })),
        ],
      }
    : view;
  const { org = '', workspace = '' } = useParams({ strict: false });
  const go = useGo();
  const own = message.author_id === me?.id;
  const writable = channel.joined && !channel.archived;
  const active = picking.use()?.message.id === message.id;

  const [peeked, setPeeked] = useState<string>();
  const [history, setHistory] = useState(false);
  const reactors = useQuery({
    queryKey: session.key('reactors', channel.id, message.id, peeked),
    queryFn: () => api.reactors(channel.id, message.id, peeked ?? ''),
    enabled: peeked !== undefined && peeked in message.reactions,
  });

  // The reader's own rights decide what they see of the original, on every display.
  const { reference } = message;
  const source = useQuery({
    queryKey: session.key('source', reference?.message_id, String(reference?.version)),
    queryFn: () => api.message(reference?.channel_id ?? '', reference?.message_id ?? ''),
    enabled: reference !== null,
    staleTime: 0,
  });
  const original =
    reference && source.data?.version === reference.version ? source.data : undefined;

  const attempt = (action: () => Promise<unknown>) => void action().catch(toastError);
  const explain = () =>
    toast(
      channel.archived
        ? 'Ce canal est archivé : il se lit sans se modifier.'
        : 'Rejoignez le canal pour participer.',
    );

  return (
    <>
      <Message
        message={
          original
            ? {
                ...shown,
                forwarded: {
                  authorId: original.author_id,
                  source: labelOf(channels?.find((c) => c.id === original.channel_id)),
                  text: original.text,
                  sentAt: new Date(original.created_at),
                },
              }
            : shown
        }
        author={authorOf(message.author_id)}
        own={own}
        position={position}
        authorOf={authorOf}
        active={active}
        onToggleReaction={(emoji) =>
          writable ? void session.react(channel.id, message, emoji) : explain()
        }
        onPickReaction={(anchor) =>
          writable ? picking.set({ channel, message, anchor }) : explain()
        }
        peopleOf={(emoji) =>
          emoji === peeked
            ? reactors.data
                ?.map((person) => (person.self ? 'Vous' : authorOf(person.principal_id).name))
                .join(', ')
            : undefined
        }
        onPeekReaction={setPeeked}
        onOpenThread={inThread ? undefined : () => go.panel({ thread: message.thread_id })}
        onOpenProfile={() => go.panel({ panel: 'profile', person: message.author_id })}
        onOpenForwarded={
          original && (() => go.channel(original.channel_id, { message: original.id }))
        }
        onShowEdits={own && channel.joined ? () => setHistory(true) : undefined}
        onEdit={
          writable && channel.can_post
            ? (text) =>
                attempt(async () => {
                  await api.edit(channel.id, message.id, message.version, text);
                  await session.sync(channel.id);
                })
            : undefined
        }
        onDelete={writable ? () => deleting.set({ channel, message, moderate: false }) : undefined}
        onModerate={
          writable && channel.can_moderate
            ? () => deleting.set({ channel, message, moderate: true })
            : undefined
        }
        onForward={() => forwarding.set({ channel, message })}
        onTogglePin={
          writable
            ? () =>
                attempt(async () => {
                  await api.pin(channel.id, message.id, !message.pinned);
                  await session.sync(channel.id);
                })
            : undefined
        }
        onToggleSave={
          channel.joined ? () => attempt(() => session.save(channel.id, message)) : undefined
        }
        onCopyLink={() => copy(linkTo(org, workspace, channel.id, message.id), 'Lien copié')}
        onCopyText={() => copy(message.text ?? '', 'Message copié')}
        renderFile={(file, compact) => {
          const upload = sending.get(file.id);
          return upload ? (
            <UploadCard
              name={upload.name}
              bytes={upload.bytes}
              sent={upload.sent}
              failed={upload.failed}
              compact={compact}
              onCancel={() => session.cancelUpload(upload.key)}
              onRetry={() => session.retryUpload(upload.key)}
            />
          ) : (
            <Attachment
              compact={compact}
              channel={channel}
              message={message}
              file={file}
              onOpen={() => download(file.id)}
            />
          );
        }}
        onDownload={(id) => download(id)}
      />
      {history && (
        <EditsDialog channel={channel} message={message} onClose={() => setHistory(false)} />
      )}
    </>
  );

  function download(id: string) {
    return attempt(async () => {
      const stored = message.files.find((file) => file.id === id);
      if (stored && stored.bytes > SINGLE_UPLOAD) {
        // Too large to hold in the page: the browser saves it as it comes, under its name.
        Object.assign(document.createElement('a'), {
          href: api.fileUrl(channel.id, message.id, id),
        }).click();
        return;
      }
      const content = stored
        ? await api.download(channel.id, message.id, id)
        : await api.downloadText(channel.id, message.id, id);
      const name = stored
        ? stored.name ||
          (message.files.length === 1 ? await fileName(message.text, content) : 'fichier')
        : 'document.txt';
      // Saved, never opened here: a received file stays untrusted.
      const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
      Object.assign(document.createElement('a'), { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
  }
}

/** Dialogs shared by all the messages of the screen. */
export function MessageDialogs() {
  const { session, authorOf, channels = [], labelOf, people } = useSpace();
  const { org = '', workspace = '' } = useParams({ strict: false });
  const go = useGo();
  const picked = picking.use();
  const removal = deleting.use();
  const forward = forwarding.use();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!removal) return;
    const { channel, message, moderate } = removal;
    setBusy(true);
    try {
      if (moderate) {
        deleting.set(null);
        await recent(() => session.api.moderate(channel.id, message.id, message.version));
      } else {
        await session.api.remove(channel.id, message.id, message.version);
        deleting.set(null);
      }
      await session.sync(channel.id);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <EmojiPicker
        anchor={picked?.anchor ?? null}
        onClose={() => picking.set(null)}
        onPick={(emoji) => picked && void session.react(picked.channel.id, picked.message, emoji)}
      />
      <ForwardDialog
        open={forward !== null}
        onClose={() => forwarding.set(null)}
        message={forward && toChatMessage(forward.message, authorOf)}
        author={forward ? authorOf(forward.message.author_id) : undefined}
        source={{
          label: labelOf(forward?.channel),
          private: forward !== null && kindOf(forward.channel) !== 'public',
        }}
        destinations={channels
          .filter((c) => c.can_post && c.joined && !c.archived && c.id !== forward?.channel.id)
          .map((c) => ({
            id: c.id,
            kind: kindOf(c),
            label: labelOf(c),
            members: isDirect(c)
              ? people.filter(
                  (person) =>
                    c.direct_members?.includes(person.id) && labelOf(c).includes(person.name),
                )
              : [],
          }))}
        onCopyLink={() =>
          forward &&
          copy(linkTo(org, workspace, forward.channel.id, forward.message.id), 'Lien copié')
        }
        onForward={(destination, note) => {
          if (!forward) return;
          const reference = {
            kind: 'forward' as const,
            message_id: forward.message.id,
            version: forward.message.version,
          };
          session.api
            .post(destination, crypto.randomUUID(), { text: note, reference })
            .then(() => {
              session.follow(destination);
              toast(
                `Message transféré dans ${labelOf(channels.find((c) => c.id === destination))}`,
                { label: 'Voir', onClick: () => void go.channel(destination) },
              );
            })
            .catch(toastError);
        }}
      />
      <Dialog
        open={removal !== null}
        onClose={() => deleting.set(null)}
        busy={busy}
        title={removal?.moderate ? 'Supprimer en modération' : 'Supprimer le message'}
        description="Le texte disparaît pour tout le monde. Le fil et ses réponses restent visibles."
      >
        <div className="mt-8 flex justify-end gap-2">
          <Button variant="text" disabled={busy} onClick={() => deleting.set(null)}>
            Annuler
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>
            Supprimer
          </Button>
        </div>
      </Dialog>
    </>
  );
}

/** Earlier versions of one's own message, as only its author may read them. */
function EditsDialog({
  channel,
  message,
  onClose,
}: {
  channel: Channel;
  message: ApiMessage;
  onClose: () => void;
}) {
  const { session } = useSpace();
  const edits = useQuery({
    queryKey: session.key('edits', channel.id, message.id, String(message.version)),
    queryFn: () => session.api.edits(channel.id, message.id),
  });
  const when = (date: Date) => {
    const day = formatDay(date).toLocaleLowerCase('fr');
    return `${/^(aujourd|hier)/.test(day) ? day : `le ${day}`} à ${formatTime(date)}`;
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Historique des modifications"
      description="Visible par vous seul. Supprimer le message efface aussi ces versions."
      closeLabel="Fermer"
      size="lg"
    >
      <ol className="mt-6 grid max-h-[60vh] gap-3 overflow-y-auto">
        <li className="grid gap-1 rounded-md bg-primary-container/40 px-4 py-3">
          <span className="text-label-sm text-ink-muted">Version actuelle</span>
          <p className="break-words whitespace-pre-wrap">{message.text}</p>
        </li>
        {edits.isPending && <li className="h-16 animate-pulse rounded-md bg-surface-container" />}
        {edits.isError && <li className="text-ink-muted">L’historique n’a pas pu être chargé.</li>}
        {edits.data?.map((edit) => (
          <li key={edit.version} className="grid gap-1 rounded-md bg-surface-container px-4 py-3">
            <span className="text-label-sm text-ink-muted">
              Remplacée {when(new Date(edit.replaced_at))}
            </span>
            <p className="break-words whitespace-pre-wrap">{edit.text}</p>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
