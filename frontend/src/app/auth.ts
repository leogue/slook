import { unwrap } from '@slook/client';
import { api } from './api';
import { Cancelled, isCode } from './errors';
import { createStore } from './store';

export const passkeysSupported = () =>
  typeof PublicKeyCredential !== 'undefined' &&
  typeof PublicKeyCredential.parseRequestOptionsFromJSON === 'function';

function result(credential: Credential | null) {
  if (!(credential instanceof PublicKeyCredential)) throw new Cancelled();
  return credential.toJSON() as unknown as Record<string, unknown>;
}
/** Closing the browser's passkey window is a choice, not an error to report. */
async function ceremony(run: () => Promise<Credential | null>) {
  try {
    return result(await run());
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotAllowedError') throw new Cancelled();
    throw error;
  }
}

/** Discoverable passkey: no identifier to type. */
export async function login(): Promise<void> {
  const { publicKey } = await unwrap(api.POST('/v1/auth/login/start'));
  const credential = await ceremony(() =>
    navigator.credentials.get({
      publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(
        publicKey as unknown as PublicKeyCredentialRequestOptionsJSON,
      ),
    }),
  );
  await unwrap(api.POST('/v1/auth/login/finish', { body: credential }));
}

/**
 * First passkey with a one-time code, or one more passkey from a recent session. The label
 * names the passkey in the device's list, to tell several accounts apart.
 */
export async function registerPasskey(enrollment?: string, label?: string): Promise<void> {
  const { publicKey } = await unwrap(
    api.POST('/v1/auth/register/start', {
      body: {
        ...(enrollment ? { enrollment } : {}),
        ...(label ? { label: label.slice(0, 64) } : {}),
      },
    }),
  );
  const credential = await ceremony(() =>
    navigator.credentials.create({
      publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(
        publicKey as unknown as PublicKeyCredentialCreationOptionsJSON,
      ),
    }),
  );
  await unwrap(api.POST('/v1/auth/register/finish', { body: credential }));
}

type Confirmation = { resolve: () => void; reject: (error: unknown) => void };
/** Open while a sensitive action waits for a new passkey check. */
export const confirmation = createStore<Confirmation | null>(null);

/**
 * Sensitive actions need a passkey check of less than five minutes. Ask for it only when
 * the server says so, then run the action once more.
 */
export async function recent<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (!isCode(error, 'recent_authentication_required')) throw error;
    confirmation.get()?.reject(new Cancelled());
    await new Promise<void>((resolve, reject) => confirmation.set({ resolve, reject }));
    return action();
  }
}
