import { LiveConnection, type LiveState, type Schemas } from '@slook/client';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { type ApiMessage, type Change, type Space, type SpaceApi, spaceApi } from './api';
import { createStore } from './store';
import { toastError } from './toast';

type Page = { items: ApiMessage[]; next: number | null };
/** Pages from the newest to the oldest, messages inside a page too. */
export type History = InfiniteData<Page, number | undefined>;
type Reference = { kind: 'forward' | 'quote'; message_id: string; version: number };
type LiveEvent = Exclude<Schemas['LiveEvent'], { type: 'ready' }>;

/** A message on its way. `key` stays the same on retry: the server posts it once. */
export type Outgoing = {
  key: string;
  channel: string;
  thread?: string;
  text: string;
  mentions: string[];
  /** Notifies the channel's participants; its owner only. */
  mentionChannel?: boolean;
  /** Notifies the participants of a group; alone, never with other mentions. */
  mentionGroup?: string;
  reference?: Reference;
  /** Sent one after the other once the message exists; 10 at most. */
  files?: File[];
  at: Date;
  status: 'sending' | 'failed' | 'sent';
  /** Known once the server accepted the message. */
  id?: string;
};

/** A file on its way to a message already sent. */
export type Upload = {
  key: string;
  channel: string;
  message: string;
  name: string;
  bytes: number;
  sent: number;
  failed: boolean;
};

const TYPING_MS = 6000;
const AWAY_AFTER_MS = 5 * 60_000;
/** Beyond this, reloading the conversation costs less than replaying it. */
const MAX_CHANGE_PAGES = 10;

/**
 * One open workspace: its requests, its live connection and the local copy of the
 * conversations already read. Conversations follow the server's change log, so a message
 * never depends on having received a particular live event.
 */
