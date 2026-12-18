"""The real web client, driven as people use it. Called by browser.py on its disposable stack.

Only what is on screen counts here: no call to the API, no access to the client's state.
"""

import base64
import re

from playwright.sync_api import expect

import multiuser

HTML = '<img src=x onerror=alert(1)> **texte**'


def open_page(context, origin, problems):
    page = context.new_page()
    multiuser.authenticator(context, page)
    page.on('pageerror', lambda error: problems.append(f'exception: {error}'))
    page.on('console', lambda message: problems.append(message.text)
            if 'Content Security Policy' in message.text else None)
    page.on('dialog', lambda dialog: (problems.append('native dialog'), dialog.dismiss()))
    page.goto(origin)
    return page


def button(page, name, **options):
    return page.get_by_role('button', name=name, **options)


def enroll(page, code, name):
    button(page, 'J’ai un code d’invitation').click()
    page.get_by_label('Prénom et nom').fill(name)
    page.get_by_label('Code d’invitation').fill(code)
    button(page, 'Créer ma passkey').click()
    expect(page.get_by_text('Votre passkey est créée')).to_be_visible()


def sign_in(page):
    button(page, 'Se connecter avec une passkey').click()


def complete_profile(page, email, title):
    """The first visit asks for the directory fields; the names come from the enrollment."""
    welcome = page.get_by_role('dialog', name=re.compile('Bienvenue'))
    expect(welcome).to_be_visible()
    if not welcome.get_by_label('Prénom').input_value():
        welcome.get_by_label('Prénom').fill('Camille')
        welcome.get_by_label('Nom', exact=True).fill('Durand')
    welcome.get_by_label('E-mail professionnel').fill('nom@exemple')
    expect(welcome.get_by_text('Saisissez une adresse')).to_be_visible()
    welcome.get_by_label('E-mail professionnel').fill(email)
    welcome.get_by_label('Poste').fill(title)
    button(welcome, 'Enregistrer mon profil').click()
    expect(welcome).to_be_hidden()


def account_menu(page):
    return page.get_by_role('navigation', name='Conversations').locator('[aria-haspopup=menu]').last


def composer(page, name):
    return page.get_by_role('textbox', name=name)


def say(page, where, text):
    composer(page, where).fill(text)
    composer(page, where).press('Enter')


DROP = '''async ([selector, name, type, b64]) => {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const data = new DataTransfer();
  data.items.add(new File([bytes], name, { type }));
  const target = document.querySelector(selector);
  for (const kind of ['dragenter', 'dragover', 'drop'])
    target.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data }));
}'''


def message(page, text):
    """The row of a message, found by its text."""
    return page.locator('[id^="message-"]').filter(has_text=text).last


def action(page, row, name):
    row.hover()
    row.get_by_role('button', name=name).click()


def confirm_identity(page):
    """Only when the server asks: the last passkey check can be recent enough."""
    prompt = button(page, 'Utiliser ma passkey')
    if prompt.is_visible():
        prompt.click()


