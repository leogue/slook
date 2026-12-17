"""Local demo only: a fictional company on the stack of compose.dev.yaml.

    sh infra/dev/demo.sh seed            # people, channels, threads, reactions, directs
    sh infra/dev/demo.sh open            # one Chrome window per person, already signed in
    sh infra/dev/demo.sh open ines hugo  # only these people
    sh infra/dev/demo.sh list

Each fictional person gets a software passkey held by Chrome's virtual authenticator. Its
private key is kept in ~/.slook-demo.json (readable by you only) so that `open` can sign the
person in again. These keys open synthetic accounts of the disposable local database and
nothing else: never run this against a real deployment. Approvals are made in SQL on behalf
of the owner, who must have signed in once with their own passkey.
"""

import json
import os
import pathlib
import subprocess
import sys
import time
import uuid

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
ORIGIN = 'https://localhost:8443'
STATE = pathlib.Path.home() / '.slook-demo.json'
DOMAIN = 'nebuleuse.example'

# slug: (given name, family name, title, status)
PEOPLE = {
    'sophie': ('Sophie', 'Lambert', 'Directrice générale', ''),
    'thomas': ('Thomas', 'Moreau', 'Directeur technique', 'Focus jusqu’à 14 h'),
    'ines': ('Inès', 'Benali', 'Product manager', ''),
    'hugo': ('Hugo', 'Lefebvre', 'Développeur backend', 'De garde cette semaine'),
    'clara': ('Clara', 'Nguyen', 'Designer produit', ''),
    'mathieu': ('Mathieu', 'Roux', 'Développeur frontend', 'En télétravail'),
    'amina': ('Amina', 'Diallo', 'Responsable marketing', ''),
    'julien': ('Julien', 'Fabre', 'Commercial grands comptes', 'En rendez-vous client'),
}

