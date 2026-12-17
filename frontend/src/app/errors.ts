import { SlookError } from '@slook/client';

/** The person closed a confirmation: nothing to report. */
export class Cancelled extends Error {}

export const isCode = (error: unknown, code: SlookError['code']) =>
  error instanceof SlookError && error.code === code;

const messages: Partial<Record<SlookError['code'], string>> = {
  conflict: 'Cette action n’est pas possible dans l’état actuel. Actualisez, puis réessayez.',
  invalid_content: 'Le serveur a refusé ce contenu. Vérifiez sa longueur et son format.',
  invalid_request: 'Le serveur a refusé ce contenu. Vérifiez sa longueur et son format.',
  not_found: 'Cet élément n’existe plus ou vous n’y avez plus accès.',
  payload_too_large: 'Ce fichier est trop volumineux.',
  recent_authentication_required: 'Confirmez votre identité avec votre passkey, puis réessayez.',
  too_many_requests: 'Le serveur est occupé. Réessayez dans un instant.',
  unauthenticated: 'Votre session a expiré. Reconnectez-vous.',
  unavailable: 'Le serveur est indisponible. Réessayez dans un instant.',
  version_mismatch: 'Cet élément a changé entre-temps. Relisez-le, puis réessayez.',
};

export function describeError(error: unknown): string {
  if (error instanceof SlookError) {
    return messages[error.code] ?? 'Le serveur a rencontré une erreur. Réessayez dans un instant.';
  }
  if (error instanceof TypeError) return 'Connexion impossible. Vérifiez votre réseau.';
  return 'Une erreur est survenue. Réessayez.';
}