def run(browser, origin, owner, code=None, shots=None, storage=True):
    """`owner` holds the first passkey; with `code`, creates it through the interface."""
    expect.set_options(timeout=15000)
    problems = []

    def shot(page, name):
        if shots:
            page.wait_for_timeout(500)
            page.screenshot(path=f'{shots}/{name}.png')

    owner.on('pageerror', lambda error: problems.append(f'exception: {error}'))
    owner.on('console', lambda item: problems.append(item.text)
             if 'Content Security Policy' in item.text else None)

    # Sign-in is the only door, and it comes back to the workspace.
    owner.context.clear_cookies()
    owner.goto(origin)
    expect(owner).to_have_url(re.compile('/login'))
    shot(owner, '01-login')
    if code:
        enroll(owner, code, 'Camille Durand')
    sign_in(owner)
    expect(owner.get_by_role('navigation', name='Conversations')).to_be_visible()
    complete_profile(owner, 'camille.durand@example.org', 'Direction')
    expect(button(owner, re.compile('^Espace :'))).to_be_visible()

    # A channel and its first messages.
    button(owner, 'Ajouter un canal').click()
    owner.get_by_role('dialog').get_by_role('button', name='Créer', exact=True).click()
    owner.get_by_label('Nom du canal').fill('orion')
    button(owner, 'Créer le canal').click()
    room = 'Message dans #orion'
    expect(owner.get_by_role('heading', name='# orion')).to_be_visible()
    expect(owner.get_by_text('Aucun message', exact=True)).to_be_visible()
    say(owner, room, 'Bienvenue, voir https://example.org/plan.')
    say(owner, room, HTML)
    expect(message(owner, HTML)).to_be_visible()
    link = owner.get_by_role('link', name='https://example.org/plan')
    expect(link).to_have_attribute('href', 'https://example.org/plan')
    expect(link).to_have_attribute('rel', 'noopener noreferrer')

    # Invite someone. Their passkey opens nothing until the owner approves this account.
    context = browser.new_context(ignore_https_errors=True, accept_downloads=True)
    nora = open_page(context, origin, problems)
    account_menu(owner).click()
    owner.get_by_role('menuitem', name='Équipe').click()
    owner.get_by_role('main').get_by_label('Nom affiché').fill('Nora Petit')
    button(owner, 'Créer l’invitation').click()
    secret = owner.get_by_test_id('enrollment')
    secret.or_(button(owner, 'Utiliser ma passkey')).first.wait_for()
    confirm_identity(owner)
    enroll(nora, secret.inner_text(), 'Nora Petit')
    button(owner, 'Fermer').click()
    sign_in(nora)
    expect(nora.get_by_role('heading', name='En attente d’approbation')).to_be_visible()
    account = nora.locator('code')
    expect(account).to_have_text(re.compile('^[0-9a-f-]{36}$'))
    shot(nora, '02-waiting')
    owner.reload()
    button(owner, 'Approuver').click()
    owner.get_by_label('Identifiant de compte').fill(account.inner_text())
    button(owner, 'Ouvrir l’accès').click()
    opened = owner.get_by_text('Accès ouvert pour Nora Petit')
    opened.or_(button(owner, 'Utiliser ma passkey')).first.wait_for()
    confirm_identity(owner)
    expect(opened).to_be_visible()
    shot(owner, '03-team')
    button(nora, 'Vérifier mon accès').click()

    # Join the channel: earlier messages are there, as text.
    expect(nora.get_by_role('navigation', name='Conversations')).to_be_visible()
    complete_profile(nora, 'Nora.Petit@example.org', 'Ingénieure')
    button(nora, 'Ajouter un canal').click()
    button(nora, 'Rejoindre orion').click()
    expect(message(nora, HTML)).to_be_visible()
    expect(nora.locator('[id^="message-"] img[src="x"]')).to_have_count(0)

    # Two people at once: typing, live delivery, mention, notification.
    button(owner, 'Revenir aux conversations').click()
    expect(owner.get_by_role('heading', name='# orion')).to_be_visible()
    composer(nora, room).press_sequentially('Bonjour ')
    expect(owner.get_by_text('Nora Petit écrit…')).to_be_visible()
    name = account_menu(owner).locator('.text-label').first.inner_text()
    composer(nora, room).press_sequentially('@' + name[:3])
    nora.get_by_role('option', name=name).first.click()
    composer(nora, room).press_sequentially('le plan est prêt')
    composer(nora, room).press('Enter')
    received = message(owner, 'le plan est prêt')
    expect(received).to_contain_text('@' + name)
    expect(owner.get_by_text('Nora Petit écrit…')).to_have_count(0)

    # Reaction, pin, edit, seen by the other person without reloading.
    action(owner, received, 'Ajouter une réaction')
    owner.get_by_label('Rechercher un emoji').fill('fusée')
    owner.get_by_role('button', name='fusée', exact=True).wait_for()
    owner.keyboard.press('Enter')
    theirs = message(nora, 'le plan est prêt')
    expect(theirs).to_contain_text('🚀')
    action(owner, received, 'Plus d’actions')
    owner.get_by_role('menuitem', name='Épingler').click()
    expect(button(nora, 'Messages épinglés : 1')).to_be_visible()
    action(nora, theirs, 'Plus d’actions')
    nora.get_by_role('menuitem', name='Modifier').click()
    nora.get_by_label('Modifier le message').fill(f'@{name} le plan est validé')
    nora.keyboard.press('Enter')
    received = message(owner, 'le plan est validé')
    expect(received).to_contain_text('modifié')
    # Only the author reads the earlier versions.
    expect(button(owner, '(modifié)')).to_have_count(0)
    button(nora, '(modifié)').click()
    history = nora.get_by_role('dialog', name='Historique des modifications')
    expect(history).to_contain_text('le plan est prêt')
    nora.keyboard.press('Escape')

    # The owner names a manager from the member list, then takes the role back.
    def manage(item, done):
        if not owner.get_by_role('dialog', name='Membres de #orion').is_visible():
            button(owner, re.compile('^Membres')).click()
        manager = button(owner, 'Gérer Nora Petit')
        manager.scroll_into_view_if_needed()
        owner.wait_for_timeout(300)
        manager.click()
        owner.get_by_role('menuitem', name=re.compile(item)).click()
        toast = owner.get_by_text(done)
        toast.or_(button(owner, 'Utiliser ma passkey')).first.wait_for()
        confirm_identity(owner)
        expect(toast).to_be_visible()

    manage('^Nommer gestionnaire', 'Nora Petit gère maintenant le canal')
    members = owner.get_by_role('dialog', name='Membres de #orion')
    expect(members.get_by_role('button', name=re.compile('Nora Petit.*Gestion du canal'))).to_be_visible()
    manage('^Retirer le rôle de gestionnaire', 'Nora Petit n’est plus gestionnaire')
    expect(members.get_by_text('Gestion du canal')).to_have_count(0)
    owner.keyboard.press('Escape')

    # Thread and its live summary.
    action(owner, received, 'Répondre dans le fil')
    thread = owner.get_by_role('complementary', name='Fil de discussion')
    expect(thread).to_be_visible()
    say(owner, 'Répondre dans le fil', 'Merci Nora')
    expect(thread.get_by_text('Merci Nora')).to_be_visible()
    summary = button(nora, re.compile('1 réponse'))
    expect(summary).to_be_visible()
    summary.click()
    expect(nora.get_by_role('complementary').get_by_text('Merci Nora')).to_be_visible()
    shot(owner, '04-thread')
    button(owner, 'Fermer le fil').click()

    # A file, sent without a word, comes back identical under its name.
    content = bytes(range(256)) * 8
    nora.get_by_label('Fichier à joindre').first.set_input_files(
        {'name': 'mesures.bin', 'mimeType': 'application/octet-stream', 'buffer': content})
    button(nora, 'Envoyer').first.click()
    shared = message(owner, 'mesures.bin')
    expect(shared).to_be_visible()
    button_ = shared.get_by_role('button', name=re.compile('^Télécharger mesures.bin, Fichier'))
    if storage:
        with owner.expect_download() as download:
            button_.click()
        assert download.value.suggested_filename == 'mesures.bin', download.value.suggested_filename
        with open(download.value.path(), 'rb') as file:
            assert file.read() == content
        # A PDF dropped on the conversation: its kind comes from the bytes, and the first
        # page is rendered by the isolated service when the stack runs it.
        from browser import synthetic_pdf  # browser.py imports this module first

        nora.evaluate(DROP, ['main', 'Plan T4.pdf', 'application/pdf', synthetic_pdf()])
        expect(button(nora, 'Retirer Plan T4.pdf')).to_be_visible()
        composer(nora, room).press('Enter')
        card = message(owner, 'Plan T4.pdf')
        opener = card.get_by_role('button', name=re.compile('^Ouvrir Plan T4.pdf, PDF'))
        expect(opener).to_be_visible()
        expect(card.locator('img')).to_have_count(1, timeout=20000)
        # A click opens the viewer instead of downloading: each page is rendered on demand.
        opener.click()
        viewer = owner.get_by_role('dialog', name='Plan T4.pdf')
        # Pages follow each other: the reader scrolls through them.
        expect(viewer.get_by_text('2 pages')).to_be_visible(timeout=20000)
        expect(viewer.get_by_role('img', name='Plan T4.pdf, page 1')).to_be_visible()
        page2 = viewer.get_by_role('img', name='Plan T4.pdf, page 2')
        page2.scroll_into_view_if_needed(timeout=20000)
        expect(page2).to_be_visible()
        expect(viewer.get_by_text('2 / 2')).to_be_visible()
        owner.keyboard.press('Escape')
        expect(viewer).to_be_hidden()
        # The same bytes under a misleading name are not shown as a PDF.
        nora.evaluate(DROP, ['main', 'faux.pdf', 'application/pdf', base64.b64encode(b'MZ\x90\x00 not a pdf').decode()])
        composer(nora, room).press('Enter')
        fake = message(owner, 'faux.pdf')
        expect(fake.get_by_role('button', name=re.compile('^Télécharger faux.pdf, Fichier'))).to_be_visible()
        expect(fake.locator('img')).to_have_count(0)
        # Several files in one message, each with its own card, in the order chosen.
        nora.get_by_label('Fichier à joindre').first.set_input_files([
            {'name': 'notes-a.txt', 'mimeType': 'text/plain', 'buffer': b'premier'},
            {'name': 'notes-b.txt', 'mimeType': 'text/plain', 'buffer': b'second'},
        ])
        expect(button(nora, 'Retirer notes-a.txt')).to_be_visible()
        expect(button(nora, 'Retirer notes-b.txt')).to_be_visible()
        button(nora, 'Envoyer').first.click()
        both = message(owner, 'notes-b.txt')
        cards = both.get_by_role('button', name=re.compile('^Télécharger notes-'))
        expect(cards).to_have_count(2)
        expect(cards.first).to_have_accessible_name(re.compile('^Télécharger notes-a.txt'))
        with owner.expect_download() as download:
            cards.last.click()
        assert download.value.suggested_filename == 'notes-b.txt', download.value.suggested_filename
        with open(download.value.path(), 'rb') as file:
            assert file.read() == b'second'
        shot(owner, '05-files')

    # What was being written follows the person to another page.
    composer(owner, room).fill('Brouillon en cours')
    owner.wait_for_timeout(1200)
    owner.reload()
    expect(composer(owner, room)).to_have_value('Brouillon en cours')
    composer(owner, room).fill('')

    # A long conversation: the other page follows live, a new one loads it on demand.
    for number in range(105):
        say(nora, room, f'Relevé {number}')
    expect(message(owner, 'Relevé 104')).to_be_in_viewport(timeout=30000)
    expect(owner.get_by_text(re.compile('^Relevé [0-9]+$'))).to_have_count(105)
    owner.reload()
    expect(message(owner, 'Relevé 104')).to_be_in_viewport()
    expect(message(owner, 'le plan est validé')).to_have_count(0)

    # Search, then back to a message that is not loaded yet.
    owner.keyboard.press('ControlOrMeta+k')
    owner.keyboard.type('validé')
    owner.keyboard.press('Enter')
    results = owner.get_by_role('main', name='Recherche')
    found = results.get_by_role('button', name=re.compile('validé'))
    expect(found).to_be_visible()
    expect(found.locator('mark')).to_have_text('validé')
    shot(owner, '05-search')
    found.click()
    expect(message(owner, 'le plan est validé')).to_be_in_viewport()
    # From the conversation's magnifier: the same box, limited to this channel.
    button(owner, 'Rechercher dans ce canal').click()
    box = owner.get_by_role('dialog', name='Rechercher')
    expect(box.get_by_role('button', name=re.compile('Retirer le filtre'))).to_be_visible()
    owner.keyboard.type('validé')
    owner.keyboard.press('Enter')
    expect(results.get_by_role('button', name=re.compile('^Dans #'))).to_be_visible()
    expect(results.get_by_role('button', name=re.compile('validé'))).to_be_visible()
    results.get_by_role('button', name=re.compile('validé')).click()
    expect(message(owner, 'le plan est validé')).to_be_in_viewport()

    # Unread count, then the private conversation itself.
    button(nora, 'Nouveau message').click()
    nora.get_by_role('checkbox', name=re.compile(re.escape(name))).check()
    button(nora, 'Écrire', exact=True).click()
    expect(nora.get_by_role('heading', level=1, name=name)).to_be_visible()
    say(nora, f'Message dans {name}', 'Un mot en privé')
    incoming = owner.get_by_role('navigation').get_by_role('button', name=re.compile('Nora Petit'))
    expect(incoming).to_contain_text('1')
    inbox = owner.get_by_role('navigation').get_by_role('button', name=re.compile('Notifications'))
    inbox.click()
    row = owner.get_by_role('main', name='Notifications').get_by_role(
        'button', name=re.compile('Un mot en privé'))
    expect(row).to_contain_text('vous a écrit')
    row.click()
    expect(message(owner, 'Un mot en privé')).to_be_visible()
    expect(incoming).not_to_contain_text('1')

    # Forward: a reference with a note, never a copy.
    action(owner, message(owner, 'Un mot en privé'), 'Transférer le message')
    owner.get_by_role('dialog').get_by_text('orion').first.click()
    owner.get_by_placeholder('Dites pourquoi vous le transférez').fill('À lire')
    button(owner, 'Transférer', exact=True).click()
    button(nora, 'orion').first.click()
    forwarded = message(nora, 'À lire')
    expect(forwarded).to_contain_text('Un mot en privé')

    # Settings: a new status reaches the others.
    account_menu(nora).click()
    nora.get_by_role('menuitem', name='Réglages').click()
    nora.get_by_role('main').get_by_label('Statut').fill('En réunion')
    button(nora.get_by_role('main'), 'Enregistrer', exact=True).click()
    expect(nora.get_by_text('Profil mis à jour')).to_be_visible()
    shot(nora, '06-settings')
    message(owner, 'Un mot en privé').get_by_role('button', name=re.compile('Nora Petit')).first.click()
    card = owner.get_by_role('complementary', name='Profil de Nora Petit')
    expect(card).to_contain_text('En réunion')
    expect(card).to_contain_text('Ingénieure')
    expect(card.get_by_role('link', name='nora.petit@example.org')).to_have_attribute(
        'href', 'mailto:nora.petit@example.org')

    # Small screen: the list, then a conversation over it.
    owner.set_viewport_size({'width': 390, 'height': 780})
    shot(owner, '07-mobile')
    button(owner, 'Fermer le profil').click()
    button(owner, 'Revenir aux conversations').click()
    owner.get_by_role('navigation', name='Conversations').get_by_role('button', name=re.compile('orion')).click()
    expect(composer(owner, room)).to_be_visible()
    shot(owner, '08-mobile-channel')
    owner.set_viewport_size({'width': 1280, 'height': 720})

    # Removing someone closes their open page at once.
    account_menu(owner).click()
    owner.get_by_role('menuitem', name='Équipe').click()
    button(owner, 'Gérer Nora Petit').click()
    owner.get_by_role('menuitem', name='Retirer de l’espace…').click()
    button(owner, 'Retirer', exact=True).click()
    removed = owner.get_by_text('Nora Petit n’a plus accès')
    removed.or_(button(owner, 'Utiliser ma passkey')).first.wait_for()
    confirm_identity(owner)
    expect(removed).to_be_visible()
    expect(nora.get_by_role('heading', name='En attente d’approbation')).to_be_visible()

    # Signing out leaves nothing behind.
    account_menu(owner).click()
    owner.get_by_role('menuitem', name='Se déconnecter').click()
    expect(owner).to_have_url(re.compile('/login'))
    owner.goto(origin)
    expect(owner).to_have_url(re.compile('/login'))

    context.close()
    assert not problems, problems
    print('PASS: web client, two people, from invitation to removal' + ('' if storage else ' (files skipped)'))
