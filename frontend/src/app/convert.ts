import type { ChatAuthor, ChatMessage } from '#ui';
import type { ApiMessage, Channel, Member } from './api';
import { type Outgoing, safeFileName } from './session';

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  return letters.map((word) => [...(word ?? '?')][0]?.toLocaleUpperCase('fr')).join('');
}

export const roleLabel = (member: Pick<Member, 'role' | 'guest'>) =>
  member.guest
    ? 'Accès invité'
    : { owner: 'Propriétaire', admin: 'Administration', member: 'Membre' }[member.role];

export const kindOf = (channel: Pick<Channel, 'kind'>) =>
  channel.kind === 'public_channel'
    ? 'public'
    : channel.kind === 'private_channel'
      ? 'private'
      : 'direct';

export const isDirect = (channel: Pick<Channel, 'kind'>) => kindOf(channel) === 'direct';

export function toChatMessage(
  message: ApiMessage,
  authorOf: (id: string) => ChatAuthor,
  /** Group names, to show « @groupe » as a mention when the message notified someone. */
  handles: string[] = [],
): ChatMessage {
  return {
    id: message.id,
    authorId: message.author_id,
    // Files sent alone carry a text the cards already show.
    text:
      message.files.length && message.text === filesText(message.files.map((file) => file.name))
        ? ''
        : message.text,
    sentAt: new Date(message.created_at),
    edited: message.version > 1,
    reactions: Object.entries(message.reactions).map(([emoji, count]) => ({
      emoji,
      count,
      mine: message.reacted.includes(emoji),
    })),
    thread:
      message.thread && message.thread.reply_count > 0 && message.thread.last_reply_at
        ? {
            count: message.thread.reply_count,
            lastAt: new Date(message.thread.last_reply_at),
            authorIds: message.thread.author_ids,
          }
        : undefined,
    pinned: message.pinned,
    saved: message.saved,
    mentions: [
      ...message.mentions.map((id) => authorOf(id).name),
      ...(message.mention_channel ? [CHANNEL_MENTION] : []),
      // The server keeps who was notified, not through which group: a known group name
      // written in a message that notified people is shown as what it was.
      ...(message.mentions.length
        ? handles.filter((handle) => isWritten(message.text ?? '', handle))
        : []),
    ],
    files: [
      ...message.files.map((file) => ({
        id: file.id,
        bytes: file.bytes,
        name: file.name || undefined,
        mediaType: file.media_type,
      })),
      ...(message.attachment
        ? [
            {
              id: message.attachment.id,
              bytes: message.attachment.bytes,
              name: 'document.txt',
              mediaType: 'text/plain',
            },
          ]
        : []),
    ],
  };
}

export function outgoingToChat(entry: Outgoing, me: string): ChatMessage {
  return {
    id: entry.key,
    authorId: me,
    text:
      entry.files?.length && entry.text === filesText(entry.files.map((file) => file.name))
        ? ''
        : entry.text,
    sentAt: entry.at,
    status: entry.status === 'sent' ? 'sending' : entry.status,
    reactions: [],
    files: (entry.files ?? []).map((file, index) => ({
      id: `${entry.key}-file-${index}`,
      bytes: file.size,
      name: file.name,
    })),
  };
}

/**
 * The server requires a text: files sent alone are announced by the name of the only one,
 * or by their number.
 */
export function filesText(names: string[]): string {
  if (names.length === 1) return safeFileName(names[0] ?? '') ?? 'Fichier';
  return `${names.length} fichiers`;
}

/** Written « @canal » notifies the participants, when the owner of the channel sends it. */
export const CHANNEL_MENTION = 'canal';

/** « @name » in the text, not followed by more of a word. */
export function isWritten(text: string, name: string): boolean {
  let at = text.indexOf(`@${name}`);
  while (at >= 0) {
    if (!/[\p{L}\p{N}_-]/u.test(text.charAt(at + name.length + 1))) return true;
    at = text.indexOf(`@${name}`, at + 1);
  }
  return false;
}

/** People whose « @Name » is still written in the text, the server's limit included. */
export function mentionedIn(text: string, people: ChatAuthor[]): string[] {
  return people
    .filter((person) => {
      const at = text.indexOf(`@${person.name}`);
      return at >= 0 && !/[\p{L}\p{N}]/u.test(text.charAt(at + person.name.length + 1));
    })
    .map((person) => person.id)
    .slice(0, 20);
}

const signatures: [string, number[]][] = [
  ['png', [0x89, 0x50, 0x4e, 0x47]],
  ['jpg', [0xff, 0xd8, 0xff]],
  ['gif', [0x47, 0x49, 0x46, 0x38]],
  ['pdf', [0x25, 0x50, 0x44, 0x46]],
  ['zip', [0x50, 0x4b, 0x03, 0x04]],
];

/**
 * The server keeps bytes, not names. A message that is only a file name gives it back;
 * otherwise the extension comes from the first bytes.
 */
export async function fileName(text: string | null, content: Blob): Promise<string> {
  const name = text?.trim() ?? '';
  if (/^[^\\/:*?"<>|\n]{1,120}\.[a-z0-9]{1,8}$/i.test(name)) return name;
  const head = new Uint8Array(await content.slice(0, 8).arrayBuffer());
  const found = signatures.find(([, bytes]) => bytes.every((byte, index) => head[index] === byte));
  return `fichier-slook.${found?.[0] ?? 'bin'}`;
}