export class SpaceSession {
  readonly api: SpaceApi;
  readonly presence = createStore<Record<string, 'active' | 'away'>>({});
  /** Expiry per person, per conversation or thread. */
  readonly typing = createStore<Record<string, Record<string, number>>>({});
  readonly outbox = createStore<Outgoing[]>([]);
  /** Files being sent, in the order chosen, until they show in their message. */
  readonly uploads = createStore<Upload[]>([]);
  readonly #transfers = new Map<string, { file: File; stop: AbortController }>();
  readonly connection = createStore<LiveState>('connecting');
  /** HTTP status once the session or the access is lost. */
  readonly ended = createStore<number | null>(null);
  readonly #live: LiveConnection;
  readonly #positions = new Map<string, number>();
  readonly #syncing = new Map<string, Promise<void>>();
  readonly #posting = new Map<string, Promise<unknown>>();
  readonly #lastTyping = new Map<string, number>();
  #directory: number | undefined;
  #away: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly space: Space,
    readonly cache: QueryClient,
  ) {
    this.api = spaceApi(space);
    const scheme = location.protocol === 'http:' ? 'ws' : 'wss';
    this.#live = new LiveConnection({
      url: `${scheme}://${location.host}/v1/organizations/${space.org}/workspaces/${space.workspace}/live`,
      sync: (after) => this.api.sync(after),
      onSync: (state) => this.#caughtUp(state),
      onEvent: (event) => this.#received(event),
      onState: (state) => this.connection.set(state),
      onEnd: (status) => this.ended.set(status),
    });
  }

  key = (...parts: (string | undefined)[]) => [
    'space',
    this.space.org,
    this.space.workspace,
    ...parts,
  ];
  refresh = (...parts: string[]) =>
    void this.cache.invalidateQueries({ queryKey: this.key(...parts) });

  start() {
    this.#live.start();
    document.addEventListener('visibilitychange', this.#visibility);
  }
  stop() {
    document.removeEventListener('visibilitychange', this.#visibility);
    clearTimeout(this.#away);
    this.#live.stop();
  }
  #visibility = () => {
    clearTimeout(this.#away);
    if (document.visibilityState === 'visible') {
      this.#live.send({ type: 'activity', state: 'active' });
    } else {
      this.#away = setTimeout(
        () => this.#live.send({ type: 'activity', state: 'away' }),
        AWAY_AFTER_MS,
      );
    }
  };

  // Live signals

  #caughtUp(state: Schemas['SyncState']) {
    const heads = new Map(state.channels.map((head) => [head.id, head.last_seq]));
    for (const channel of this.#positions.keys()) {
      const last = heads.get(channel);
      if (last === undefined) this.#forget(channel);
      else this.follow(channel, last);
    }
    this.refresh('channels');
    for (const change of state.changes) this.#personal(change.kind, change.channel_id);
    if (this.#directory !== undefined && this.#directory !== state.directory_revision) {
      this.#directoryChanged();
    }
    this.#directory = state.directory_revision;
    this.api.presence().then(
      (people) =>
        this.presence.set(Object.fromEntries(people.map((p) => [p.principal_id, p.state]))),
      () => {},
    );
  }

  #received(event: LiveEvent) {
    switch (event.type) {
      case 'channel':
        this.refresh('channels');
        this.follow(event.channel_id, event.last_seq);
        break;
      case 'channel_removed':
        this.#forget(event.channel_id);
        this.refresh('channels');
        break;
      case 'personal':
        this.#personal(event.kind, event.channel_id);
        if (event.kind === 'inbox' && event.silent === false) notifyHidden();
        break;
      case 'directory':
        this.#directory = event.revision;
        this.#directoryChanged();
        break;
      case 'presence':
        this.presence.set((current) => {
          const { [event.principal_id]: _previous, ...rest } = current;
          return event.state === 'offline' ? rest : { ...rest, [event.principal_id]: event.state };
        });
        break;
      case 'typing':
        this.#typed(
          place(event.channel_id, event.thread_id ?? undefined),
          event.principal_id,
          event.active,
        );
        break;
    }
  }

  #personal(kind: Schemas['PersonalChange']['kind'], channel: string | null) {
    if (kind === 'channel') {
      this.refresh('channels');
      if (channel) this.refresh('participants', channel);
    } else if (kind === 'draft') {
      if (channel) this.refresh('draft', channel);
    } else this.refresh(kind);
  }

  #directoryChanged() {
    for (const name of ['members', 'participants', 'invitations', 'suspended']) this.refresh(name);
  }

  #forget(channel: string) {
    this.#positions.delete(channel);
    for (const name of ['history', 'thread', 'pins', 'participants', 'draft']) {
      this.cache.removeQueries({ queryKey: this.key(name, channel) });
    }
  }

  #typed(where: string, person: string, active: boolean) {
    const expiry = Date.now() + TYPING_MS;
    this.typing.set((current) => {
      const { [person]: _previous, ...others } = current[where] ?? {};
      return { ...current, [where]: active ? { ...others, [person]: expiry } : others };
    });
    if (active) {
      setTimeout(() => {
        if (this.typing.get()[where]?.[person] === expiry) this.#typed(where, person, false);
      }, TYPING_MS);
    }
  }

  /** Tells the others, at most every three seconds; `false` right after sending. */
  announceTyping(channel: string, thread: string | undefined, active: boolean) {
    const where = place(channel, thread);
    const last = this.#lastTyping.get(where) ?? 0;
    if (active ? Date.now() - last < 3000 : last === 0) return;
    this.#lastTyping.set(where, active ? Date.now() : 0);
    this.#live.send({ type: 'typing', channel_id: channel, thread_id: thread ?? null, active });
  }

  // Conversations

  async loadHistory(channel: string, before?: number): Promise<Page> {
    if (before !== undefined) return this.api.history(channel, before);
    // The position comes first: whatever happens next is in the change log after it.
    const { last_seq } = await this.api.channel(channel);
    this.#positions.set(channel, last_seq);
    // Threads kept from an earlier visit did not follow the changes in between.
    this.refresh('thread', channel);
    return this.api.history(channel, last_seq + 1);
  }

  async loadThread(channel: string, thread: string): Promise<ApiMessage[]> {
    for (;;) {
      const position = this.#positions.get(channel);
      const found: ApiMessage[] = [];
      let after: number | null = 0;
      while (after !== null) {
        const page: Page = await this.api.threadPage(channel, thread, after);
        found.push(...page.items);
        after = page.next;
      }
      // A change applied meanwhile could not reach this copy: read again.
      if (position === this.#positions.get(channel)) return found;
    }
  }

  /** Catch up if the local copy is behind `last`. */
  follow(channel: string, last = Number.POSITIVE_INFINITY) {
    if ((this.#positions.get(channel) ?? Number.POSITIVE_INFINITY) >= last) return;
    // A failure is repaired by the next event or the next reconnection.
    this.sync(channel).catch(() => {});
  }

  /** Replays the change log on the local copy, one run at a time. */
  sync(channel: string): Promise<void> {
    const previous = this.#syncing.get(channel) ?? Promise.resolve();
    const run = previous.catch(() => {}).then(() => this.#replay(channel));
    this.#syncing.set(channel, run);
    return run;
  }

  async #replay(channel: string) {
    const loaded = () =>
      this.cache.getQueryData<History>(this.key('history', channel)) !== undefined;
    // Know the identifier of our own messages first, to replace them without a duplicate.
    await this.#posting.get(channel)?.catch(() => {});
    if (!loaded()) return;
    for (let count = 0; count < MAX_CHANGE_PAGES; count++) {
      const page = await this.api.changes(channel, this.#positions.get(channel) ?? 0);
      const last = page.items.at(-1);
      if (!last || !loaded()) return;
      const seen = new Set(page.items.map((change) => change.message_id));
      this.outbox.set((list) => list.filter((entry) => !entry.id || !seen.has(entry.id)));
      this.#positions.set(channel, last.seq);
      const threads = this.#apply(channel, page.items);
      await Promise.all([...threads].map((thread) => this.#refreshSummary(channel, thread)));
      if (page.next === null) return;
    }
    await this.cache.resetQueries({ queryKey: this.key('history', channel) });
    this.refresh('thread', channel);
  }

  /** Returns the threads whose reply count may have changed. */
  #apply(channel: string, changes: Change[]): Set<string> {
    const threads = new Set<string>();
    for (const change of changes) {
      const reply = change.thread === null;
      if (change.kind === 'created') {
        this.#typed(place(channel), change.author_id, false);
        this.#typed(place(channel, change.thread_id), change.author_id, false);
      }
      if (reply && (change.kind === 'created' || change.kind === 'deleted')) {
        threads.add(change.thread_id);
      }
      if (change.kind === 'pin' || change.kind === 'deleted' || change.kind === 'edited') {
        this.refresh('pins', channel);
      }
      const update = (list: ApiMessage[], newestFirst: boolean) => {
        if (list.some((message) => message.id === change.message_id)) {
          return list.map((message) =>
            message.id === change.message_id ? { ...message, ...current(change) } : message,
          );
        }
        if (change.kind !== 'created') return list;
        const created = { id: change.message_id, seq: change.seq, ...current(change) };
        return newestFirst ? [created, ...list] : [...list, created];
      };
      this.cache.setQueryData<History>(this.key('history', channel), (history) =>
        history
          ? {
              ...history,
              pages: history.pages.map((page, index) => ({
                ...page,
                // Only the newest page can receive a message, and only a thread's first one.
                items:
                  (index === 0 && !reply) || page.items.some((m) => m.id === change.message_id)
                    ? update(page.items, true)
                    : page.items,
              })),
            }
          : history,
      );
      this.cache.setQueryData<ApiMessage[]>(
        this.key('thread', channel, change.thread_id),
        (list) => list && update(list, false),
      );
    }
    return threads;
  }

  async #refreshSummary(channel: string, thread: string) {
    const known = this.cache
      .getQueryData<History>(this.key('history', channel))
      ?.pages.flatMap((page) => page.items)
      .find((message) => message.thread_id === thread && message.thread !== null);
    if (!known) return;
    const summary = (await this.api.threadRoot(channel, thread))?.thread;
    if (summary) this.patch(channel, known.id, (message) => ({ ...message, thread: summary }));
  }

  patch(channel: string, id: string, change: (message: ApiMessage) => ApiMessage) {
    const apply = (list: ApiMessage[]) =>
      list.map((message) => (message.id === id ? change(message) : message));
    this.cache.setQueryData<History>(this.key('history', channel), (history) =>
      history
        ? {
            ...history,
            pages: history.pages.map((page) => ({ ...page, items: apply(page.items) })),
          }
        : history,
    );
    this.cache.setQueriesData<ApiMessage[]>(
      { queryKey: this.key('thread', channel) },
      (list) => list && apply(list),
    );
  }

  // Commands

  send(
    message: Pick<
      Outgoing,
      'channel' | 'thread' | 'text' | 'mentions' | 'mentionChannel' | 'mentionGroup' | 'files'
    >,
  ) {
    const entry: Outgoing = {
      ...message,
      key: crypto.randomUUID(),
      at: new Date(),
      status: 'sending',
    };
    this.outbox.set((list) => [...list, entry]);
    this.announceTyping(entry.channel, entry.thread, false);
    void this.#deliver(entry);
  }
  retry(key: string) {
    const entry = this.outbox.get().find((candidate) => candidate.key === key);
    if (entry?.status !== 'failed') return;
    this.#update(key, { status: 'sending' });
    void this.#deliver(entry);
  }
  discard(key: string) {
    this.outbox.set((list) => list.filter((entry) => entry.key !== key));
  }
  #update(key: string, change: Partial<Outgoing>) {
    this.outbox.set((list) =>
      list.map((entry) => (entry.key === key ? { ...entry, ...change } : entry)),
    );
  }

  async #deliver(entry: Outgoing) {
    // One at a time per conversation, so messages keep the order they were written in.
    const previous = this.#posting.get(entry.channel);
    const post = (async () => {
      await previous?.catch(() => {});
      const { id } = await this.api.post(entry.channel, entry.key, {
        text: entry.text,
        thread_id: entry.thread,
        ...(entry.mentionGroup
          ? { mention_group_id: entry.mentionGroup }
          : { mentions: entry.mentions, mention_channel: entry.mentionChannel || undefined }),
      });
      this.#update(entry.key, { status: 'sent', id });
      return id;
    })();
    this.#posting.set(entry.channel, post);
    try {
      const id = await post;
      if (entry.files?.length) await this.#attach(entry.channel, id, entry.files);
    } catch (error) {
      this.#update(entry.key, { status: 'failed' });
      toastError(error);
      return;
    } finally {
      if (this.#posting.get(entry.channel) === post) this.#posting.delete(entry.channel);
    }
    await this.sync(entry.channel).catch(() => {});
  }

  /**
   * One after the other, in the order chosen, each shown with its progress under the
   * message. The message stays even when a file does not go through: that file waits there
   * to be tried again or cancelled.
   */
  async #attach(channel: string, id: string, files: File[]) {
    const entries = files.map((file) => {
      const key = crypto.randomUUID();
      this.#transfers.set(key, { file, stop: new AbortController() });
      return {
        key,
        channel,
        message: id,
        name: file.name,
        bytes: file.size,
        sent: 0,
        failed: false,
      };
    });
    this.uploads.set((list) => [...list, ...entries]);
    window.addEventListener('beforeunload', this.#holdPage);
    for (const { key } of entries) await this.#transfer(key);
  }
  async #transfer(key: string) {
    const entry = this.uploads.get().find((upload) => upload.key === key);
    const transfer = this.#transfers.get(key);
    if (!entry || !transfer) return;
    let shown = 0;
    try {
      await this.api.sendFile(
        entry.channel,
        entry.message,
        transfer.file,
        safeFileName(transfer.file.name),
        (sent) => {
          // Enough to move the bar without redrawing the conversation for every packet.
          if (sent - shown < entry.bytes / 200 && sent < entry.bytes) return;
          shown = sent;
          this.#setUpload(key, { sent });
        },
        transfer.stop.signal,
      );
      // The card gives way to the file in its message.
      await this.sync(entry.channel).catch(() => {});
      this.#forgetUpload(key);
    } catch {
      if (!transfer.stop.signal.aborted) this.#setUpload(key, { failed: true });
    }
  }
  retryUpload(key: string) {
    const transfer = this.#transfers.get(key);
    if (!transfer) return;
    transfer.stop = new AbortController();
    this.#setUpload(key, { failed: false, sent: 0 });
    void this.#transfer(key);
  }
  cancelUpload(key: string) {
    this.#transfers.get(key)?.stop.abort();
    this.#forgetUpload(key);
  }
  #setUpload(key: string, change: Partial<Upload>) {
    this.uploads.set((list) =>
      list.map((upload) => (upload.key === key ? { ...upload, ...change } : upload)),
    );
  }
  #forgetUpload(key: string) {
    this.#transfers.delete(key);
    this.uploads.set((list) => list.filter((upload) => upload.key !== key));
    if (!this.#transfers.size) window.removeEventListener('beforeunload', this.#holdPage);
  }
  /** Leaving the page would stop the files still being sent: the browser asks first. */
  readonly #holdPage = (event: BeforeUnloadEvent) => event.preventDefault();

  /** Shown at once; the server's version replaces it, whether it accepts or refuses. */
  async react(channel: string, message: ApiMessage, emoji: string) {
    const on = !message.reacted.includes(emoji);
    this.patch(channel, message.id, (current) => withReaction(current, emoji, on));
    try {
      await this.api.react(channel, message.id, emoji, on);
      this.refresh('reactors', channel, message.id);
    } catch (error) {
      this.patch(channel, message.id, (current) => withReaction(current, emoji, !on));
      toastError(error);
    }
  }
  async save(channel: string, message: ApiMessage) {
    const saved = !message.saved;
    await this.api.save(channel, message.id, saved);
    this.patch(channel, message.id, (current) => ({ ...current, saved }));
    this.refresh('saved');
  }
}

