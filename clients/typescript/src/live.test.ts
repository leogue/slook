import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LiveConnection, type LiveOptions } from './live.ts';

class FakeSocket extends EventTarget {
  readyState = 1;
  sent: string[] = [];
  send(text: string) {
    this.sent.push(text);
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
  receive(frame: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) }));
  }
}
const ready = { type: 'ready', cursor: 100, principal_id: 'me' };
const channel = (last_seq: number) => ({ type: 'channel', channel_id: 'c', last_seq, settings_version: 1 });
const state = (cursor: number) => ({
  cursor,
  directory_revision: 1,
  do_not_disturb: false,
  channels: [],
  changes: [],
});
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const refuse = (status: number) => Promise.reject(Object.assign(new Error(), { status }));

function setup(options: Partial<LiveOptions> = {}) {
  const sockets: FakeSocket[] = [];
  const log: unknown[] = [];
  const live = new LiveConnection({
    url: 'wss://slook.test/live',
    sync: async (after) => {
      log.push(['sync', after]);
      return state(50);
    },
    onSync: (s) => void log.push(['state', s.cursor]),
    onEvent: (e) => log.push(e.type === 'channel' ? e.last_seq : e.type),
    onEnd: (status) => log.push(['end', status]),
    minDelay: 1,
    maxDelay: 4,
    open: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    },
    ...options,
  });
  return { live, sockets, log };
}

test('catches up before delivering events, then resumes from its cursor', async () => {
  const { live, sockets, log } = setup({ cursor: 7 });
  live.start();
  live.start();
  assert.equal(sockets.length, 1);
  sockets[0]?.receive(ready);
  sockets[0]?.receive(channel(1));
  assert.deepEqual(log, [['sync', 7]]);
  await settle();
  sockets[0]?.receive(channel(2));
  assert.deepEqual(log, [['sync', 7], ['state', 50], 1, 2]);
  assert.equal(live.cursor, 50);
  sockets[0]?.close();
  await settle(20);
  assert.equal(sockets.length, 2);
  // A late frame of the previous socket is ignored.
  sockets[0]?.receive(channel(3));
  sockets[1]?.receive(ready);
  await settle();
  assert.deepEqual(log.slice(4), [['sync', 50], ['state', 50]]);
  live.send({ type: 'activity', state: 'away' });
  assert.equal(sockets[1]?.sent.length, 1);
  live.stop();
  await settle(20);
  assert.equal(sockets.length, 2);
});

test('an unknown cursor restarts from a complete state', async () => {
  const asked: unknown[] = [];
  const { live, sockets } = setup({
    cursor: 9,
    sync: (after) => {
      asked.push(after);
      return after === undefined ? Promise.resolve(state(3)) : refuse(410);
    },
  });
  live.start();
  sockets[0]?.receive(ready);
  await settle();
  assert.deepEqual(asked, [9, undefined]);
  assert.equal(live.cursor, 3);
  live.stop();
});

test('keeps its cursor when the caller could not store the changes', async () => {
  const { live, sockets } = setup({ cursor: 7, onSync: () => Promise.reject(new Error('disk')) });
  live.start();
  sockets[0]?.receive(ready);
  await settle(20);
  assert.equal(live.cursor, 7);
  assert.equal(sockets.length, 2);
  live.stop();
});

test('stops when the session ends, retries when the server is unreachable', async () => {
  const lost = setup({ sync: () => refuse(401) });
  lost.live.start();
  lost.sockets[0]?.close();
  await settle(20);
  assert.deepEqual(lost.log, [['end', 401]]);
  assert.equal(lost.sockets.length, 1);
  const down = setup({ sync: () => Promise.reject(new TypeError('network')) });
  down.live.start();
  down.sockets[0]?.close();
  await settle(20);
  assert.equal(down.sockets.length, 2);
  down.live.stop();
});
