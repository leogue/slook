import { type FormEvent, type ReactNode, useState } from 'react';
import { Button, Dialog, TextField } from '#ui';
import type { Member } from '../app/api';
import { useSpace } from '../app/space';
import { toast, toastError } from '../app/toast';

const ENROLLED = 'slook.enrolled-name';
const LATER = 'slook.profile-later';

/** The name typed with the code, offered once the person is in. This tab only. */
export function rememberName(name: string) {
  try {
    sessionStorage.setItem(ENROLLED, name);
  } catch {
    // A convenience only.
  }
}
function enrolledName(): string {
  try {
    return sessionStorage.getItem(ENROLLED) ?? '';
  } catch {
    return '';
  }
}

/** Shape only: nothing is sent to this address, and it never signs anyone in. */
const plausible = (email: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;

/** Directory fields expected by companies; the shown name follows until edited. */
export function ProfileForm({
  me,
  submitLabel,
  status = false,
  onDone,
  secondary,
}: {
  me: Member;
  submitLabel: string;
  status?: boolean;
  onDone?: () => void;
  secondary?: ReactNode;
}) {
  const { session } = useSpace();
  const suggested = enrolledName();
  const [first, ...rest] = suggested.split(' ');
  const [given, setGiven] = useState(me.given_name || (first ?? ''));
  const [family, setFamily] = useState(me.family_name || rest.join(' '));
  const [shown, setShown] = useState(me.display_name);
  const [shownEdited, setShownEdited] = useState(Boolean(me.given_name));
  const [email, setEmail] = useState(me.email);
  const [title, setTitle] = useState(me.title);
  const [blurb, setBlurb] = useState(me.status);
  const [busy, setBusy] = useState(false);
  const display = shownEdited ? shown : [given.trim(), family.trim()].filter(Boolean).join(' ');
  const wrongEmail = email.trim() !== '' && !plausible(email.trim());

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (wrongEmail) return;
    setBusy(true);
    try {
      await session.api.profile({
        display_name: display.trim() || me.display_name,
        given_name: given.trim(),
        family_name: family.trim(),
        email: email.trim(),
        title: title.trim(),
        ...(status ? { status: blurb.trim() } : {}),
      });
      await session.cache.invalidateQueries({ queryKey: session.key('members') });
      toast('Profil mis à jour');
      onDone?.();
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Prénom"
          value={given}
          autoComplete="given-name"
          maxLength={100}
          required
          onChange={(event) => setGiven(event.target.value)}
        />
        <TextField
          label="Nom"
          value={family}
          autoComplete="family-name"
          maxLength={100}
          required
          onChange={(event) => setFamily(event.target.value)}
        />
      </div>
      <TextField
        label="Nom affiché"
        help="Celui que voient les autres dans les conversations."
        value={display}
        maxLength={100}
        required
        onChange={(event) => {
          setShownEdited(true);
          setShown(event.target.value);
        }}
      />
      <TextField
        label="E-mail professionnel"
        help="Pour vous joindre. Il ne sert jamais à se connecter."
        type="email"
        value={email}
        autoComplete="email"
        maxLength={254}
        error={wrongEmail ? 'Saisissez une adresse comme nom@entreprise.fr.' : undefined}
        onChange={(event) => setEmail(event.target.value)}
      />
      <TextField
        label="Poste"
        value={title}
        autoComplete="organization-title"
        maxLength={100}
        onChange={(event) => setTitle(event.target.value)}
      />
      {status && (
        <TextField
          label="Statut"
          placeholder="En déplacement jusqu’à jeudi"
          value={blurb}
          maxLength={100}
          onChange={(event) => setBlurb(event.target.value)}
        />
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {secondary}
        <Button
          type="submit"
          disabled={busy || !given.trim() || !family.trim() || !display.trim() || wrongEmail}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** At the first visit: who you are, as your colleagues will see it. */
export function Onboarding() {
  const { me, name } = useSpace();
  const [later, setLater] = useState(() => {
    try {
      return sessionStorage.getItem(LATER) === '1';
    } catch {
      return false;
    }
  });
  const open = Boolean(me && !me.given_name && !later);
  const skip = () => {
    try {
      sessionStorage.setItem(LATER, '1');
    } catch {
      // A convenience only.
    }
    setLater(true);
  };
  return (
    <Dialog
      open={open}
      onClose={skip}
      title={`Bienvenue dans ${name}`}
      description="Complétez votre profil : vos collègues vous reconnaîtront plus facilement."
      size="lg"
    >
      {me && (
        <div className="mt-6">
          <ProfileForm
            key={me.id}
            me={me}
            submitLabel="Enregistrer mon profil"
            onDone={skip}
            secondary={
              <Button variant="text" onClick={skip}>
                Plus tard
              </Button>
            }
          />
        </div>
      )}
    </Dialog>
  );
}
