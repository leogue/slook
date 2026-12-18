import createFetchClient, { type ClientOptions, type Middleware } from 'openapi-fetch';
import type { components, paths } from './schema.ts';

export type { paths } from './schema.ts';
export type Schemas = components['schemas'];
export type Problem = Schemas['Problem'];
export { LiveConnection, type LiveOptions, type LiveState } from './live.ts';

const space = '/v1/organizations/{org}/workspaces/{workspace}' as const;
const message = `${space}/channels/{channel}/messages/{message}` as const;
// Routes receiving raw bytes, by method: the same route may take JSON with another one.
// `satisfies` fails to compile if one is renamed.
const raw = {
  [`${space}/profile/avatar` as const]: { PUT: 'application/octet-stream' },
  [`${space}/imports/slack` as const]: { POST: 'application/zip' },
  [`${message}/file` as const]: { PUT: 'application/octet-stream' },
  [`${message}/file/{file}/parts/{part}` as const]: { PUT: 'application/octet-stream' },
  [`${message}/attachment` as const]: { PUT: 'text/plain' },
} satisfies { [path in keyof paths]?: { PUT?: string; POST?: string } };

const contentType: Middleware = {
  onRequest({ request, schemaPath }) {
    const routes = raw as Record<string, Record<string, string | undefined> | undefined>;
    const type = routes[schemaPath]?.[request.method];
    if (type && request.headers.get('Content-Type') === 'application/json') {
      request.headers.set('Content-Type', type);
    }
    return request;
  },
};

export type SlookClient = ReturnType<typeof createClient>;

/** Same-origin client: the browser adds the session cookie and `Origin`. */
export function createClient(options: ClientOptions = {}) {
  const client = createFetchClient<paths>({
    bodySerializer: (body: unknown) => (body instanceof Blob ? body : JSON.stringify(body)),
    ...options,
  });
  client.use(contentType);
  return client;
}

/** Thrown by `unwrap`. Branch on `code`, never on the message. */
export class SlookError extends Error {
  readonly status: number;
  readonly code: Problem['code'];

  constructor(status: number, problem?: Partial<Problem>) {
    super(problem?.title ?? `HTTP ${status}`);
    this.name = 'SlookError';
    this.status = status;
    // A proxy can answer without the API format.
    this.code = problem?.code ?? (status >= 502 ? 'unavailable' : 'internal_error');
  }
}

type Result<T> = { data?: T; error?: unknown; response: Response };

/** Return the typed body or throw a `SlookError`, as query libraries expect. */
export async function unwrap<T>(pending: Promise<Result<T>>): Promise<T> {
  const { data, error, response } = await pending;
  if (!response.ok) {
    const problem = typeof error === 'object' && error !== null ? (error as Partial<Problem>) : undefined;
    throw new SlookError(response.status, problem);
  }
  return data as T;
}

type Page<T, C> = { items: T[]; next: C | null };

/** Follow `next` until the end. `load` receives the cursor to send back. */
export async function* pages<T, C>(load: (cursor: C | undefined) => Promise<Page<T, C>>): AsyncGenerator<T[]> {
  let cursor: C | undefined;
  do {
    const page: Page<T, C> = await load(cursor);
    if (page.items.length) yield page.items;
    cursor = page.next ?? undefined;
  } while (cursor !== undefined);
}
