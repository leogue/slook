import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ChatAuthor, describeFile } from '#ui';
import type { ApiMessage, Change } from './api';
import {
  CHANNEL_MENTION,
  fileName,
  filesText,
  initialsOf,
  isWritten,
  mentionedIn,
  toChatMessage,
} from './convert';
import { safeNext } from './query';
import { type History, SpaceSession, safeFileName, withReaction } from './session';

const person = (id: string, name: string): ChatAuthor => ({
  id,
  name,
  kind: 'person',
  initials: initialsOf(name),
});
const message = (id: string, seq: number, over: Partial<ApiMessage> = {}): ApiMessage => ({
  id,
  seq,
  thread_id: `t-${id}`,
  author_id: 'alice',
  text: id,
  version: 1,
  created_at: '2026-12-16T09:00:00Z',
  mentions: [],
  mention_channel: false,
  reactions: {},
  reacted: [],
  reference: null,
  attachment: null,
  file: null,
  files: [],
  pinned: false,
  saved: false,
  thread: { reply_count: 0, last_reply_at: null, author_ids: [] },
  ...over,
});
const change = (kind: Change['kind'], of: ApiMessage, seq: number): Change => {
  const { id, seq: _seq, version, ...state } = of;
  return { ...state, kind, seq, message_id: id, version, current_version: version };
};

describe('conversions', () => {
  it('keeps two letters at most', () => {
    expect(initialsOf('Alice Martin')).toBe('AM');
    expect(initialsOf('  élodie  ')).toBe('É');
    expect(initialsOf('Jean de la Tour')).toBe('JT');
  });

  it('only mentions people whose whole name is still in the text', () => {
    const people = [person('a', 'Ali'), person('b', 'Alice'), person('c', 'Bob')];
    expect(mentionedIn('Bonjour @Alice, et @Bob.', people)).toEqual(['b', 'c']);
    expect(mentionedIn('alice@Alicette', people)).toEqual([]);
  });

  it('gives a file back its name, never a path', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])]);
    expect(await fileName('plan.pdf', png)).toBe('plan.pdf');
    expect(await fileName('Voici le plan', png)).toBe('fichier-slook.png');
    expect(await fileName('../../etc/hosts.txt', new Blob(['x']))).toBe('fichier-slook.bin');
  });

  it('only comes back to a page of the workspace after signing in', () => {
    expect(safeNext('/w/o-1/w-1/c/c-1?thread=t')).toBe('/w/o-1/w-1/c/c-1?thread=t');
    for (const next of ['//evil.example', 'https://evil.example', '/w/../..//evil.example', 3]) {
      expect(safeNext(next)).toBeUndefined();
    }
  });

  it('counts a reaction once', () => {
    const once = withReaction(message('m', 1), '👍', true);
    expect(once).toMatchObject({ reactions: { '👍': 1 }, reacted: ['👍'] });
    expect(withReaction(once, '👍', true)).toBe(once);
    expect(withReaction(once, '👍', false)).toMatchObject({ reactions: {}, reacted: [] });
  });
});

