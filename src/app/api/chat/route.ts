import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import type { HogwartsHouse } from "@/lib/hogwartsTheme";
import type {
  ChatCategory,
  ChatChannelSummary,
  ChatContact,
  ChatGroup,
  ChatMessage,
} from "@/types/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

const VALID_HOUSES: HogwartsHouse[] = [
  "gryffindor",
  "slytherin",
  "ravenclaw",
  "hufflepuff",
];

const VALID_CATEGORIES: ChatCategory[] = [
  "geral",
  "direcionamento",
  "conhecimento",
  "operacao",
  "urgente",
];

interface RawMessageRow {
  id: string;
  channel_key: string;
  sender_username: string;
  sender_name: string;
  sender_house: string;
  recipient_username: string | null;
  category: string;
  body: string;
  pinned: boolean;
  read_by: unknown;
  created_at: string;
}

interface RawInboxRow {
  channel_key: string;
  unread_count: number | string;
  last_body: string;
  last_sender_name: string;
  last_category: string;
  last_created_at: string;
}

interface RawWizardRow {
  username: string;
  display_name: string;
  house: string;
  role_title: string;
}

interface RawGroupRow {
  id: string;
  name: string;
  description: string;
  emoji: string;
  members: unknown;
  created_by: string;
  created_at: string;
}

function toHouse(val: string): HogwartsHouse {
  return VALID_HOUSES.includes(val as HogwartsHouse)
    ? (val as HogwartsHouse)
    : "gryffindor";
}

function toCategory(val: string): ChatCategory {
  return VALID_CATEGORIES.includes(val as ChatCategory)
    ? (val as ChatCategory)
    : "geral";
}

function mapMessage(row: RawMessageRow): ChatMessage {
  return {
    id: String(row.id),
    channelKey: String(row.channel_key),
    senderUsername: String(row.sender_username),
    senderName: String(row.sender_name),
    senderHouse: toHouse(String(row.sender_house || "gryffindor")),
    recipientUsername: row.recipient_username
      ? String(row.recipient_username)
      : null,
    category: toCategory(String(row.category || "geral")),
    body: String(row.body),
    pinned: Boolean(row.pinned),
    readBy: Array.isArray(row.read_by)
      ? (row.read_by as unknown[]).map((x) => String(x))
      : [],
    createdAt: String(row.created_at),
  };
}

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sessão expirada. Faça login novamente." },
      { status: 401 }
    );
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado." },
      { status: 500 }
    );
  }

  const channelKey = request.nextUrl.searchParams.get("channel")?.trim() || "";
  const summaryOnly = request.nextUrl.searchParams.get("summaryOnly") === "1";

  const [wizardsRes, inboxRes, groupsRes, messagesRes] = await Promise.all([
    summaryOnly
      ? Promise.resolve({ data: null, error: null })
      : supabase.rpc("app_list_public_wizards"),
    supabase.rpc("chat_get_inbox", { p_username: user.username }),
    summaryOnly
      ? Promise.resolve({ data: null, error: null })
      : supabase.rpc("chat_list_groups", { p_username: user.username }),
    !summaryOnly && channelKey
      ? supabase.rpc("chat_get_messages", {
          p_username: user.username,
          p_channel_key: channelKey,
          p_limit: 150,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);

  const inboxRows: ChatChannelSummary[] = Array.isArray(inboxRes.data)
    ? (inboxRes.data as RawInboxRow[]).map((row) => ({
        channelKey: String(row.channel_key),
        unreadCount: Number(row.unread_count || 0),
        lastBody: String(row.last_body || ""),
        lastSenderName: String(row.last_sender_name || ""),
        lastCategory: toCategory(String(row.last_category || "geral")),
        lastCreatedAt: String(row.last_created_at || ""),
      }))
    : [];

  const totalUnread = inboxRows.reduce((acc, c) => acc + c.unreadCount, 0);

  if (summaryOnly) {
    return NextResponse.json(
      { totalUnread, inbox: inboxRows },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const allUsers: ChatContact[] = Array.isArray(wizardsRes.data)
    ? (wizardsRes.data as RawWizardRow[]).map((w) => ({
        username: String(w.username).toLowerCase(),
        displayName: String(w.display_name),
        house: toHouse(String(w.house || "gryffindor")),
        roleTitle: String(w.role_title || "Equipe Operações"),
      }))
    : [];

  const contacts: ChatContact[] = allUsers.filter(
    (w) => w.username !== user.username.toLowerCase()
  );

  const groups: ChatGroup[] = Array.isArray(groupsRes.data)
    ? (groupsRes.data as RawGroupRow[]).map((g) => ({
        id: String(g.id),
        channelKey: `grp:${String(g.id)}`,
        name: String(g.name),
        description: String(g.description || ""),
        emoji: String(g.emoji || "⚡"),
        members: Array.isArray(g.members)
          ? (g.members as unknown[]).map((m) => String(m).toLowerCase())
          : [],
        createdBy: String(g.created_by || ""),
        createdAt: String(g.created_at || ""),
      }))
    : [];

  const messages: ChatMessage[] = Array.isArray(messagesRes.data)
    ? (messagesRes.data as RawMessageRow[]).map(mapMessage)
    : [];

  return NextResponse.json(
    {
      allUsers,
      contacts,
      groups,
      inbox: inboxRows,
      totalUnread,
      messages,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sessão expirada. Faça login novamente." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      channelKey?: string;
      recipientUsername?: string | null;
      category?: string;
      body?: string;
    };

    const text = (body.body || "").trim();
    if (!text) {
      return NextResponse.json(
        { error: "Escreva uma mensagem antes de enviar." },
        { status: 400 }
      );
    }

    const supabase = createNoStoreSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase não configurado." },
        { status: 500 }
      );
    }

    const { data, error } = await supabase.rpc("chat_send_message", {
      p_sender_username: user.username,
      p_channel_key: (body.channelKey || "geral").trim(),
      p_recipient_username: body.recipientUsername || null,
      p_category: toCategory(body.category || "geral"),
      p_body: text,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const rows = Array.isArray(data) ? (data as RawMessageRow[]) : [];
    const message = rows[0] ? mapMessage(rows[0]) : null;

    return NextResponse.json(
      { message },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Erro inesperado ao enviar mensagem." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      action?: "mark_read" | "toggle_pin";
      channelKey?: string;
      messageId?: string;
    };

    const supabase = createNoStoreSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase não configurado." },
        { status: 500 }
      );
    }

    if (body.action === "mark_read" && body.channelKey) {
      const { data } = await supabase.rpc("chat_mark_read", {
        p_username: user.username,
        p_channel_key: body.channelKey,
      });
      return NextResponse.json(
        { ok: true, updated: Number(data || 0) },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (body.action === "toggle_pin" && body.messageId) {
      const { data, error } = await supabase.rpc("chat_toggle_pin", {
        p_username: user.username,
        p_message_id: body.messageId,
      });
      if (error || data !== true) {
        return NextResponse.json(
          { error: "Sem permissão para fixar esta mensagem." },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { ok: true },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch {
    return NextResponse.json(
      { error: "Erro ao atualizar conversa." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const messageId = request.nextUrl.searchParams.get("id")?.trim();
  if (!messageId) {
    return NextResponse.json(
      { error: "ID da mensagem não informado." },
      { status: 400 }
    );
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado." },
      { status: 500 }
    );
  }

  const { data, error } = await supabase.rpc("chat_delete_message", {
    p_username: user.username,
    p_message_id: messageId,
  });

  if (error || data !== true) {
    return NextResponse.json(
      { error: "Sem permissão para excluir esta mensagem." },
      { status: 403 }
    );
  }

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