# Channels: title, private, creator, members (None: everyone), messages.
# A message: (author, text, replies, reactions {emoji: [people]}, pinned). `@slug` becomes a
# mention; `@moi` mentions the owner of the local stack.
CHANNELS = [
    ('annonces', False, 'sophie', None, [
        ('sophie', 'Bienvenue sur Slook ! Ce canal sert aux annonces de toute l’équipe. '
                   'Merci de répondre dans les fils pour garder le canal lisible.',
         [], {'👋': ['thomas', 'ines', 'hugo', 'clara', 'amina']}, True),
        ('sophie', 'Point d’équipe trimestriel jeudi à 10 h en salle Andromède. '
                   'Ordre du jour : bilan du T4, feuille de route, recrutements.',
         [('ines', 'Je présente la feuille de route produit, 15 minutes max.'),
          ('thomas', 'Je prends 10 minutes pour la migration de l’infrastructure.'),
          ('julien', 'Je serai en visio depuis Lyon.')],
         {'👍': ['hugo', 'clara', 'mathieu', 'amina', 'julien']}, False),
        ('amina', 'Le nouveau site est en ligne : merci à @clara et @mathieu pour le sprint final.',
         [('clara', 'Merci à toute l’équipe pour les retours !')],
         {'🎉': ['sophie', 'thomas', 'ines', 'julien'], '🚀': ['hugo']}, False),
    ]),
    ('produit', False, 'ines', None, [
        ('ines', 'Priorités du sprint 42 : export des conversations, recherche par fichier, '
                 'et la nouvelle page d’accueil des espaces.',
         [('hugo', 'L’export est prêt côté API, il reste la pagination.'),
          ('clara', 'Les maquettes de la page d’accueil sont dans le fil du canal design.'),
          ('ines', 'Parfait, on valide tout ça à la revue de vendredi.')],
         {'👀': ['thomas', 'mathieu']}, True),
        ('julien', 'Retour client de chez Altitude : ils veulent pouvoir épingler plusieurs '
                   'messages par canal et retrouver les fichiers partagés.',
         [('ines', 'L’épinglage multiple existe déjà, je leur fais une démo.'),
          ('julien', 'Top, je cale ça mardi.')], {}, False),
        ('ines', '@moi peux-tu valider le périmètre de la version 1.4 avant vendredi ?',
         [], {}, False),
        ('mathieu', 'Petite question : on garde le mode sombre automatique par défaut ?',
         [('clara', 'Oui, il suit le système. Le choix manuel reste dans les préférences.')],
         {'👍': ['ines']}, False),
    ]),
    ('tech', False, 'thomas', ['thomas', 'hugo', 'mathieu', 'ines'], [
        ('thomas', 'Migration PostgreSQL 17 planifiée samedi de 7 h à 9 h. '
                   'Fenêtre de maintenance annoncée aux clients.',
         [('hugo', 'Les scripts de bascule sont testés sur la préproduction.'),
          ('thomas', 'Parfait. On garde un instantané avant la bascule.')],
         {'✅': ['hugo', 'mathieu']}, True),
        ('hugo', 'Alerte résolue : la file de notifications avait pris 4 minutes de retard '
                 'après le déploiement de 16 h. Cause : un index manquant.',
         [('mathieu', 'Merci ! On ajoute un test de charge sur ce cas ?'),
          ('hugo', 'Oui, ticket créé.')], {'🙏': ['thomas', 'ines']}, False),
        ('mathieu', 'Revue de code bienvenue sur la refonte du sélecteur d’emoji, '
                    'la branche est prête.', [], {'👀': ['hugo']}, False),
    ]),
    ('design', False, 'clara', None, [
        ('clara', 'Nouvelles maquettes de la page d’accueil des espaces. '
                  'Vos avis d’ici mercredi ?',
         [('ines', 'J’aime beaucoup la liste des fils suivis en haut.'),
          ('amina', 'Le ton des textes vides est parfait.'),
          ('mathieu', 'Faisable pour le sprint, je prends.')],
         {'😍': ['ines', 'amina'], '👍': ['sophie']}, False),
        ('clara', 'Rappel : les icônes viennent toutes d’Iconoir, plus d’export manuel.',
         [], {}, True),
    ]),
    ('commercial', False, 'julien', ['julien', 'amina', 'sophie', 'ines'], [
        ('julien', 'Signature confirmée avec Altitude : 120 postes à partir de janvier.',
         [('sophie', 'Excellent travail Julien !'), ('amina', 'On prépare une étude de cas ?')],
         {'🎉': ['sophie', 'amina', 'ines']}, True),
        ('amina', 'Le salon Cloud & Collaboration est confirmé pour mars, stand B12.',
         [], {'👍': ['julien']}, False),
    ]),
    ('détente', False, 'mathieu', None, [
        ('mathieu', 'Qui est partant pour un déjeuner d’équipe vendredi ? Je propose le '
                    'restaurant libanais à côté.',
         [('clara', 'Partante !'), ('hugo', 'Moi aussi.'), ('sophie', 'Je vous rejoins à 12 h 30.')],
         {'🥙': ['clara', 'hugo', 'amina', 'sophie', 'thomas']}, False),
        ('amina', 'Photo du salon : la nouvelle plante a survécu au week-end 🌱',
         [], {'😂': ['mathieu', 'julien'], '🌱': ['clara']}, False),
    ]),
    ('direction', True, 'sophie', ['sophie', 'thomas', 'ines'], [
        ('sophie', 'Budget 2027 : premier jet partagé. Merci de relire avant le comité de lundi.',
         [('thomas', 'Je regarde les lignes infrastructure ce soir.'),
          ('ines', 'Ok pour moi côté produit.')], {}, True),
    ]),
]

DIRECTS = [
    ('sophie', ['Bonjour ! Tu pourras jeter un œil au budget 2027 avant lundi ?',
                'Pas d’urgence, mais j’aimerais ton avis sur les recrutements.']),
    ('hugo', ['Salut, la migration de samedi te convient ? J’ai besoin de ton feu vert.']),
    ('clara', ['Je t’ai mis en relecture des maquettes dans le canal design 🙂']),
]


