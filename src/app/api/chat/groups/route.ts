import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import type { ChatGroup } from "@/types/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

interface RawGroupRow {
  id: string;
  name: string;
  description: string;
  emoji: string;
  members: unknown;
  created_by: string;
  created_at: string;
}

function mapGroup(row: RawGroupRow): ChatGroup {
  return {
    id: String(row.id),
    channelKey: `grp:${String(row.id)}`,
    name: String(row.name),
    description: String(row.description || ""),
    emoji: String(row.emoji || "⚡"),
    members: Array.isArray(row.members)
      ? (row.members as unknown[]).map((m) => String(m).toLowerCase())
      : [],
    createdBy: String(row.created_by || ""),
    createdAt: String(row.created_at || ""),
  };
}

export async function POST(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      name?: string;
      description?: string;
      emoji?: string;
      members?: string[];
    };

    const name = (body.name || "").trim();
    if (name.length < 2) {
      return NextResponse.json(
        { error: "Informe um nome para o grupo (mínimo 2 caracteres)." },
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

    const { data, error } = await supabase.rpc("chat_create_group", {
      p_creator_username: user.username,
      p_name: name,
      p_description: (body.description || "").trim(),
      p_emoji: (body.emoji || "⚡").trim() || "⚡",
      p_members: Array.isArray(body.members) ? body.members : [],
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const rows = Array.isArray(data) ? (data as RawGroupRow[]) : [];
    const group = rows[0] ? mapGroup(rows[0]) : null;

    return NextResponse.json(
      { group, message: `Grupo "${name}" criado com sucesso!` },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Erro inesperado ao criar grupo." },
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
      groupId?: string;
      name?: string;
      description?: string;
      members?: string[];
    };

    if (!body.groupId) {
      return NextResponse.json(
        { error: "ID do grupo não informado." },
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

    const { data, error } = await supabase.rpc("chat_update_group", {
      p_actor_username: user.username,
      p_group_id: body.groupId,
      p_name: (body.name || "").trim(),
      p_description: (body.description || "").trim(),
      p_members: Array.isArray(body.members) ? body.members : [],
    });

    if (error || data !== true) {
      return NextResponse.json(
        { error: "Sem permissão para editar este grupo." },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { ok: true, message: "Grupo atualizado com sucesso!" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Erro ao atualizar grupo." },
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

  const groupId = request.nextUrl.searchParams.get("id")?.trim();
  if (!groupId) {
    return NextResponse.json(
      { error: "ID do grupo não informado." },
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

  const { data, error } = await supabase.rpc("chat_delete_group", {
    p_actor_username: user.username,
    p_group_id: groupId,
  });

  if (error || data !== true) {
    return NextResponse.json(
      { error: "Sem permissão para excluir este grupo." },
      { status: 403 }
    );
  }

  return NextResponse.json(
    { ok: true, message: "Grupo removido com sucesso." },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
