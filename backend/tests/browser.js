async ([org, workspace, code, archive, pdf]) => {
    const check = (condition, label) => { if (!condition) throw Error(label); };
    async function request(method, url, body, expected = 200, headers = {}) {
        const response = await fetch(url, {
            method, headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body),
        });
        check(response.status === expected, `${method} ${url}: ${response.status}`);
        if (!response.ok || expected === 204) return;
        const result = await response.json();
        // Collections share one envelope; contract.py checks it on every exchange.
        return 'next' in result ? result.items : result;
    }
    const auth = (path, body, status) => request('POST', '/v1/auth/' + path, body, status);
    const registration = await auth('register/start', { enrollment: code });
    const key = await navigator.credentials.create({
        publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(registration.publicKey),
    });
    await auth('register/finish', key.toJSON(), 201);
    await request('GET', '/v1/me', undefined, 401);
    const login = await auth('login/start', {});
    const credential = await navigator.credentials.get({
        publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(login.publicKey),
    });
    await auth('login/finish', credential.toJSON(), 204);
    await auth('login/finish', credential.toJSON(), 401);
    await request('GET', '/v1/me');
    const sessions = await request('GET', '/v1/me/sessions');
    check(sessions.length === 1 && sessions[0].current && !('digest' in sessions[0]), 'session list');
    const events = await request('GET', '/v1/me/security-events');
    check(events[0].kind === 'login', 'security events');
    const base = `/v1/organizations/${org}/workspaces/${workspace}`;
    await request('GET', base);
    const spaces = `/v1/organizations/${org}/workspaces`;
    const research = await request('POST', spaces, { source_id: workspace, name: 'Research' }, 201);
    const staging = `${spaces}/${research.id}/imports/slack`;
    async function upload() {
        const response = await fetch(staging, {
            method: 'POST', headers: { 'Content-Type': 'application/zip', 'Slook-Slack-Team': 'T1' },
            body: Uint8Array.from(atob(archive), c => c.charCodeAt(0)),
        });
        check(response.ok, 'upload ' + response.status);
        return response.json();
    }
    const staged = await upload();
    check(staged.messages === 1 && (await upload()).id === staged.id, 'staging replay');
    check((await request('GET', `${spaces}/${research.id}/channels`)).length === 0, 'not published');
    await request('DELETE', `${staging}/${staged.id}`);
    await request('GET', `${staging}/${staged.id}`, undefined, 404);
    const confirmed = await upload();
    const publish = `${staging}/${confirmed.id}/publish`;
    const approval = { team_id: 'T1', sha256: confirmed.sha256, accept_text_only: true };
    await request('POST', publish, { ...approval, accept_text_only: false }, 422);
    check((await request('POST', publish, approval)).state === 'published', 'publication');
    check((await request('POST', publish, approval)).messages === 1, 'publication replay');
    const [imported] = await request('GET', `${spaces}/${research.id}/channels`);
    check(imported.kind === 'private_channel' && imported.read_seq === 1, 'private import');
    const [historical] = await request('GET', `${spaces}/${research.id}/channels/${imported.id}/messages`);
    check(historical.text === 'Synthetic history', 'historical text');
    check((await request('GET', spaces)).length === 2, 'workspace list');
    const channel = await request('POST', base + '/channels', { title: 'Test', private: true }, 201);
    const path = `${base}/channels/${channel.id}`;
    const messages = path + '/messages';
    const socket = new WebSocket('wss://' + location.host + path + '/live');
    const hints = [];
    socket.onmessage = ({ data }) => {
        const hint = JSON.parse(data);
        if (Object.keys(hint).length === 1) hints.push(hint.seq);
    };
    async function waitFor(test, label, attempts = 100) {
        for (let i = 0; i < attempts; i++) {
            if (test()) return;
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw Error(label);
    }
    const waitSeq = n => waitFor(() => hints.includes(n), 'missing cursor ' + n);
    await waitSeq(0);
    const send = (id, text, thread_id) => request('POST', messages, { text, thread_id }, 201,
        { 'Idempotency-Key': id });
    const id = crypto.randomUUID();
    const root = await send(id, 'Hello');
    check((await send(id, 'Hello')).id === root.id, 'duplicate post');
    await waitSeq(1);
    const item = messages + '/' + root.id;
    await request('PUT', item + '/reactions/eyes', undefined, 204);
    await waitSeq(2);
    const [first] = await request('GET', messages);
    check(first.text === 'Hello' && first.reactions.eyes === 1, 'history');
    const { agent_id } = await request('POST', path + '/evidence-agent', undefined, 201);
    const mission = await request('POST', path + '/missions', { agent_id, objective: 'Hello' }, 201);
    const job = path + '/missions/' + mission.id;
    const evidence = await request('POST', job);
    check(evidence.sources[0].message_id === root.id, 'private evidence');
    const reply = await send(crypto.randomUUID(), 'Answer', first.thread_id);
    await request('PATCH', item, { text: 'Edited' }, 200, { 'If-Match': '"1"' });
    check((await request('GET', item + '/edits'))[0].text === 'Hello', 'own edit history');
    check((await request('GET', item + '/reactions/eyes'))[0].self, 'reaction detail');
    await request('DELETE', item, undefined, 200, { 'If-Match': '"2"' });
    check(!(await request('GET', item + '/edits')).length, 'purged history');
    await waitSeq(5);
    check((await request('GET', job)).state === 'needs_review', 'obsolete citation');
    const results = await request('POST', base + '/search', { q: 'answer' });
    check(results.length === 1 && results[0].text === 'Answer', 'search');
    const changes = await request('GET', path + '/changes');
    check(changes.length === 5 && changes[0].text === null, 'changes');
    const state = await request('PATCH', path + '/read-state', { read_seq: 5 });
    check(state.read_seq === 5, 'read cursor');
    const attachment = `${messages}/${reply.id}/attachment`;
    const uploaded = await fetch(attachment, {
        method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: 'Example',
    });
    check(uploaded.ok, 'attach');
    const documentPath = attachment + '/' + (await uploaded.json()).id;
    const file = await fetch(documentPath);
    check(file.headers.get('Content-Disposition').startsWith('attachment;'), 'forced download');
    check(await file.text() === 'Example', 'document bytes');
    const exported = await fetch(path + '/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    check(exported.headers.get('Content-Type') === 'application/x-ndjson', 'export content type');
    const lines = (await exported.text()).trim().split('\n').map(line => JSON.parse(line));
    check(lines[1].text === null && lines[2].attachment.text === 'Example', 'visible export');
    check(lines[3].type === 'page_end' && lines[3].next_after === null, 'end of export');
    await request('DELETE', documentPath, undefined, 204);
    await request('GET', documentPath, undefined, 404);
    check((await request('GET', base + '/inbox')).length === 0, 'no self notifications');
    const filePath = `${messages}/${reply.id}/file`;
    const binary = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), c => c.charCodeAt(0));
    const putFile = body => fetch(filePath, { method: 'PUT', body,
        headers: { 'Content-Type': 'application/octet-stream' } });
    const stored = await putFile(binary);
    check(stored.ok, 'S3 PUT ' + stored.status);
    const { id: fileId } = await stored.json();
    check((await (await putFile(binary)).json()).id === fileId, 'S3 replay');
    // Different bytes add a second file to the same message; removing it leaves the first.
    const second = await putFile(new Uint8Array([5]));
    check(second.ok, 'second file ' + second.status);
    const { id: secondId } = await second.json();
    check(secondId !== fileId, 'second file is distinct');
    await request('DELETE', `${filePath}/${secondId}`, undefined, 204);
    // Above 8 MiB, a file goes in parts of exactly `part_bytes`, the last one taking the rest.
    const large = new Uint8Array(8 * 1024 * 1024 + 3);
    for (let i = 0; i < large.length; i += 4096) large[i] = (i / 4096) % 251;
    const started = await request('POST', filePath, { name: 'gros.bin', bytes: large.length });
    check(started.part_bytes === 8 * 1024 * 1024, 'part size');
    const parts = `${filePath}/${started.id}/parts`;
    const putPart = (n, body) => fetch(`${parts}/${n}`, { method: 'PUT', body,
        headers: { 'Content-Type': 'application/octet-stream' } });
    check((await putPart(1, large.slice(0, 10))).status === 422, 'wrong part size');
    check((await putPart(3, large.slice(0, 3))).status === 422, 'part past the end');
    check((await putPart(1, large.slice(0, started.part_bytes))).status === 204, 'first part');
    await request('POST', `${filePath}/${started.id}/complete`, undefined, 422);
    check((await putPart(2, large.slice(started.part_bytes))).status === 204, 'last part');
    const completed = await request('POST', `${filePath}/${started.id}/complete`);
    check(completed.id === started.id, 'completed upload');
    const big = await fetch(`${filePath}/${started.id}`);
    check(big.ok && big.headers.get('Content-Disposition').includes("filename*=UTF-8''gros.bin"), 'large download');
    const back = new Uint8Array(await big.arrayBuffer());
    check(back.length === large.length && back.every((b, i) => b === large[i]), 'large bytes');
    await request('GET', `${filePath}/${started.id}/preview`, undefined, 404);
    await request('DELETE', `${filePath}/${started.id}`, undefined, 204);
    const blobPath = `${filePath}/${fileId}`;
    const downloaded = await fetch(blobPath);
    check(downloaded.ok && downloaded.headers.get('Content-Disposition').startsWith('attachment;'), 'S3 download');
    check(new Uint8Array(await downloaded.arrayBuffer()).toString() === binary.toString(), 'S3 binary bytes');
    const indexPath = `${messages}/${reply.id}/index`;
    const semanticSearch = () => request('POST', base + '/search', { q: 'unrelated', clipstral: true });
    await request('PUT', indexPath, { version: 1, file_id: fileId }, 204);
    check((await semanticSearch())[0].id === reply.id, 'image retrieval with synthetic encoder');
    const related = await send(crypto.randomUUID(), 'Related');
    const relatedIndex = `${messages}/${related.id}/index`;
    await request('PUT', relatedIndex, { version: 1 }, 204);
    const similar = await request('GET', blobPath + '/similar');
    check(similar.length === 1 && similar[0].id === related.id && similar[0].matched_on === 'text', 'image to text');
    await request('DELETE', relatedIndex, undefined, 204);
    await request('DELETE', blobPath, undefined, 204);
    await request('GET', blobPath + '/similar', undefined, 404);
    await request('GET', blobPath, undefined, 404);
    check((await semanticSearch()).length === 0, 'removed image no longer indexed');
    await request('PUT', indexPath, { version: 1 }, 204);
    check((await semanticSearch())[0].id === reply.id, 'text retrieval with synthetic encoder');
    await request('DELETE', indexPath, undefined, 204);
    check((await semanticSearch()).length === 0, 'removed projection');
    const malformed = await (await putFile(new TextEncoder().encode('%PDF-broken'))).json();
    await request('PUT', indexPath, { version: 1, file_id: malformed.id }, 422);
    await request('DELETE', `${filePath}/${malformed.id}`, undefined, 204);
    const documentFile = await (await putFile(Uint8Array.from(atob(pdf), c => c.charCodeAt(0)))).json();
    const pdfSearch = () => request('POST', base + '/search', { q: 'OrbitQuartz' });
    check((await pdfSearch()).length === 0, 'no automatic PDF indexing');
    await request('PUT', indexPath, { version: 1, file_id: documentFile.id }, 204);
    const pages = await pdfSearch();
    check(pages.length === 1 && pages[0].page === 2 && pages[0].file_id === documentFile.id, 'native PDF text');
    const visual = await semanticSearch();
    check(visual.length === 1 && visual[0].page === 1 && visual[0].id === reply.id, 'graphical PDF page');
    const textual = await request('POST', base + '/search', { q: 'planetary', clipstral: true });
    check(textual.length === 1 && textual[0].page === 2, 'semantic PDF text without lexical match');
    await request('DELETE', indexPath, undefined, 204);
    check(!(await pdfSearch()).length && !(await semanticSearch()).length, 'withdraw PDF');
    await request('DELETE', `${filePath}/${documentFile.id}`, undefined, 204);
    const permalink = `${messages}/${related.id}`;
    const original = await request('GET', permalink);
    const reference = { kind: 'quote', message_id: related.id, version: 1 };
    const quote = await request('POST', messages, { text: 'Comment', reference, mentions: [original.author_id], mention_channel: true }, 201,
        { 'Idempotency-Key': crypto.randomUUID() });
    const quoted = await request('GET', `${messages}/${quote.id}`);
    check(quoted.reference.message_id === related.id && quoted.mentions[0] === original.author_id && quoted.mention_channel, 'quote and mention');
    await request('PUT', permalink + '/save', undefined, 204);
    await request('PUT', permalink + '/pin', undefined, 204);
    check((await request('GET', base + '/saved'))[0].id === original.id, 'private bookmark');
    check((await request('GET', path + '/pins'))[0].id === original.id, 'pin');
    const follow = `${path}/threads/${original.thread_id}/follow`;
    await request('PUT', follow, undefined, 204);
    check((await request('GET', `${path}/threads/${original.thread_id}`)).following, 'thread summary');
    check((await request('GET', base + '/following'))[0].thread_id === original.thread_id, 'watch');
    const draft = path + '/draft';
    const { revision } = await request('PUT', draft, { text: 'Draft' });
    check((await request('GET', draft)).revision === revision, 'draft');
    await request('PUT', draft, { text: 'Old tab' }, 412);
    await request('DELETE', draft, undefined, 204, { 'If-Match': `"${revision}"` });
    await request('GET', draft, undefined, 404);
    for (const url of [follow, permalink + '/save', permalink + '/pin']) await request('DELETE', url, undefined, 204);
    const admin = await request('POST', base + '/channels', { title: 'Planning', private: true }, 201);
    const settings = `${base}/channels/${admin.id}`;
    const change = (v, body, status = 200) => request('PATCH', settings, body, status, { 'If-Match': `"${v}"` });
    check((await request('GET', settings)).role === 'owner', 'channel ownership');
    await request('PATCH', settings, { action: 'archive' }, 428);
    await change(1, { action: 'edit', title: 'Roadmap', topic: 'Projects', description: 'Team' });
    await change(1, { action: 'archive' }, 412);
    await request('PATCH', settings + '/preferences', { favorite: true, section: 'Work' }, 204);
    const updated = await request('GET', settings);
    check(updated.title === 'Roadmap' && updated.topic === 'Projects' && updated.favorite && updated.section === 'Work', 'channel settings');
    await change(2, { action: 'publish_history', confirm_seq: 0 });
    await change(3, { action: 'posting', posting: 'managers' });
    await change(4, { action: 'archive' });
    check(!(await request('GET', settings)).can_post, 'archived channel');
    await change(5, { action: 'restore' });
    await change(6, { action: 'archive' });
    const archived = new WebSocket('wss://' + location.host + settings + '/live');
    let archivedHint = false;
    archived.onmessage = ({ data }) => { archivedHint = JSON.parse(data).seq === 0; };
    await waitFor(() => archivedHint, 'archived channel still readable');
    await request('DELETE', settings + '?confirm_seq=0', undefined, 204, { 'If-Match': '"7"' });
    await request('GET', settings, undefined, 404);
    await waitFor(() => archived.readyState === WebSocket.CLOSED, 'socket after channel deletion');
    await request('PATCH', base + '/profile', { display_name: 'Synthetic', status: 'Busy' }, 204);
    const self = (await request('GET', base + '/members')).find(member => member.self);
    check(self.status === 'Busy' && self.display_name === 'Synthetic', 'profile');
    const avatar = await fetch(base + '/profile/avatar', {method: 'PUT', body: new Uint8Array(16384), headers: {'Content-Type': 'application/octet-stream'}});
    check(avatar.status === 204, 'avatar upload');
    check((await (await fetch(`${base}/members/${self.id}/avatar`)).arrayBuffer()).byteLength === 16384, 'avatar read');
    await request('DELETE', base + '/profile/avatar', undefined, 204);
    const invite = await request('POST', base + '/invitations', { display_name: 'Visitor', guest: true }, 201);
    const [pending] = await request('GET', base + '/invitations');
    check(pending.principal_id === invite.principal_id && pending.guest && !pending.enrollment && !pending.account_id, 'invitation');
    await request('DELETE', `${base}/invitations/${invite.principal_id}`, undefined, 204);
    check((await request('GET', base + '/team-events'))[0].action === 'cancel_invitation', 'administrative audit');
    const groups = base + '/groups';
    const group = await request('POST', groups, { handle: 'design' }, 201);
    const team = groups + '/' + group.id;
    await request('PUT', `${team}/members/${self.id}`, undefined, 204);
    await request('PATCH', team, { handle: 'studio' }, 204);
    const [studio] = await request('GET', groups);
    check(studio.handle === 'studio' && studio.members[0] === self.id, 'team group');
    const grants = path + '/group-permissions';
    await request('PUT', grants + '/' + group.id, { publish: true, moderate: false }, 204);
    check((await request('GET', grants))[0].publish, 'channel grant');
    const mention = await request('POST', messages, { text: 'Studio', mention_group_id: group.id }, 201,
        { 'Idempotency-Key': crypto.randomUUID() });
    check((await request('GET', messages + '/' + mention.id)).mentions[0] === self.id, 'group mention');
    await request('DELETE', team, undefined, 204);
    check(!(await request('GET', grants)).length, 'grant cleanup');
    const keys = await request('GET', '/v1/me/passkeys');
    await request('DELETE', '/v1/me/passkeys/' + keys[0].id, undefined, 409);
    await auth('logout', {}, 204);
    await request('GET', '/v1/me', undefined, 401);
    await waitFor(() => socket.readyState === WebSocket.CLOSED, 'socket after logout', 400);
}