describe('SpaceSession', () => {
  afterEach(() => vi.useRealTimers());

  function open() {
    const cache = new QueryClient();
    const session = new SpaceSession({ org: 'o', workspace: 'w' }, cache);
    const api = session.api;
    const log: Change[] = [];
    api.channel = vi.fn(async () => ({ last_seq: 2 })) as never;
    api.history = vi.fn(async () => ({
      items: [message('two', 2), message('one', 1)],
      next: null,
    })) as never;
    api.changes = vi.fn(async (_channel: string, after: number) => ({
      items: log.filter((item) => item.seq > after),
      next: null,
    })) as never;
    const load = async () =>
      cache.setQueryData<History>(session.key('history', 'c'), {
        pages: [await session.loadHistory('c')],
        pageParams: [undefined],
      });
    const shown = () =>
      cache
        .getQueryData<History>(session.key('history', 'c'))
        ?.pages.flatMap((page) => page.items) ?? [];
    return { session, api, log, load, shown };
  }

  it('replays creations, edits and deletions after the loaded position', async () => {
    const { session, api, log, load, shown } = open();
    await load();
    log.push(
      change('created', message('three', 3), 3),
      change('edited', message('one', 1, { text: 'corrigé', version: 2 }), 4),
      change('deleted', message('two', 2, { text: null, version: 2 }), 5),
    );
    await session.sync('c');
    expect(shown().map(({ id, text, version }) => [id, text, version])).toEqual([
      ['three', 'three', 1],
      ['two', null, 2],
      ['one', 'corrigé', 2],
    ]);
    await session.sync('c');
    expect(api.changes).toHaveBeenLastCalledWith('c', 5);
    expect(shown()).toHaveLength(3);
  });

  it('keeps replies out of the conversation and refreshes the thread summary', async () => {
    const { session, api, log, load, shown } = open();
    await load();
    const summary = { reply_count: 1, last_reply_at: '2026-12-16T10:00:00Z', author_ids: ['bob'] };
    api.threadRoot = vi.fn(async () => message('one', 1, { thread: summary })) as never;
    log.push(change('created', message('reply', 3, { thread_id: 't-one', thread: null }), 3));
    await session.sync('c');
    expect(shown().map(({ id }) => id)).toEqual(['two', 'one']);
    expect(shown()[1]?.thread).toEqual(summary);
  });

  it('retries with the same key and never shows its own message twice', async () => {
    const { session, api, log, load, shown } = open();
    await load();
    const post = vi.fn().mockRejectedValueOnce(new TypeError('offline'));
    api.post = post as never;
    session.send({ channel: 'c', text: 'Bonjour', mentions: [] });
    await vi.waitFor(() => expect(session.outbox.get()[0]?.status).toBe('failed'));

    post.mockImplementation(async () => {
      log.push(change('created', message('mine', 3), 3));
      return { id: 'mine' };
    });
    session.retry(session.outbox.get()[0]?.key ?? '');
    await vi.waitFor(() => expect(session.outbox.get()).toEqual([]));
    expect(shown().filter(({ id }) => id === 'mine')).toHaveLength(1);
    expect(post.mock.calls[0]?.[1]).toBe(post.mock.calls[1]?.[1]);
  });

  it('only sends the file again when the message went through', async () => {
    const { session, api, log, load } = open();
    await load();
    api.post = vi.fn(async () => {
      log.push(change('created', message('mine', 3), 3));
      return { id: 'mine' };
    }) as never;
    api.sendFile = vi.fn().mockRejectedValue(new TypeError('offline')) as never;
    session.send({ channel: 'c', text: 'a.txt', mentions: [], files: [new File(['x'], 'a.txt')] });
    await vi.waitFor(() => expect(session.uploads.get()[0]?.failed).toBe(true));
    expect(session.outbox.get()).toEqual([]);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.sendFile).toHaveBeenCalledTimes(1);
  });

  it('sends every file in order, shows progress and keeps the failed one to try again', async () => {
    const { session, api, log, load } = open();
    await load();
    api.post = vi.fn(async () => {
      log.push(change('created', message('mine', 3), 3));
      return { id: 'mine' };
    }) as never;
    let offline = true;
    const progress: number[] = [];
    const sendFile = vi.fn(
      async (_c: string, _m: string, file: File, _n: string, report: (sent: number) => void) => {
        report(file.size);
        progress.push(
          session.uploads.get().find((upload) => upload.name === file.name)?.sent ?? -1,
        );
        if (file.name === 'b.txt' && offline) throw new TypeError('offline');
        return { id: file.name };
      },
    );
    api.sendFile = sendFile as never;
    const files = ['a.txt', 'b.txt', 'c.txt'].map((name) => new File(['xy'], name));
    session.send({ channel: 'c', text: '3 fichiers', mentions: [], files });
    await vi.waitFor(() => expect(sendFile).toHaveBeenCalledTimes(3));
    await vi.waitFor(() => expect(session.uploads.get()).toHaveLength(1));
    expect(sendFile.mock.calls.map((call) => call[2].name)).toEqual(['a.txt', 'b.txt', 'c.txt']);
    expect(progress).toEqual([2, 2, 2]);
    const [failed] = session.uploads.get();
    expect(failed).toMatchObject({ name: 'b.txt', failed: true, message: 'mine' });
    offline = false;
    session.retryUpload(failed?.key ?? '');
    await vi.waitFor(() => expect(session.uploads.get()).toEqual([]));
    expect(sendFile).toHaveBeenCalledTimes(4);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('stops a file when its sending is cancelled', async () => {
    const { session, api, log, load } = open();
    await load();
    api.post = vi.fn(async () => {
      log.push(change('created', message('mine', 3), 3));
      return { id: 'mine' };
    }) as never;
    let stopped = false;
    api.sendFile = vi.fn(
      (_c: string, _m: string, _f: File, _n: string, _p: unknown, signal: AbortSignal) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => {
            stopped = true;
            reject(signal.reason);
          }),
        ),
    ) as never;
    session.send({
      channel: 'c',
      text: 'gros.mov',
      mentions: [],
      files: [new File(['x'], 'gros.mov')],
    });
    await vi.waitFor(() => expect(session.uploads.get()).toHaveLength(1));
    session.cancelUpload(session.uploads.get()[0]?.key ?? '');
    expect(session.uploads.get()).toEqual([]);
    await vi.waitFor(() => expect(stopped).toBe(true));
  });
});

