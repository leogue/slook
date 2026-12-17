"""Check real browser traffic against openapi.json. Needs the jsonschema package."""

import json
import pathlib
import re

from jsonschema import Draft202012Validator

SPEC = json.loads((pathlib.Path(__file__).parents[1] / 'openapi.json').read_text())
# Keep every JSON exchange of the page. Synthetic accounts and content only.
RECORDER = '''() => {
    const original = window.fetch;
    window.exchanges = [];
    window.fetch = async (url, init = {}) => {
        const response = await original(url, init);
        const entry = { method: (init.method ?? 'GET').toLowerCase(), url: String(url), status: response.status,
            type: response.headers.get('Content-Type'), sent: typeof init.body === 'string' ? init.body : null };
        if (entry.type?.includes('json') && !entry.type.includes('ndjson')) entry.body = await response.clone().text();
        window.exchanges.push(entry);
        return response;
    };
}'''


def closed(node):
    """Reject undocumented response fields, although clients must ignore them."""
    if isinstance(node, list):
        return [closed(item) for item in node]
    if not isinstance(node, dict):
        return node
    node = {key: closed(value) for key, value in node.items()}
    if 'properties' in node and node.get('type') == 'object':
        node.setdefault('additionalProperties', False)
    return node


COMPONENTS = {'schemas': closed(SPEC['components']['schemas'])}
ROUTES = [(re.compile('^' + re.sub(r'\{\w+\}', '[^/]+', path) + '$'), path, operations)
          for path, operations in SPEC['paths'].items()]


def errors(schema, value):
    validator = Draft202012Validator({**closed(schema), 'components': COMPONENTS})
    return [f'{error.json_path}: {error.message}' for error in validator.iter_errors(value)]


def operation(exchange):
    path = exchange['url'].split('?')[0]
    # A literal segment wins over a parameter, as in the router.
    found = [(template.count('{'), template, operations[exchange['method']])
             for pattern, template, operations in ROUTES
             if pattern.match(path) and exchange['method'] in operations]
    assert found, f'undocumented {exchange["method"]} {path}'
    return min(found, key=lambda item: item[0])[2]


def verify(page):
    """Return the operations exercised by this page."""
    seen = set()
    for exchange in page.evaluate('() => window.exchanges'):
        described = operation(exchange)
        name, status = described['operationId'], str(exchange['status'])
        assert status in described['responses'], f'{name}: undocumented status {status}'
        response = described['responses'][status]
        if '$ref' in response:
            response = SPEC['components']['responses'][response['$ref'].split('/')[-1]]
        content = response.get('content', {})
        if exchange.get('body'):
            media = exchange['type'].split(';')[0]
            assert media in content, f'{name} {status}: {media}'
            problems = errors(content[media]['schema'], json.loads(exchange['body']))
            assert not problems, f'{name} {status}: {problems}'
        else:
            assert not any('json' in media and 'ndjson' not in media for media in content), f'{name} {status}: empty body'
        accepted = described.get('requestBody', {}).get('content', {}).get('application/json')
        if exchange['status'] < 300 and accepted and exchange['sent']:
            problems = errors(accepted['schema'], json.loads(exchange['sent']))
            assert not problems, f'{name} request: {problems}'
        seen.add(name)
    return seen


def verify_events(events):
    for event in events:
        problems = errors({'$ref': '#/components/schemas/LiveEvent'}, event)
        assert not problems, f'{event}: {problems}'
