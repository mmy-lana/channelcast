export type UUID = string;
export type IsoDateString = string;

export interface Profile {
  id: UUID;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  statusMessage: string;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface Channel {
  id: UUID;
  slug: string;
  name: string;
  description: string;
  topic: string;
  isArchived: boolean;
  createdBy: UUID | null;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface ReplySnapshot {
  id: UUID;
  content: string;
  authorUsername: string;
  authorDisplayName: string;
}

export interface ReactionAggregated {
  code: string;
  count: number;
  hasReacted: boolean;
  userIds: UUID[];
}

export interface Message {
  id: UUID;
  clientNonce: string;
  channelId: UUID;
  userId: UUID;
  content: string;
  replyToId: UUID | null;
  replySnapshot: ReplySnapshot | null;
  isEdited: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
  author: Profile;
  reactions: ReactionAggregated[];
  syncStatus?: 'pending' | 'synced' | 'failed';
}

export interface PresencePayload {
  userId: UUID;
  displayName: string;
  avatarUrl: string | null;
  status: 'online' | 'idle' | 'offline';
  onlineAt: string;
}

export interface TypingBroadcastPayload {
  userId: UUID;
  displayName: string;
  isTyping: boolean;
}
