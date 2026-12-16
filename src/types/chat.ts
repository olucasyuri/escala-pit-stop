import type { HogwartsHouse } from "@/lib/hogwartsTheme";

export type ChatCategory =
  | "geral"
  | "direcionamento"
  | "conhecimento"
  | "operacao"
  | "urgente";

export interface ChatReplyPreview {
  id: string;
  senderName: string;
  body: string;
  hasImage: boolean;
}

export interface ChatMessage {
  id: string;
  channelKey: string;
  senderUsername: string;
  senderName: string;
  senderHouse: HogwartsHouse;
  recipientUsername: string | null;
  category: ChatCategory;
  body: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  replyToId: string | null;
  replyPreview: ChatReplyPreview | null;
  reactions: Record<string, string[]>;
  pinned: boolean;
  readBy: string[];
  createdAt: string;
}

export interface ChatChannelSummary {
  channelKey: string;
  unreadCount: number;
  lastMessageId: string;
  lastBody: string;
  lastHasImage: boolean;
  lastSenderUsername: string;
  lastSenderName: string;
  lastCategory: ChatCategory;
  lastCreatedAt: string;
}

export interface ChatContact {
  username: string;
  displayName: string;
  house: HogwartsHouse;
  roleTitle: string;
}

export interface ChatGroup {
  id: string;
  channelKey: string;
  name: string;
  description: string;
  emoji: string;
  members: string[];
  createdBy: string;
  createdAt: string;
}

export const QUICK_REACTIONS = ["👍", "✅", "👀", "⚡", "🔥", "❤️"] as const;

export const CHAT_CATEGORY_META: Record<
  ChatCategory,
  {
    label: string;
    shortLabel: string;
    emoji: string;
    pillClass: string;
    bubbleBorderClass: string;
  }
> = {
  geral: {
    label: "Conversa",
    shortLabel: "Conversa",
    emoji: "💬",
    pillClass: "bg-stone-100 text-stone-700 border-stone-200",
    bubbleBorderClass: "border-stone-200",
  },
  direcionamento: {
    label: "Direcionamento",
    shortLabel: "Direcionamento",
    emoji: "🎯",
    pillClass: "bg-amber-100 text-amber-900 border-amber-300",
    bubbleBorderClass: "border-amber-300",
  },
  conhecimento: {
    label: "Report de Conhecimento",
    shortLabel: "Conhecimento",
    emoji: "📘",
    pillClass: "bg-sky-100 text-sky-900 border-sky-300",
    bubbleBorderClass: "border-sky-300",
  },
  operacao: {
    label: "Operação / Escala",
    shortLabel: "Operação",
    emoji: "⚙️",
    pillClass: "bg-emerald-100 text-emerald-900 border-emerald-300",
    bubbleBorderClass: "border-emerald-300",
  },
  urgente: {
    label: "Urgente",
    shortLabel: "Urgente",
    emoji: "🚨",
    pillClass: "bg-rose-100 text-rose-800 border-rose-300",
    bubbleBorderClass: "border-rose-300",
  },
};

export function makeDmChannelKey(userA: string, userB: string): string {
  const a = userA.trim().toLowerCase();
  const b = userB.trim().toLowerCase();
  return a <= b ? `dm:${a}:${b}` : `dm:${b}:${a}`;
}

export function makeGroupChannelKey(groupId: string): string {
  return `grp:${groupId}`;
}