def compose(*args, capture=True, stdin=None):
    return subprocess.run(['docker', 'compose', '-f', 'compose.dev.yaml', *args], cwd=ROOT,
                          check=True, text=True, capture_output=capture, input=stdin)


def sql(query, **params):
    args = ['exec', '-T', 'postgres', 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1',
            '-U', 'postgres', '-d', 'slook_local']
    for key, value in params.items():
        args += ['-v', f'{key}={value}']
    return compose(*args, stdin=query).stdout.strip()


def owner():
    row = sql("""SELECT o.org_id||' '||o.default_workspace_id||' '||p.account_id||' '||p.id
        FROM slook.organization o JOIN slook.principal p ON p.org_id=o.org_id AND p.org_role='owner'
        JOIN identity.account a ON a.id=p.account_id WHERE a.last_authenticated_at IS NOT NULL
        ORDER BY o.org_id LIMIT 1""")
    if not row:
        sys.exit('Créez d’abord le propriétaire (init) et connectez-vous une fois.')
    org, workspace, account, principal = row.split()
    return {'org': org, 'workspace': workspace, 'account': account, 'principal': principal}


def load():
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def save(state):
    STATE.touch(mode=0o600)
    os.chmod(STATE, 0o600)
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=2))


def authenticator(context, page, credential=None):
    cdp = context.new_cdp_session(page)
    cdp.send('WebAuthn.enable')
    found = cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {
        'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True,
        'hasUserVerification': True, 'isUserVerified': True,
        'automaticPresenceSimulation': True,
    }})
    if credential:
        # A counter below the last one seen looks like a cloned key to the server. Moving it
        # forward covers a run interrupted before the new value was saved.
        credential = {**credential, 'signCount': credential.get('signCount', 0) + 100}
        cdp.send('WebAuthn.addCredential', {'authenticatorId': found['authenticatorId'],
                                            'credential': credential})
    return cdp, found['authenticatorId']


def credential(cdp, authenticator_id):
    (found,) = cdp.send('WebAuthn.getCredentials', {'authenticatorId': authenticator_id})['credentials']
    return found


CALL = """async ([method, path, body, expected]) => {
    const response = await fetch(path, { method, body: body === null ? undefined : JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() } });
    const text = await response.text();
    if (response.status !== expected) throw Error(`${method} ${path}: ${response.status} ${text}`);
    return text ? JSON.parse(text) : null;
}"""

ENROLL = """async ([code, label]) => {
    const post = async (path, body, expected) => {
        const response = await fetch('/v1/auth/' + path, { method: 'POST', body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' } });
        if (response.status !== expected) throw Error(path + ': ' + response.status);
        return response.status === 204 ? null : response.json();
    };
    if (code) {
        const { publicKey } = await post('register/start', { enrollment: code, label }, 200);
        const key = await navigator.credentials.create({
            publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(publicKey) });
        await post('register/finish', key.toJSON(), 201);
    }
    const { publicKey } = await post('login/start', {}, 200);
    const key = await navigator.credentials.get({
        publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(publicKey) });
    await post('login/finish', key.toJSON(), 204);
    return (await (await fetch('/v1/me')).json()).account_id;
}"""


class Person:
    def __init__(self, page, base):
        self.page, self.base = page, base

    def call(self, method, path, body=None, expected=200):
        return self.page.evaluate(CALL, [method, self.base + path, body, expected])


def provision(space, name):
    out = compose('run', '--rm', '--no-deps', '-T', '-e', f'SLOOK_ORG_ID={space["org"]}',
                  '-e', f'SLOOK_WORKSPACE_ID={space["workspace"]}', '-e', f'SLOOK_MEMBER_NAME={name}',
                  'migrate', 'cargo', 'run', '-q', '--locked', '-p', 'slook-server', '--',
                  'provision', '--allow-secret-stdout').stdout
    found = {}
    for line in out.splitlines():
        if line.startswith('Pending principal: '):
            found['principal'] = line.split(': ', 1)[1].strip()
        elif line.startswith('First key authorization'):
            found['code'] = line.rsplit(': ', 1)[1].strip()
    if set(found) != {'principal', 'code'}:
        raise RuntimeError(f'provision failed for {name}')
    return found['principal'], found['code']


