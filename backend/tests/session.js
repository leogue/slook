// Installed in every page of the multi-user test. Synthetic data only.
(() => {
    const check = (condition, label) => { if (!condition) throw Error(label); };
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    async function until(probe, label, attempts = 200) {
        for (let i = 0; i < attempts; i++) {
            const value = await probe();
            if (value) return value;
            await pause(50);
        }
        throw Error('timeout: ' + label);
    }
    async function raw(method, url, body, headers = {}) {
        const response = await fetch(url, {
            method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
        });
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : null };
    }
    async function call(method, url, body, expected = 200, headers = {}) {
        const result = await raw(method, url, body, headers);
        check(result.status === expected, `${method} ${url}: ${result.status}`);
        return result.body;
    }
    const auth = (path, body, status) => call('POST', '/v1/auth/' + path, body, status);
    async function register(enrollment) {
        const { publicKey } = await auth('register/start', { enrollment });
        const key = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(publicKey) });
        await auth('register/finish', key.toJSON(), 201);
    }
    async function login() {
        const { publicKey } = await auth('login/start', {});
        const key = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(publicKey) });
        await auth('login/finish', key.toJSON(), 204);
        return (await call('GET', '/v1/me')).account_id;
    }
    const send = (channel, text, extra = {}, status = 201) => call('POST', `${t.base}/channels/${channel}/messages`,
        { text, ...extra }, status, { 'Idempotency-Key': crypto.randomUUID() });
    const t = { check, pause, until, raw, call, register, login, send, frames: [], events: [], socket: null, cursor: 0 };
    t.connect = async () => {
        const socket = new WebSocket(`wss://${location.host}${t.base}/live`);
        t.socket = socket;
        socket.onmessage = ({ data }) => { const frame = JSON.parse(data); t.frames.push(frame); t.events.push(frame); };
        const ready = await t.frame({ type: 'ready' });
        t.me = ready.principal_id;
        t.cursor = ready.cursor;
    };
    const matches = (frame, shape) => Object.entries(shape).every(([key, value]) => frame[key] === value);
    t.seen = shape => t.frames.find(frame => matches(frame, shape));
    t.frame = (shape, attempts) => until(() => t.seen(shape), JSON.stringify(shape) + ' in ' + JSON.stringify(t.frames), attempts);
    t.disconnect = () => { t.socket.close(); t.frames = []; };
    window.t = t;
})();
