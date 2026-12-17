import { formatDay } from './format';
import type { BubblePosition, ChatMessage } from './types';

export type TimelineItem =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'unread'; key: string }
  | {
      kind: 'group';
      key: string;
      authorId: string;
      messages: { message: ChatMessage; position: BubblePosition }[];
    };

type Options = {
  /** Messages further apart than this start a new group. */
  gapMinutes?: number;
  /** ID of the first unread message: a « Nouveaux » divider goes before it. */
  firstUnreadId?: string;
  now?: Date;
};

/**
 * Turns a chronological list into days, unread marker and runs of messages by the
 * same author, each bubble knowing its position so corners can join.
 */
export function buildTimeline(
  messages: ChatMessage[],
  { gapMinutes = 5, firstUnreadId, now }: Options = {},
): TimelineItem[] {
  const items: TimelineItem[] = [];
  let currentDay = '';
  let group: Extract<TimelineItem, { kind: 'group' }> | null = null;
  let previous: ChatMessage | null = null;

  for (const message of messages) {
    const label = formatDay(message.sentAt, now);
    const breaksDay = label !== currentDay;
    const breaksUnread = message.id === firstUnreadId;
    if (breaksDay) {
      currentDay = label;
      items.push({ kind: 'day', key: `day-${message.id}`, label });
    }
    if (breaksUnread) items.push({ kind: 'unread', key: 'unread' });

    const continues =
      group !== null &&
      previous !== null &&
      !breaksDay &&
      !breaksUnread &&
      previous.authorId === message.authorId &&
      message.sentAt.getTime() - previous.sentAt.getTime() <= gapMinutes * 60_000;

    if (continues && group) {
      group.messages.push({ message, position: 'last' });
    } else {
      group = {
        kind: 'group',
        key: `group-${message.id}`,
        authorId: message.authorId,
        messages: [],
      };
      group.messages.push({ message, position: 'single' });
      items.push(group);
    }
    previous = message;
  }

  for (const item of items) {
    if (item.kind !== 'group' || item.messages.length < 2) continue;
    item.messages.forEach((entry, index) => {
      entry.position =
        index === 0 ? 'first' : index === item.messages.length - 1 ? 'last' : 'middle';
    });
  }
  return items;
}
