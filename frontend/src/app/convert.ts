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
): ChatMessage {
  return {
    id: message.id,
    authorId: message.author_id,
    // A file sent alone carries its name as text: the card already shows it.
    text: message.file?.name && message.text === message.file.name ? '' : message.text,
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
    mentions: message.mentions.map((id) => authorOf(id).name),
    files: [
      ...(message.file
        ? [
            {
              id: message.file.id,
              bytes: message.file.bytes,
              name: message.file.name || undefined,
              mediaType: message.file.media_type,
            },
          ]
        : []),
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
    text: entry.file && entry.text === safeFileName(entry.file.name) ? '' : entry.text,
    sentAt: entry.at,
    status: entry.status === 'sent' ? 'sending' : entry.status,
    reactions: [],
    files: entry.file
      ? [{ id: `${entry.key}-file`, bytes: entry.file.size, name: entry.file.name }]
      : [],
  };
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
