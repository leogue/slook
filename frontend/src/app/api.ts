import { createClient, type Schemas, SlookError, unwrap } from '@slook/client';

export type { Schemas } from '@slook/client';
export type Space = { org: string; workspace: string };
export type Channel = Schemas['Channel'];
export type Group = Schemas['Group'];
export type Member = Schemas['Member'];
export type ApiMessage = Schemas['Message'];
export type Change = Schemas['Change'];

export const api = createClient();

const W = '/v1/organizations/{org}/workspaces/{workspace}';
const C = `${W}/channels/{channel}` as const;
const M = `${C}/messages/{message}` as const;
const version = (value: number | string) => ({ 'If-Match': `"${value}"` });
const items = async <T>(page: Promise<{ items: T[] }>) => (await page).items;
/** Up to this size a file goes in one request; above, in parts. */
export const SINGLE_UPLOAD = 8 * 1024 * 1024;
/** Largest file the server accepts. */
export const MAX_UPLOAD = 1024 ** 3;

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => encodeURIComponent(values[key] ?? ''));

/**
 * Raw bytes with their progress: `fetch` cannot report what it has sent. Same origin, so
 * the browser adds the session cookie and `Origin` as for any other request.
 */
function transfer(
  method: 'PUT' | 'POST',
  url: string,
  body: Blob | null,
  progress: (sent: number) => void,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const request = new XMLHttpRequest();
    request.open(method, url);
    if (body) request.setRequestHeader('Content-Type', 'application/octet-stream');
    const stop = () => {
      request.abort();
      reject(signal.reason);
    };
    signal.addEventListener('abort', stop, { once: true });
    request.upload.onprogress = (event) => progress(event.loaded);
    request.onloadend = () => signal.removeEventListener('abort', stop);
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) return resolve(request.responseText);
      let problem: Partial<Schemas['Problem']> | undefined;
      try {
        problem = JSON.parse(request.responseText);
      } catch {}
      reject(new SlookError(request.status, problem));
    };
    request.onerror = () => reject(new TypeError('Network error'));
    request.send(body);
  });
}

