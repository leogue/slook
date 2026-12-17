"""Optional disposable Chrome + WebAuthn test. Run from the repository root."""

import base64
import io
import pathlib
import zipfile
import secrets
import subprocess
import time

from playwright.sync_api import sync_playwright


ROOT = pathlib.Path(__file__).resolve().parents[2]
ORIGIN = 'https://localhost:8443'
PROJECT = 'slook-browser-' + secrets.token_hex(8)


def compose(*args, capture=False):
    return subprocess.run(
        ['docker', 'compose', '-p', PROJECT, '-f', 'compose.dev.yaml',
         '-f', 'backend/tests/compose.encoder.yaml', *args],
        cwd=ROOT, check=True, text=True, capture_output=capture,
    )


def synthetic_archive():
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('users.json', '[{"id":"U1"}]')
        archive.writestr('channels.json', '[{"id":"C1","name":"demo"}]')
        archive.writestr('demo/test.json', '[{"type":"message","user":"U1",'
                         '"ts":"1700000000.000001","text":"Synthetic history"}]')
    return base64.b64encode(data.getvalue()).decode('ascii')


def run():
    compose('up', '-d', '--build', 'gateway')
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        context = browser.new_context(ignore_https_errors=True)
        page = context.new_page()
        for _ in range(30):
            try:
                if page.goto(ORIGIN, timeout=3000).ok:
                    break
            except Exception:
                # The reverse proxy can start before the TLS certificate is ready.
                pass
            time.sleep(1)
        else:
            raise RuntimeError('Local API unavailable')
        cdp = context.new_cdp_session(page)
        cdp.send('WebAuthn.enable')
        cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {
            'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True,
            'hasUserVerification': True, 'isUserVerified': True,
            'automaticPresenceSimulation': True,
        }})
        # Never pass the one-time authorization through argv or print its value.
        result = compose('run', '--rm', '--no-deps', '-T', 'migrate', 'cargo',
                         'run', '--locked', '-p', 'slook-server', '--', 'init',
                         '--allow-secret-stdout', capture=True)
        args = [line.split(': ')[-1] for line in result.stdout.strip().splitlines()[-3:]]
        args.append(synthetic_archive())

        # Interrupt only this disposable project's object service. The first
        # real PUT must fail; retry the identical request after recovery.
        outage_observed = False

        def interrupt_upload(route):
            nonlocal outage_observed
            if route.request.method != 'PUT':
                raise RuntimeError('Expected binary upload')
            compose('stop', 'rustfs')
            try:
                failed = route.fetch(timeout=30000)
                if failed.status != 503:
                    raise RuntimeError('S3 outage did not return 503')
                outage_observed = True
            finally:
                compose('up', '-d', '--wait', 'rustfs')
            route.continue_()

        page.route('**/messages/*/file', interrupt_upload, times=1)
        page.evaluate(pathlib.Path(__file__).with_name('browser.js').read_text(), args)
        browser.close()
        if not outage_observed:
            raise RuntimeError('Missing S3 interruption test')
        print('PASS: Chrome WebAuthn, messaging, RustFS outage/recovery, synthetic embeddings, WebSocket and logout')


if __name__ == '__main__':
    try:
        run()
    finally:
        compose('down', '--volumes')