/** State carried by a change: everything but the message's own identity and position. */
function current(change: Change) {
  const { seq: _seq, kind: _kind, message_id: _id, version: _version, ...state } = change;
  const { current_version: version, ...fields } = state;
  return { ...fields, version };
}

export function withReaction(message: ApiMessage, emoji: string, on: boolean): ApiMessage {
  if (message.reacted.includes(emoji) === on) return message;
  const { [emoji]: count = 0, ...others } = message.reactions;
  const total = count + (on ? 1 : -1);
  return {
    ...message,
    reactions: total > 0 ? { ...message.reactions, [emoji]: total } : others,
    reacted: on ? [...message.reacted, emoji] : message.reacted.filter((e) => e !== emoji),
  };
}

export const place = (channel: string, thread?: string) => `${channel}/${thread ?? ''}`;

/** No author nor text: the notification can show on a locked screen. */
function notifyHidden() {
  if (document.visibilityState === 'visible') return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const notification = new Notification('Slook', {
    body: 'Vous avez une nouvelle notification.',
    tag: 'slook-inbox',
  });
  notification.onclick = () => {
    window.focus();
    notification.close();
  };
}

/**
 * The name as the server accepts it: no path, control or direction characters, at most
 * 200 characters. Display only: the server reads the type from the bytes.
 */
export function safeFileName(name: string): string | undefined {
  const clean = name.replace(/[\p{Cc}/\\\u202a-\u202e\u2066-\u2069]/gu, '_').trim();
  const short = [...clean].slice(0, 200).join('').trim();
  return short && short !== '.' && short !== '..' ? short : undefined;
}