describe('files', () => {
  it('announces files sent alone by name or by number', () => {
    expect(filesText(['Plan.pdf'])).toBe('Plan.pdf');
    expect(filesText(['a.png', 'b.png', 'c.pdf'])).toBe('3 fichiers');
  });

  it('shows what the bytes are, not what the name claims', () => {
    expect(describeFile('Plan.pdf', 'application/pdf')).toEqual({ kind: 'pdf', label: 'PDF' });
    expect(describeFile('photo.jpg', 'image/jpeg')).toEqual({ kind: 'image', label: 'Image JPEG' });
    expect(describeFile('Budget.xlsx', 'application/zip')).toEqual({
      kind: 'sheet',
      label: 'Feuille Excel',
    });
    expect(describeFile('notes.csv', 'text/plain').kind).toBe('sheet');
    // A renamed executable never looks like a PDF or an image.
    expect(describeFile('facture.pdf', 'application/octet-stream').kind).toBe('other');
    expect(describeFile('photo.png', 'application/zip')).toEqual({
      kind: 'archive',
      label: 'Archive ZIP',
    });
    expect(describeFile('rapport.docx').label).toBe('Document Word');
  });

  it('sends a name the server accepts', () => {
    expect(safeFileName('  Plan T4.pdf ')).toBe('Plan T4.pdf');
    expect(safeFileName('../secret/plan.pdf')).toBe('.._secret_plan.pdf');
    expect(safeFileName('facture\u202efdp.exe')).toBe('facture_fdp.exe');
    expect(safeFileName('a\nb.txt')).toBe('a_b.txt');
    expect(safeFileName('..')).toBeUndefined();
    expect([...(safeFileName('é'.repeat(300)) ?? '')]).toHaveLength(200);
  });
});

describe('channel and group mentions', () => {
  it('finds a whole name only', () => {
    expect(isWritten('Merci @produit !', 'produit')).toBe(true);
    expect(isWritten('Voir @produit-web', 'produit')).toBe(false);
    expect(isWritten('@produits', 'produit')).toBe(false);
    expect(isWritten('@produits et @produit', 'produit')).toBe(true);
  });

  it('shows what notified people', () => {
    const base = {
      id: 'm',
      author_id: 'a',
      text: 'Point à 10 h @canal, avec @design',
      created_at: new Date().toISOString(),
      version: 1,
      reactions: {},
      mentions: ['p'],
      mention_channel: true,
      files: [],
    } as unknown as ApiMessage;
    const view = toChatMessage(base, (id) => person(id, 'Paul'), ['design', 'tech']);
    expect(view.mentions).toEqual(['Paul', CHANNEL_MENTION, 'design']);
    // A group name in a message that notified no one stays plain text.
    const quiet = toChatMessage(
      { ...base, mentions: [], mention_channel: false },
      (id) => person(id, 'Paul'),
      ['design'],
    );
    expect(quiet.mentions).toEqual([]);
  });
});
