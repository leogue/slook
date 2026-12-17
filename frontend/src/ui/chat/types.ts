export type ChatAuthor = {
  id: string;
  name: string;
  kind: 'person' | 'agent';
  /** Shown in the avatar when there is no picture. */
  initials: string;
  /** Role in the workspace, e.g. « Administratrice ». */
  role?: string;
  /** Picture, as a data URL. */
  avatar?: string;
  /** Connected right now; absent when offline or hidden. */
  presence?: 'active' | 'away';
  /** Short text the person wrote about what they are doing. */
  status?: string;
  /** First and last name, when different from the name shown. */
  fullName?: string;
  /** Professional address, to reach the person; never a login. */
  email?: string;
  /** Job title. */
  title?: string;
};

export type ChatReaction = {
  emoji: string;
  count: number;
  /** The current user reacted with this emoji. */
  mine: boolean;
};

export type ChatThread = {
  count: number;
  lastAt: Date;
  /** Authors of the replies, most recent first. */
  authorIds: string[];
};

export type ChatMessage = {
  id: string;
  authorId: string;
  /** `null` once deleted: the message keeps its place and its thread. */
  text: string | null;
  sentAt: Date;
  edited?: boolean;
  /** Local state before the server confirms the post. */
  status?: 'sending' | 'failed';
  reactions: ChatReaction[];
  thread?: ChatThread;
  /** A copy of another message, shown quoted under this one's own text. */
  forwarded?: ChatForward;
  /** Author ID of whoever pinned the message to its conversation. */
  pinnedBy?: string;
  /** Pinned, when the server does not say by whom. */
  pinned?: boolean;
  /** In the current user's private list. */
  saved?: boolean;
  /** Names written as « @Name » that really notified someone. */
  mentions?: string[];
  files?: ChatFile[];
};

export type ChatFile = {
  id: string;
  bytes: number;
  /** Name given at upload; absent for older files. */
  name?: string;
  /** Type the server read from the bytes. */
  mediaType?: string;
};

export type ChatForward = {
  authorId: string;
  /** Where it was first posted, e.g. « #produit » or « Alice Martin ». */
  source: string;
  text: string;
  sentAt: Date;
};

/** Where a bubble sits in a run of messages from the same author. */
export type BubblePosition = 'single' | 'first' | 'middle' | 'last';