APPROVE = """BEGIN;
SELECT set_config('slook.org_id', :'o', true), set_config('slook.account_id', :'owner', true);
SELECT slook.manage_member(:'o', :'w', :'pid', :'aid');
COMMIT;"""


def seed():
    space = owner()
    state = load()
    if state.get('org') not in (None, space['org']):
        sys.exit(f'{STATE} décrit une autre base. Supprimez-le d’abord (base locale réinitialisée).')
    if state.get('done'):
        sys.exit('L’entreprise de démonstration existe déjà. Utilisez « open ».')
    # After an interruption, people already created sign in again and the rest resumes.
    state = {'org': space['org'], 'workspace': space['workspace'],
             'people': state.get('people', {})}
    base = f'/v1/organizations/{space["org"]}/workspaces/{space["workspace"]}'
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        people = {}
        for slug, (given, family, title, status) in PEOPLE.items():
            name = f'{given} {family}'
            context = browser.new_context(ignore_https_errors=True)
            page = context.new_page()
            page.goto(ORIGIN)
            if slug in state['people']:
                known = state['people'][slug]
                cdp, found = authenticator(context, page, known['credential'])
                page.evaluate(ENROLL, [None, None])
                known['credential'] = credential(cdp, found)
                save(state)
                people[slug] = (Person(page, base), known['principal'])
                continue
            principal, code = provision(space, name)
            cdp, found = authenticator(context, page)
            account = page.evaluate(ENROLL, [code, f'{name} · Slook démo'])
            sql(APPROVE, o=space['org'], w=space['workspace'], owner=space['account'],
                pid=principal, aid=account)
            person = Person(page, base)
            email = f'{given}.{family}@{DOMAIN}'.lower().replace('è', 'e').replace('é', 'e')
            person.call('PATCH', '/profile', {'display_name': name, 'given_name': given,
                                              'family_name': family, 'email': email,
                                              'title': title, 'status': status}, 204)
            people[slug] = (person, principal)
            state['people'][slug] = {'name': name, 'principal': principal,
                                     'credential': credential(cdp, found)}
            save(state)
            print(f'Ajouté : {name}, {title}')

        ids = {slug: principal for slug, (_, principal) in people.items()}
        ids['moi'] = space['principal']

        labels = {slug: person['name'] for slug, person in state['people'].items()}
        labels['moi'] = sql("SELECT display_name FROM slook.principal WHERE id=:'p'",
                            p=space['principal'])

        def text_and_mentions(text):
            mentions = []
            for slug, principal in ids.items():
                if '@' + slug in text:
                    text = text.replace('@' + slug, '@' + labels[slug])
                    mentions.append(principal)
            return text, mentions

        def post(author, channel, text, thread=None):
            text, mentions = text_and_mentions(text)
            body = {'text': text, **({'thread_id': thread} if thread else {}),
                    **({'mentions': mentions} if mentions else {})}
            return people[author][0].call('POST', f'/channels/{channel}/messages', body, 201)

        existing = {c['title']: c['id'] for creator in {c[2] for c in CHANNELS}
                    for c in people[creator][0].call('GET', '/channels')['items']}
        for title, private, creator, members, messages in CHANNELS:
            channel = existing.get(title) or people[creator][0].call(
                'POST', '/channels', {'title': title, 'private': private}, 201)['id']
            already = {}
            if title in existing:
                for item in people[creator][0].call(
                        'GET', f'/channels/{channel}/messages?roots=true')['items']:
                    already[item['text']] = item
            for slug in members or PEOPLE:
                if slug == creator:
                    continue
                if private:
                    people[creator][0].call('PUT', f'/channels/{channel}/members/{ids[slug]}',
                                            None, 204)
                else:
                    people[slug][0].call('POST', f'/channels/{channel}/join', None, 204)
            # The owner of the stack is in every channel, private ones included.
            people[creator][0].call('PUT', f'/channels/{channel}/members/{space["principal"]}',
                                    None, 204)
            for author, text, replies, reactions, pinned in messages:
                found = already.get(text_and_mentions(text)[0])
                if found and ((found.get('thread') or {}).get('reply_count') or not replies):
                    continue
                root = found or post(author, channel, text)
                if replies and 'thread_id' not in root:
                    root = people[author][0].call('GET', f'/channels/{channel}/messages/{root["id"]}')
                for who, answer in replies:
                    post(who, channel, answer, root['thread_id'])
                for emoji, who in reactions.items():
                    for slug in who:
                        people[slug][0].call(
                            'PUT', f'/channels/{channel}/messages/{root["id"]}/reactions/{emoji}',
                            None, 204)
                if pinned:
                    people[author][0].call('PUT', f'/channels/{channel}/messages/{root["id"]}/pin',
                                           None, 204)
            print(f'Canal : #{title}')

        for author, texts in DIRECTS:
            direct = people[author][0].call('POST', '/directs',
                                            {'principals': [space['principal']]})['id']
            for text in texts:
                post(author, direct, text)
        direct = people['ines'][0].call('POST', '/directs',
                                        {'principals': [ids['hugo'], ids['clara']]})['id']
        post('ines', direct, 'On se cale 15 minutes demain pour la page d’accueil ?')
        post('clara', direct, 'Oui, 10 h ?')
        post('hugo', direct, 'Parfait pour moi.')
        print('Messages directs envoyés.')
        browser.close()
    state['done'] = True
    save(state)
    print(f'Prêt. Comptes et clés de démonstration : {STATE}')
    print('Ouvrir des fenêtres connectées : sh infra/dev/demo.sh open')


