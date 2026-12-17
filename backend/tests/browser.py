"""Optional disposable Chrome + WebAuthn test. Run from the repository root."""

import base64
import io
import pathlib
import zipfile
import secrets
import subprocess
import time

from playwright.sync_api import sync_playwright

import contract
import multiuser
import webapp


ROOT = pathlib.Path(__file__).resolve().parents[2]
ORIGIN = 'https://localhost:8443'
PROJECT = 'slook-browser-' + secrets.token_hex(8)


def compose(*args, capture=False):
    return subprocess.run(
        ['docker', 'compose', '-p', PROJECT, '-f', 'compose.dev.yaml',
         '-f', 'backend/tests/compose.encoder.yaml', '-f', 'compose.pdf.yaml', *args],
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


def synthetic_pdf():
    # A vector-only first page, then searchable native text. No external files.
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>',
               b'<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>']
    for stream in (6, 7):
        objects.append(b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] '
                       b'/Resources << /Font << /F1 5 0 R >> >> /Contents %d 0 R >>' % stream)
    objects.append(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    for data in (b'1 0 0 rg 50 50 100 100 re f', b'BT /F1 20 Tf 40 150 Td (OrbitQuartz) Tj ET'):
        objects.append(b'<< /Length %d >>\nstream\n%s\nendstream' % (len(data), data))
    pdf = bytearray(b'%PDF-1.4\n')
    offsets = []
    for i, obj in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf.extend(b'%d 0 obj\n%s\nendobj\n' % (i, obj))
    start = len(pdf)
    pdf.extend(b'xref\n0 8\n0000000000 65535 f \n')
    for offset in offsets:
        pdf.extend(b'%010d 00000 n \n' % offset)
    pdf.extend(b'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n%d\n' % start + b'%%EOF\n')
    return base64.b64encode(pdf).decode('ascii')


def ready(page):
    for _ in range(30):
        try:
            if page.goto(ORIGIN, timeout=3000).ok:
                return
        except Exception:
            # The reverse proxy can start before the TLS certificate is ready.
            pass
        time.sleep(1)
    raise RuntimeError('Local gateway unavailable')


def run():
    if not (ROOT / 'frontend/dist/index.html').is_file():
        raise RuntimeError('Build the web client first: pnpm build in frontend/')
    compose('up', '-d', '--build', 'gateway')
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        context = browser.new_context(ignore_https_errors=True)
        page = context.new_page()
        ready(page)
        multiuser.authenticator(context, page)
        # Never pass the one-time authorization through argv or print its value.
        result = compose('run', '--rm', '--no-deps', '-T', 'migrate', 'cargo',
                         'run', '--locked', '-p', 'slook-server', '--', 'init',
                         '--allow-secret-stdout', capture=True)
        args = [line.split(': ')[-1] for line in result.stdout.strip().splitlines()[-3:]]
        args.extend([synthetic_archive(), synthetic_pdf()])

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
        page.evaluate(contract.RECORDER)
        page.evaluate(pathlib.Path(__file__).with_name('browser.js').read_text(), args)
        seen = contract.verify(page)
        seen |= multiuser.run(browser, ORIGIN, page, *args[:2])
        # Same stack and data, now with the pages in front of the API.
        compose('-f', 'compose.web.yaml', 'up', '-d', '--no-deps', 'gateway')
        ready(page)
        webapp.run(browser, ORIGIN, page)
        browser.close()
        names = {op['operationId'] for ops in contract.SPEC['paths'].values() for op in ops.values()}
        print(f'Contract: {len(seen)} of {len(names)} operations exercised. Not covered: {sorted(names - seen)}')
        if not outage_observed:
            raise RuntimeError('Missing S3 interruption test')
        print('PASS: Chrome WebAuthn, simultaneous users, messaging, RustFS outage/recovery, PDFium, synthetic embeddings, WebSocket and logout')


if __name__ == '__main__':
    try:
        run()
    finally:
        compose('down', '--volumes')
