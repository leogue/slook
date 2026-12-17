"""Three people, five pages, one server. Called by browser.py on its disposable stack."""

import pathlib

import contract

HELPERS = pathlib.Path(__file__).with_name('session.js').read_text()


def authenticator(context, page):
    cdp = context.new_cdp_session(page)
    cdp.send('WebAuthn.enable')
    cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {
        'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True,
        'hasUserVerification': True, 'isUserVerified': True,
        'automaticPresenceSimulation': True,
    }})


def together(*pages):
    """Start the same work on every page before waiting for any result."""
    for page, script in pages:
        page.evaluate(f'() => {{ window.pending = ({script})(); window.pending.catch(() => 0); }}')
    return [page.evaluate('() => window.pending') for page, _ in pages]


def run(browser, origin, owner, org, workspace):
    """`owner` already holds the first passkey and is signed out."""
    base = f'/v1/organizations/{org}/workspaces/{workspace}'

    pages = []

    def prepare(page):
        page.evaluate(contract.RECORDER)
        page.evaluate(HELPERS)
        pages.append(page)
        page.evaluate('base => { t.base = base; }', base)
        return page

    def person():
        context = browser.new_context(ignore_https_errors=True)
        page = context.new_page()
        page.goto(origin)
        authenticator(context, page)
        return context, prepare(page)

    prepare(owner).evaluate('() => t.login()')
    owner.evaluate('() => t.connect()')
    me = owner.evaluate('() => t.me')
    people = {}
    for name, guest in (('Bob', False), ('Gina', True)):
        context, page = person()
        invite = owner.evaluate(
            'body => t.call("POST", t.base + "/invitations", body, 201)',
            {'display_name': name, 'guest': guest})
        page.evaluate('code => t.register(code)', invite['enrollment'])
        account = page.evaluate('() => t.login()')
        # A passkey alone never opens the workspace.
        page.evaluate('() => t.call("GET", t.base + "/sync", undefined, 404)')
        owner.evaluate('([id, account_id]) => t.call("POST", `${t.base}/members/${id}/approve`, { account_id }, 204)',
                       [invite['principal_id'], account])
        page.evaluate('() => t.connect()')
        assert page.evaluate('() => t.me') == invite['principal_id']
        people[name] = (context, page, invite['principal_id'])
    (bob_context, bob, bob_id), (_, gina, gina_id) = people['Bob'], people['Gina']
    # Where to go after login: a guest only finds the workspace that invited them.
    spaces = gina.evaluate('() => t.call("GET", "/v1/me/workspaces")')['items']
    assert [(s['org_id'], s['id']) for s in spaces] == [(org, workspace)], spaces
    phone = bob_context.new_page()
    phone.goto(origin)
    prepare(phone).evaluate('() => t.connect()')

    # Presence. A guest only knows people sharing a conversation.
    for page, other in ((owner, bob_id), (owner, gina_id), (bob, me)):
        page.evaluate('id => t.frame({ type: "presence", principal_id: id, state: "active" })', other)
    online = gina.evaluate('() => t.call("GET", t.base + "/presence")')
    assert [p['principal_id'] for p in online['items']] == [gina_id], online
    for page in (bob, phone):
        page.evaluate('() => t.socket.send(JSON.stringify({ type: "activity", state: "away" }))')
    owner.evaluate('id => t.frame({ type: "presence", principal_id: id, state: "away" })', bob_id)
    phone.evaluate('() => t.socket.send(JSON.stringify({ type: "activity", state: "active" }))')
    owner.evaluate('''id => t.until(() => t.frames.filter(f => f.principal_id === id).at(-1).state === "active",
        "best device")''', bob_id)

    channel = owner.evaluate('''async people => {
        const { id } = await t.call("POST", t.base + "/channels", { title: "Launch", private: true }, 201);
        for (const person of people) await t.call("PUT", `${t.base}/channels/${id}/members/${person}`, undefined, 204);
        return id;
    }''', [bob_id, gina_id])
    for page in (bob, phone, gina):
        page.evaluate('''async c => { t.channel = c;
            await t.frame({ type: "channel", channel_id: c });
            await t.frame({ type: "personal", kind: "channel", channel_id: c }); }''', channel)
    owner.evaluate('c => { t.channel = c; }', channel)
    gina.evaluate('id => t.frame({ type: "presence", principal_id: id, state: "active" })', me)

    # Simultaneous writers: one total order, identical for every reader.
    writer = '''() => Promise.all(Array.from({ length: 10 }, (_, i) => t.send(t.channel, "message " + i)))'''
    sent = together((owner, writer), (bob, writer), (gina, writer))
    assert len({m['id'] for batch in sent for m in batch}) == 30
    reader = '''async () => {
        await t.frame({ type: "channel", channel_id: t.channel, last_seq: 30 });
        const items = []; let after = 0;
        for (;;) {
            const page = await t.call("GET", `${t.base}/channels/${t.channel}/changes?after=${after}`);
            items.push(...page.items); after = page.next;
            if (after === null) return items.map(c => [c.seq, c.message_id, c.author_id, c.text]);
        }
    }'''
    views = together((owner, reader), (bob, reader), (gina, reader))
    assert views[0] == views[1] == views[2]
    assert [row[0] for row in views[0]] == list(range(1, 31))
    assert {row[2] for row in views[0]} == {me, bob_id, gina_id}

    # Latest messages first, then backwards without overlap.
    recent = gina.evaluate('''async () => (await t.call("GET", `${t.base}/channels/${t.channel}/messages?before=31`)).items.map(m => m.seq)''')
    assert recent == list(range(30, 0, -1))
    gina.evaluate('''async () => {
        const problem = await t.call("GET", `${t.base}/channels/${t.channel}/messages?before=31&after=1`, undefined, 422);
        t.check(problem.code === "invalid_content", "problem code"); }''')

    # Two tabs edit the same version: exactly one succeeds.
    mine = next(row[1] for row in views[0] if row[2] == bob_id)
    for page in (bob, phone):
        page.evaluate('id => { t.item = `${t.base}/channels/${t.channel}/messages/${id}`; }', mine)
    edit = '() => t.raw("PATCH", t.item, { text: "edited by " + t.socket.url + Math.random() }, { "If-Match": \'"1"\' })'
    statuses = sorted(r['status'] for r in together((bob, edit), (phone, edit)))
    assert statuses == [200, 412], statuses

    # Moderation, reactions, directs and voluntary departures.
    owner.evaluate('''async ([message, bob]) => {
        const item = `${t.base}/channels/${t.channel}/messages/${message}`;
        await t.call("PUT", item + "/reactions/eyes", undefined, 204);
        await t.call("DELETE", item + "/reactions/eyes", undefined, 204);
        const participants = await t.call("GET", `${t.base}/channels/${t.channel}/members`);
        t.check(participants.items.length === 3, "participants");
        const { id } = await t.call("POST", t.base + "/directs", { principals: [bob] });
        await t.send(id, "private");
        const open = await t.call("POST", t.base + "/channels", { title: "Open", private: false }, 201);
        t.open = open.id;
    }''', [mine, bob_id])
    bob.evaluate('''async () => {
        const found = await t.until(async () => (await t.call("GET", t.base + "/channels")).items.find(c => c.title === "Open"), "public channel");
        const path = `${t.base}/channels/${found.id}`;
        await t.call("POST", path + "/join", undefined, 204);
        t.open = (await t.send(found.id, "to moderate")).id;
        await t.call("POST", path + "/leave", undefined, 204);
        t.check((await t.call("GET", t.base + "/inbox")).items.some(n => n.reason === "direct"), "direct notification");
        const { body } = await t.raw("POST", path + "/messages", { text: "no longer a participant" }, { "Idempotency-Key": crypto.randomUUID() });
        t.check(body.code === "not_found", "publication after leaving");
    }''')
    moderated = bob.evaluate('() => t.open')
    owner.evaluate('id => t.call("DELETE", `${t.base}/channels/${t.open}/messages/${id}/moderation`, undefined, 200, { "If-Match": \'"1"\' })', moderated)
    gina.evaluate('''async () => t.check((await t.call("GET", t.base + "/channels")).items.length === 1, "guest scope")''')
    position = owner.evaluate('async () => (await t.call("GET", `${t.base}/channels/${t.channel}`)).last_seq')

    # Typing reaches other participants, neither the author nor their devices.
    bob.evaluate('() => t.socket.send(JSON.stringify({ type: "typing", channel_id: t.channel, thread_id: null, active: true }))')
    for page in (owner, gina):
        page.evaluate('id => t.frame({ type: "typing", channel_id: t.channel, principal_id: id, active: true })', bob_id)
    assert not phone.evaluate('() => t.seen({ type: "typing" })')

    # Devices of the same person follow drafts, cursors and preferences.
    bob.evaluate('''async position => {
        await t.call("PUT", `${t.base}/channels/${t.channel}/draft`, { text: "unfinished" });
        await t.call("PATCH", `${t.base}/channels/${t.channel}/read-state`, { read_seq: position });
        await t.call("PATCH", t.base + "/preferences", { snooze_minutes: 10, quiet_hours: { from: "22:00", to: "07:00", timezone: "Europe/Paris" } });
        t.check((await t.call("GET", t.base + "/preferences")).do_not_disturb, "snooze");
    }''', position)
    for shape in ('{ kind: "draft", channel_id: t.channel }', '{ kind: "preferences" }'):
        phone.evaluate(f'() => t.frame({{ type: "personal", ...{shape} }})')
    assert phone.evaluate('() => t.call("GET", `${t.base}/channels/${t.channel}/draft`)')['text'] == 'unfinished'
    assert phone.evaluate('() => t.call("GET", `${t.base}/channels/${t.channel}`)')['unread'] == 0
    assert not owner.evaluate('() => t.seen({ type: "personal", kind: "draft" })')

    # Snoozed mentions are still filed, flagged as silent.
    mention = 'id => t.send(t.channel, "ping", { mentions: [id] })'
    owner.evaluate(mention, bob_id)
    for page in (bob, phone):
        page.evaluate('() => t.frame({ type: "personal", kind: "inbox", channel_id: t.channel, silent: true })')

    # Both devices go offline, miss events, then resume from their cursor.
    cursor = bob.evaluate('async () => (await t.call("GET", t.base + "/sync")).cursor')
    for page in (bob, phone):
        page.evaluate('() => t.disconnect()')
    owner.evaluate('''id => t.until(() => t.frames.filter(f => f.principal_id === id && f.type === "presence").at(-1).state === "offline",
        "offline")''', bob_id)
    owner.evaluate('async id => { for (let i = 0; i < 3; i++) await t.send(t.channel, "missed " + i, { mentions: [id] }); }', bob_id)
    bob.evaluate('() => t.connect()')
    missed = bob.evaluate('after => t.call("GET", `${t.base}/sync?after=${after}`)', cursor)
    assert {'kind': 'inbox', 'channel_id': channel} in [
        {k: c[k] for k in ('kind', 'channel_id')} for c in missed['changes']], missed
    head = next(c for c in missed['channels'] if c['id'] == channel)
    assert head['last_seq'] == position + 4, missed
    texts = bob.evaluate('''async after => (await t.call("GET", `${t.base}/channels/${t.channel}/changes?after=${after}`)).items.map(c => c.text)''', position + 1)
    assert texts == ['missed 0', 'missed 1', 'missed 2'], texts
    bob.evaluate('() => t.call("GET", t.base + "/sync?after=9007199254740991", undefined, 410)')

    # Hidden presence, then loss of access while connected.
    owner.evaluate('() => t.call("PATCH", t.base + "/preferences", { show_presence: false })')
    for page in (bob, gina):
        page.evaluate('id => t.frame({ type: "presence", principal_id: id, state: "offline" })', me)
    owner.evaluate('id => t.call("DELETE", `${t.base}/channels/${t.channel}/members/${id}`, undefined, 204)', gina_id)
    gina.evaluate('() => t.frame({ type: "channel_removed", channel_id: t.channel })')
    gina.evaluate('() => t.call("GET", `${t.base}/channels/${t.channel}/changes`, undefined, 404)')
    gina.evaluate('''() => { t.frames = []; t.socket.send(JSON.stringify({ type: "typing", channel_id: t.channel, thread_id: null, active: true })); }''')
    owner.evaluate('() => t.send(t.channel, "without the guest")')
    bob.evaluate('last_seq => t.frame({ type: "channel", channel_id: t.channel, last_seq })', position + 5)
    assert not gina.evaluate('() => t.seen({ type: "channel", channel_id: t.channel })')
    assert not bob.evaluate('id => t.seen({ type: "typing", principal_id: id })', gina_id)
    owner.evaluate('id => t.call("PATCH", `${t.base}/members/${id}/access`, { action: "suspend" }, 204)', bob_id)
    bob.evaluate('() => t.until(() => t.socket.readyState === WebSocket.CLOSED, "socket of a suspended person")')
    bob.evaluate('() => t.call("GET", t.base + "/sync", undefined, 404)')
    suspended = owner.evaluate('() => t.call("GET", t.base + "/suspended")')
    assert [p['principal_id'] for p in suspended['items']] == [bob_id]
    # An unknown command closes the stream instead of being ignored.
    gina.evaluate('''async () => { t.socket.send('{"type":"publish"}');
        await t.until(() => t.socket.readyState === WebSocket.CLOSED, "invalid command");
        await t.call("POST", "/v1/auth/logout-all", {}, 204);
        t.check((await t.call("GET", "/v1/me", undefined, 401)).code === "unauthenticated", "signed out"); }''')

    seen = set()
    for page in pages:
        seen |= contract.verify(page)
        contract.verify_events(page.evaluate('() => t.events'))
    return seen