def open_windows(slugs):
    state = load()
    if not state.get('people'):
        sys.exit('Lancez d’abord : sh infra/dev/demo.sh seed')
    if state['org'] != owner()['org']:
        sys.exit(f'{STATE} décrit une autre base locale. Supprimez-le puis relancez seed.')
    chosen = slugs or list(state['people'])
    unknown = [slug for slug in chosen if slug not in state['people']]
    if unknown:
        sys.exit(f'Inconnu : {", ".join(unknown)}. Choix : {", ".join(state["people"])}')
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=False,
                                             args=['--window-size=1280,860'])
        pages = []
        for slug in chosen:
            person = state['people'][slug]
            context = browser.new_context(ignore_https_errors=True, no_viewport=True)
            page = context.new_page()
            page.goto(ORIGIN + '/login')
            cdp, found = authenticator(context, page, person['credential'])
            page.get_by_role('button', name='Se connecter avec une passkey').click()
            page.get_by_role('navigation', name='Conversations').wait_for(timeout=20000)
            # The signature counter moved: keep it for the next time.
            person['credential'] = credential(cdp, found)
            save(state)
            page.evaluate('name => { document.title = name + " · Slook"; }', person['name'])
            pages.append(page)
            print(f'Connecté : {person["name"]}')
        print('Une fenêtre par personne. Fermez-les toutes, ou Ctrl+C, pour terminer.')
        try:
            while any(not page.is_closed() for page in pages):
                time.sleep(1)
        except KeyboardInterrupt:
            pass
        browser.close()


def main():
    command, *rest = sys.argv[1:] or ['help']
    if command == 'seed':
        seed()
    elif command == 'open':
        open_windows(rest)
    elif command == 'list':
        for slug, person in load().get('people', {}).items():
            print(f'{slug:8} {person["name"]}')
    else:
        print(__doc__)


if __name__ == '__main__':
    main()
