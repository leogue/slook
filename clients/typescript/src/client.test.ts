import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient, pages, SlookError, unwrap } from './index.ts';

const path = { org: 'o', workspace: 'w', channel: 'c', message: 'm' };

function server(status: number, body?: unknown) {
  const requests: Request[] = [];
  const client = createClient({
    baseUrl: 'https://slook.test',
    fetch: async (request) => {
      requests.push(request);
      return new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  return { client, requests };
}

test('sends JSON bodies, encoded paths and preconditions', async () => {
  const { client, requests } = server(201, { id: 'x' });
  const sent = await unwrap(
    client.POST('/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages', {
      params: { path, header: { 'Idempotency-Key': 'key' } },
      body: { text: 'Bonjour' },
    }),
  );
  assert.equal(sent.id, 'x');
  assert.equal(requests[0]?.url, 'https://slook.test/v1/organizations/o/workspaces/w/channels/c/messages');
  assert.equal(requests[0]?.headers.get('Idempotency-Key'), 'key');
  assert.equal(requests[0]?.headers.get('Content-Type'), 'application/json');
  assert.deepEqual(await requests[0]?.json(), { text: 'Bonjour' });
});

test('uploads raw bytes with the type required by the route', async () => {
  const { client, requests } = server(200, { id: 'f' });
  await unwrap(
    client.PUT('/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file', {
      params: { path },
      body: new Blob([new Uint8Array([1, 2])]),
    }),
  );
  assert.equal(requests[0]?.headers.get('Content-Type'), 'application/octet-stream');
  assert.deepEqual([...new Uint8Array((await requests[0]?.arrayBuffer()) ?? [])], [1, 2]);
});

test('keeps JSON on a route that takes raw bytes with another method', async () => {
  const { client, requests } = server(200, { id: 'f', part_bytes: 8 });
  await unwrap(
    client.POST('/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file', {
      params: { path },
      body: { name: 'film.mov', bytes: 9 },
    }),
  );
  assert.equal(requests[0]?.headers.get('Content-Type'), 'application/json');
  assert.deepEqual(await requests[0]?.json(), { name: 'film.mov', bytes: 9 });
});

test('turns problems into errors and accepts empty successes', async () => {
  const refused = server(403, { title: 'Forbidden', status: 403, code: 'recent_authentication_required' });
  await assert.rejects(unwrap(refused.client.GET('/v1/me/sessions')), (error) => {
    assert.ok(error instanceof SlookError);
    assert.deepEqual([error.status, error.code], [403, 'recent_authentication_required']);
    return true;
  });
  await assert.rejects(unwrap(server(502, 'bad gateway').client.GET('/v1/me')), { code: 'unavailable' });
  assert.equal(await unwrap(server(204).client.POST('/v1/auth/logout')), undefined);
});

test('follows cursors until null', async () => {
  const data: Record<number, { items: number[]; next: number | null }> = {
    0: { items: [1, 2], next: 2 },
    2: { items: [3, 4], next: 4 },
    4: { items: [], next: null },
  };
  const seen = [];
  for await (const items of pages((cursor: number | undefined) => Promise.resolve(data[cursor ?? 0]!))) {
    seen.push(items);
  }
  assert.deepEqual(seen, [[1, 2], [3, 4]]);
});
