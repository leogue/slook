import type { components } from './schema.ts';

type Schemas = components['schemas'];
type SyncState = Schemas['SyncState'];
type LiveEvent = Exclude<Schemas['LiveEvent'], { type: 'ready' }>;
type LiveCommand = Schemas['LiveCommand'];

export type LiveState = 'connecting' | 'online' | 'offline' | 'ended';
export type LiveOptions = {
  /** `wss://…/v1/organizations/{org}/workspaces/{workspace}/live` */
  url: string;
  /** `GET /sync`. Reject with an error carrying the HTTP `status`. */
  sync: (after: number | undefined) => Promise<SyncState>;
  /** Cursor kept by this device, if any. */
  cursor?: number;
  /** First call after every (re)connection, always before the next events. */
  onSync: (state: SyncState) => void | Promise<void>;
  onEvent: (event: LiveEvent) => void;
  onState?: (state: LiveState) => void;
  /** Session or access lost: no further attempt. */
  onEnd?: (status: number) => void;
  /** Delays in milliseconds, doubled after each failure. */
  minDelay?: number;
  maxDelay?: number;
  open?: (url: string) => WebSocket;
};

const FINAL = new Set([401, 403, 404]);

/** One socket per workspace, with backoff and durable catch-up. */
export class LiveConnection {
  #options: LiveOptions;
  #socket: WebSocket | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #cursor: number | undefined;
  #failures = 0;
  // Every start, stop or reconnection makes late callbacks obsolete.
  #attempt = 0;
  #running = false;

  constructor(options: LiveOptions) {
    this.#options = options;
    this.#cursor = options.cursor;
  }

  /** Store it with the local data it describes. */
  get cursor(): number | undefined {
    return this.#cursor;
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    this.#failures = 0;
    this.#connect();
  }

  stop(): void {
    this.#running = false;
    this.#close();
    this.#options.onState?.('offline');
  }

  /** Best effort: dropped while offline. */
  send(command: LiveCommand): void {
    if (this.#socket?.readyState === 1) this.#socket.send(JSON.stringify(command));
  }

  #close(): void {
    this.#attempt += 1;
    clearTimeout(this.#timer);
    this.#socket?.close();
    this.#socket = undefined;
  }

  #connect(): void {
    this.#close();
    const attempt = this.#attempt;
    const current = () => this.#running && attempt === this.#attempt;
    this.#options.onState?.('connecting');
    const socket = (this.#options.open ?? ((url) => new WebSocket(url)))(this.#options.url);
    this.#socket = socket;
    // Events wait until the catch-up that precedes them has been applied.
    let waiting: LiveEvent[] | undefined = [];
    let ready = false;
    socket.addEventListener('message', ({ data }) => {
      if (!current()) return;
      const event = JSON.parse(String(data)) as Schemas['LiveEvent'];
      if (event.type !== 'ready') {
        if (waiting) waiting.push(event);
        else this.#options.onEvent(event);
        return;
      }
      ready = true;
      this.#catchUp().then(
        () => {
          if (!current()) return;
          this.#failures = 0;
          this.#options.onState?.('online');
          const missed = waiting ?? [];
          waiting = undefined;
          for (const item of missed) this.#options.onEvent(item);
        },
        (error: unknown) => {
          if (current()) this.#failed(error);
        },
      );
    });
    socket.addEventListener('close', () => {
      if (!current()) return;
      if (ready) return this.#retry();
      // A browser hides the status of a refused handshake: ask over HTTP.
      this.#options.sync(this.#cursor).then(
        () => current() && this.#retry(),
        (error: unknown) => current() && this.#failed(error),
      );
    });
  }

  async #catchUp(): Promise<void> {
    const attempt = this.#attempt;
    const state = await this.#options.sync(this.#cursor).catch((error: unknown) => {
      // Cursor of another database: restart from a complete state.
      if (status(error) === 410) return this.#options.sync(undefined);
      throw error;
    });
    if (attempt !== this.#attempt) return;
    await this.#options.onSync(state);
    // Only after the caller stored the changes: a failure repeats them.
    if (attempt === this.#attempt) this.#cursor = state.cursor;
  }

  #failed(error: unknown): void {
    const code = status(error);
    if (code === undefined || !FINAL.has(code)) return this.#retry();
    this.#running = false;
    this.#close();
    this.#options.onState?.('ended');
    this.#options.onEnd?.(code);
  }

  #retry(): void {
    this.#close();
    const { minDelay = 1000, maxDelay = 30_000 } = this.#options;
    const ceiling = Math.min(maxDelay, minDelay * 2 ** this.#failures);
    this.#failures += 1;
    this.#options.onState?.('offline');
    // Spread the devices after a server restart.
    this.#timer = setTimeout(() => this.#connect(), ceiling * (0.5 + Math.random() / 2));
  }
}

function status(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number'
    ? error.status
    : undefined;
}