/** A step tried again after a network failure or a busy server, never after a refusal. */
async function patiently<T>(step: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await step();
    } catch (error) {
      const passing =
        error instanceof TypeError ||
        (error instanceof SlookError && [408, 429, 500, 502, 503, 504].includes(error.status));
      if (!passing || attempt >= 5 || signal.aborted) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

/** Everything the interface asks of one workspace, with its path filled in. */
export function spaceApi(space: Space) {
  const path = space;
  const inChannel = (channel: string) => ({ ...space, channel });
  const onMessage = (channel: string, message: string) => ({ ...space, channel, message });

  return {
    workspace: () => unwrap(api.GET(W, { params: { path } })),
    sync: (after?: number) => unwrap(api.GET(`${W}/sync`, { params: { path, query: { after } } })),
    presence: () => items(unwrap(api.GET(`${W}/presence`, { params: { path } }))),
    members: () => items(unwrap(api.GET(`${W}/members`, { params: { path } }))),
    groups: () => items(unwrap(api.GET(`${W}/groups`, { params: { path } }))),
    createGroup: (handle: string) =>
      unwrap(api.POST(`${W}/groups`, { params: { path }, body: { handle } })),
    renameGroup: (group: string, handle: string) =>
      unwrap(
        api.PATCH(`${W}/groups/{group}`, {
          params: { path: { ...path, group } },
          body: { handle },
        }),
      ),
    deleteGroup: (group: string) =>
      unwrap(api.DELETE(`${W}/groups/{group}`, { params: { path: { ...path, group } } })),
    groupMember: (group: string, principal: string, member: boolean) => {
      const params = { params: { path: { ...path, group, principal } } };
      return unwrap(
        member
          ? api.PUT(`${W}/groups/{group}/members/{principal}`, params)
          : api.DELETE(`${W}/groups/{group}/members/{principal}`, params),
      );
    },
    avatar: (principal: string) =>
      unwrap(
        api.GET(`${W}/members/{principal}/avatar`, {
          params: { path: { ...path, principal } },
          parseAs: 'blob',
        }),
      ),
    preferences: () => unwrap(api.GET(`${W}/preferences`, { params: { path } })),
    setPreferences: (
      body: Partial<
        Pick<
          Schemas['Preferences'],
          'replies' | 'threads' | 'channel_mentions' | 'show_presence' | 'quiet_hours'
        >
      > & { snooze_minutes?: number },
    ) => unwrap(api.PATCH(`${W}/preferences`, { params: { path }, body })),
    inbox: (before?: string) =>
      unwrap(api.GET(`${W}/inbox`, { params: { path, query: { before } } })),
    saved: (before?: string) =>
      unwrap(api.GET(`${W}/saved`, { params: { path, query: { before } } })),
    following: (before?: string) =>
      unwrap(api.GET(`${W}/following`, { params: { path, query: { before } } })),
    search: (q: string, channel_id?: string, author_id?: string) =>
      items(
        unwrap(api.POST(`${W}/search`, { params: { path }, body: { q, channel_id, author_id } })),
      ),

    channels: () => items(unwrap(api.GET(`${W}/channels`, { params: { path } }))),
    channel: (id: string) => unwrap(api.GET(C, { params: { path: inChannel(id) } })),
    createChannel: (title: string, isPrivate: boolean) =>
      unwrap(api.POST(`${W}/channels`, { params: { path }, body: { title, private: isPrivate } })),
    openDirect: (principals: string[]) =>
      unwrap(api.POST(`${W}/directs`, { params: { path }, body: { principals } })),
    configure: (channel: Channel, body: Schemas['ChannelSettings']) =>
      unwrap(
        api.PATCH(C, {
          params: { path: inChannel(channel.id), header: version(channel.settings_version) },
          body,
        }),
      ),
    channelPreferences: (
      id: string,
      body: { favorite?: boolean; section?: string; alerts?: 'relevant' | 'all' },
    ) => unwrap(api.PATCH(`${C}/preferences`, { params: { path: inChannel(id) }, body })),
    readState: (id: string, body: { read_seq?: number; muted?: boolean }) =>
      unwrap(api.PATCH(`${C}/read-state`, { params: { path: inChannel(id) }, body })),
    join: (id: string) => unwrap(api.POST(`${C}/join`, { params: { path: inChannel(id) } })),
    leave: (id: string) => unwrap(api.POST(`${C}/leave`, { params: { path: inChannel(id) } })),
    participants: (id: string) =>
      items(unwrap(api.GET(`${C}/members`, { params: { path: inChannel(id) } }))),
    addParticipant: (id: string, principal: string) =>
      unwrap(
        api.PUT(`${C}/members/{principal}`, { params: { path: { ...inChannel(id), principal } } }),
      ),
    removeParticipant: (id: string, principal: string) =>
      unwrap(
        api.DELETE(`${C}/members/{principal}`, {
          params: { path: { ...inChannel(id), principal } },
        }),
      ),
    /** Archived first; `confirm_seq` is the last message the owner saw. */
    deleteChannel: (channel: Channel) =>
      unwrap(
        api.DELETE(C, {
          params: {
            path: inChannel(channel.id),
            query: { confirm_seq: channel.last_seq },
            header: version(channel.settings_version),
          },
        }),
      ),
    groupPermissions: (id: string) =>
      items(unwrap(api.GET(`${C}/group-permissions`, { params: { path: inChannel(id) } }))),
    setGroupPermission: (
      id: string,
      group: string,
      rights: { publish: boolean; moderate: boolean },
    ) =>
      unwrap(
        rights.publish || rights.moderate
          ? api.PUT(`${C}/group-permissions/{group}`, {
              params: { path: { ...inChannel(id), group } },
              body: rights,
            })
          : api.DELETE(`${C}/group-permissions/{group}`, {
              params: { path: { ...inChannel(id), group } },
            }),
      ),
    /** Earlier versions of one's own message, newest first. */
    edits: (id: string, message: string) =>
      items(unwrap(api.GET(`${M}/edits`, { params: { path: onMessage(id, message) } }))),
    pins: (id: string) => items(unwrap(api.GET(`${C}/pins`, { params: { path: inChannel(id) } }))),

    /** Newest first, thread roots only. */
    history: (id: string, before: number) =>
      unwrap(
        api.GET(`${C}/messages`, {
          params: { path: inChannel(id), query: { before, roots: true } },
        }),
      ),
    /** The first message of a thread, with its up-to-date summary. */
    threadRoot: (id: string, thread_id: string) =>
      unwrap(
        api.GET(`${C}/messages`, {
          params: { path: inChannel(id), query: { thread_id, roots: true } },
        }),
      ).then((page) => page.items[0]),
    threadPage: (id: string, thread_id: string, after?: number) =>
      unwrap(
        api.GET(`${C}/messages`, { params: { path: inChannel(id), query: { thread_id, after } } }),
      ),
    changes: (id: string, after: number) =>
      unwrap(api.GET(`${C}/changes`, { params: { path: inChannel(id), query: { after } } })),
    message: (id: string, message: string) =>
      unwrap(api.GET(M, { params: { path: onMessage(id, message) } })),
    thread: (id: string, thread: string) =>
      unwrap(api.GET(`${C}/threads/{thread}`, { params: { path: { ...inChannel(id), thread } } })),
    follow: (id: string, thread: string, on: boolean) => {
      const params = { params: { path: { ...inChannel(id), thread } } };
      return unwrap(
        on
          ? api.PUT(`${C}/threads/{thread}/follow`, params)
          : api.DELETE(`${C}/threads/{thread}/follow`, params),
      );
    },
    /** `key` identifies the intention: the same key never posts twice. */
    post: (
      id: string,
      key: string,
      body: {
        text: string;
        thread_id?: string;
        mentions?: string[];
        mention_channel?: boolean;
        mention_group_id?: string;
        reference?: { kind: 'forward' | 'quote'; message_id: string; version: number };
      },
    ) =>
      unwrap(
        api.POST(`${C}/messages`, {
          params: { path: inChannel(id), header: { 'Idempotency-Key': key } },
          body,
        }),
      ),
    edit: (id: string, message: string, current: number, text: string) =>
      unwrap(
        api.PATCH(M, {
          params: { path: onMessage(id, message), header: version(current) },
          body: { text },
        }),
      ),
    remove: (id: string, message: string, current: number) =>
      unwrap(api.DELETE(M, { params: { path: onMessage(id, message), header: version(current) } })),
    moderate: (id: string, message: string, current: number) =>
      unwrap(
        api.DELETE(`${M}/moderation`, {
          params: { path: onMessage(id, message), header: version(current) },
        }),
      ),
    react: (id: string, message: string, emoji: string, on: boolean) => {
      const params = { params: { path: { ...onMessage(id, message), emoji } } };
      return unwrap(
        on
          ? api.PUT(`${M}/reactions/{emoji}`, params)
          : api.DELETE(`${M}/reactions/{emoji}`, params),
      );
    },
    reactors: (id: string, message: string, emoji: string) =>
      items(
        unwrap(
          api.GET(`${M}/reactions/{emoji}`, {
            params: { path: { ...onMessage(id, message), emoji } },
          }),
        ),
      ),
    pin: (id: string, message: string, on: boolean) => {
      const params = { params: { path: onMessage(id, message) } };
      return unwrap(on ? api.PUT(`${M}/pin`, params) : api.DELETE(`${M}/pin`, params));
    },
    save: (id: string, message: string, on: boolean) => {
      const params = { params: { path: onMessage(id, message) } };
      return unwrap(on ? api.PUT(`${M}/save`, params) : api.DELETE(`${M}/save`, params));
    },
    /**
     * Sends a file to one's own message and reports the bytes sent: one request up to
     * 8 MiB, parts above, each tried again after a passing failure. `signal` stops it.
     */
    sendFile: async (
      id: string,
      message: string,
      file: Blob,
      name: string | undefined,
      progress: (sent: number) => void,
      signal: AbortSignal,
    ): Promise<{ id: string }> => {
      const target = onMessage(id, message);
      const base = fill(`${M}/file`, target);
      if (file.size <= SINGLE_UPLOAD) {
        const query = name ? `?name=${encodeURIComponent(name)}` : '';
        const sent = await patiently(
          () => transfer('PUT', base + query, file, progress, signal),
          signal,
        );
        return JSON.parse(sent);
      }
      const upload = await unwrap(
        api.POST(`${M}/file`, { params: { path: target }, body: { name, bytes: file.size } }),
      );
      try {
        let done = 0;
        for (let part = 1; done < file.size; part += 1) {
          const piece = file.slice(done, done + upload.part_bytes);
          const url = `${base}/${encodeURIComponent(upload.id)}/parts/${part}`;
          const before = done;
          await patiently(
            () => transfer('PUT', url, piece, (sent) => progress(before + sent), signal),
            signal,
          );
          done += piece.size;
        }
        const completed = await patiently(
          () =>
            transfer(
              'POST',
              `${base}/${encodeURIComponent(upload.id)}/complete`,
              null,
              () => {},
              signal,
            ),
          signal,
        );
        return JSON.parse(completed);
      } catch (error) {
        // Stopped or failed for good: the place on the message is freed now, not in 30 minutes.
        void api
          .DELETE(`${M}/file/{file}`, { params: { path: { ...target, file: upload.id } } })
          .catch(() => {});
        throw error;
      }
    },
    /** Where the browser downloads a file by itself, as it arrives: for large files. */
    fileUrl: (id: string, message: string, file: string) =>
      fill(`${M}/file/{file}`, { ...onMessage(id, message), file }),
    download: (id: string, message: string, file: string) =>
      unwrap(
        api.GET(`${M}/file/{file}`, {
          params: { path: { ...onMessage(id, message), file } },
          parseAs: 'blob',
        }),
      ),
    /** First page of a PDF as a PNG, or `null` when there is none to show. */
    preview: async (id: string, message: string, file: string) => {
      const { data, response } = await api.GET(`${M}/file/{file}/preview`, {
        params: { path: { ...onMessage(id, message), file } },
        parseAs: 'blob',
      });
      // No preview for this file. A busy renderer or an outage is worth another try.
      if (response.status === 404) return null;
      if (!response.ok || !data) throw new Error(`preview: ${response.status}`);
      return data;
    },
    /** One page of a PDF for the viewer, with the page count; `null` when it cannot be shown. */
    page: async (id: string, message: string, file: string, page: number) => {
      const { data, response } = await api.GET(`${M}/file/{file}/preview`, {
        params: { path: { ...onMessage(id, message), file }, query: { page } },
        parseAs: 'blob',
      });
      // Past the end or a PDF the renderer refuses: nothing to show. Anything else (a busy
      // renderer, an outage) is worth another try.
      if (response.status === 404) return null;
      const count = Number(response.headers.get('x-page-count'));
      if (!response.ok || !data || !Number.isInteger(count) || count < 1)
        throw new Error(`page ${page}: ${response.status}`);
      return { png: data, count };
    },
    downloadText: (id: string, message: string, document: string) =>
      unwrap(
        api.GET(`${M}/attachment/{document}`, {
          params: { path: { ...onMessage(id, message), document } },
          parseAs: 'blob',
        }),
      ),
    draft: (id: string, thread_id?: string) =>
      unwrap(api.GET(`${C}/draft`, { params: { path: inChannel(id), query: { thread_id } } })),
    saveDraft: (id: string, thread_id: string | undefined, text: string, revision?: string) =>
      unwrap(
        api.PUT(`${C}/draft`, {
          params: { path: inChannel(id), query: { thread_id } },
          body: { text, revision },
        }),
      ),
    deleteDraft: (id: string, thread_id: string | undefined, revision: string) =>
      unwrap(
        api.DELETE(`${C}/draft`, {
          params: { path: inChannel(id), query: { thread_id }, header: version(revision) },
        }),
      ),

    profile: (body: {
      display_name?: string;
      status?: string;
      given_name?: string;
      family_name?: string;
      email?: string;
      title?: string;
    }) => unwrap(api.PATCH(`${W}/profile`, { params: { path }, body })),
    uploadAvatar: (pixels: Blob) =>
      unwrap(api.PUT(`${W}/profile/avatar`, { params: { path }, body: pixels })),
    deleteAvatar: () => unwrap(api.DELETE(`${W}/profile/avatar`, { params: { path } })),
    invitations: () => items(unwrap(api.GET(`${W}/invitations`, { params: { path } }))),
    invite: (display_name: string, guest: boolean) =>
      unwrap(api.POST(`${W}/invitations`, { params: { path }, body: { display_name, guest } })),
    cancelInvitation: (principal: string) =>
      unwrap(
        api.DELETE(`${W}/invitations/{principal}`, {
          params: { path: { ...path, principal } },
        }),
      ),
    approve: (principal: string, account_id: string) =>
      unwrap(
        api.POST(`${W}/members/{principal}/approve`, {
          params: { path: { ...path, principal } },
          body: { account_id },
        }),
      ),
    suspended: () => items(unwrap(api.GET(`${W}/suspended`, { params: { path } }))),
    access: (principal: string, action: 'admin' | 'member' | 'suspend' | 'reactivate') =>
      unwrap(
        api.PATCH(`${W}/members/{principal}/access`, {
          params: { path: { ...path, principal } },
          body: { action },
        }),
      ),
    revoke: (principal: string) =>
      unwrap(api.DELETE(`${W}/members/{principal}`, { params: { path: { ...path, principal } } })),
  };
}
export type SpaceApi = ReturnType<typeof spaceApi>;
