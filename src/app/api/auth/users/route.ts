import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import type { HogwartsHouse, ManagedUser } from "@/lib/hogwartsTheme";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

interface ManagedUserRow {
  id: string;
  username: string;
  display_name: string;
  house: string;
  role_title: string;
  is_admin: boolean;
  active: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
}

const VALID_HOUSES: HogwartsHouse[] = [
  "gryffindor",
  "slytherin",
  "ravenclaw",
  "hufflepuff",
];

function mapRow(row: ManagedUserRow): ManagedUser {
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    house: VALID_HOUSES.includes(row.house as HogwartsHouse)
      ? (row.house as HogwartsHouse)
      : "gryffindor",
    roleTitle: String(row.role_title || "Equipe Operações"),
    isAdmin: Boolean(row.is_admin),
    active: Boolean(row.active),
    mustChangePassword: Boolean(row.must_change_password),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function requireAdmin() {
  const user = getServerSessionUser();
  if (!user) {
    return {
      user: null,
      response: NextResponse.json(
        { error: "Sessão expirada. Faça login novamente." },
        { status: 401 }
      ),
    };
  }
  if (!user.isAdmin) {
    return {
      user: null,
      response: NextResponse.json(
        { error: "Apenas o gerente do setor pode gerenciar usuários." },
        { status: 403 }
      ),
    };
  }
  return { user, response: null };
}

export async function GET() {
  noStore();
  const { user, response } = requireAdmin();
  if (!user || response) return response!;

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado." },
      { status: 500 }
    );
  }

  const { data, error } = await supabase.rpc("app_list_users", {
    p_actor_username: user.username,
  });

  if (error) {
    return NextResponse.json(
      { error: `Erro ao listar usuários: ${error.message}` },
      { status: 500 }
    );
  }

  const users = Array.isArray(data)
    ? (data as ManagedUserRow[]).map(mapRow)
    : [];

  return NextResponse.json(
    { users },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  noStore();
  const { user, response } = requireAdmin();
  if (!user || response) return response!;

  try {
    const body = (await request.json()) as {
      username?: string;
      displayName?: string;
      password?: string;
      house?: string;
      roleTitle?: string;
      isAdmin?: boolean;
    };

    const displayName = (body.displayName || "").trim();
    const rawUsername = (body.username || displayName)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ".")
      .replace(/[^a-z0-9._-]/g, "");
    const password = (body.password || "qaz@123").trim();
    const house = VALID_HOUSES.includes(body.house as HogwartsHouse)
      ? (body.house as HogwartsHouse)
      : "gryffindor";
    const roleTitle = (body.roleTitle || "Equipe Operações").trim();
    const isAdmin = Boolean(body.isAdmin);

    if (displayName.length < 2) {
      return NextResponse.json(
        { error: "Informe o nome do novo usuário." },
        { status: 400 }
      );
    }

    if (rawUsername.length < 2) {
      return NextResponse.json(
        { error: "Informe um login válido (mínimo 2 caracteres)." },
        { status: 400 }
      );
    }

    if (password.length < 4) {
      return NextResponse.json(
        { error: "A senha inicial precisa ter pelo menos 4 caracteres." },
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

    const { data, error } = await supabase.rpc("app_create_user", {
      p_actor_username: user.username,
      p_username: rawUsername,
      p_display_name: displayName,
      p_password: password,
      p_house: house,
      p_role_title: roleTitle,
      p_is_admin: isAdmin,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const rows = Array.isArray(data) ? (data as ManagedUserRow[]) : [];
    const created = rows[0] ? mapRow(rows[0]) : null;

    return NextResponse.json(
      {
        user: created,
        message: `Bruxo ${displayName} criado com login "${rawUsername}"!`,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Erro inesperado ao criar usuário." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  noStore();
  const { user, response } = requireAdmin();
  if (!user || response) return response!;

  try {
    const body = (await request.json()) as {
      action?: "reset_password" | "toggle_active" | "toggle_admin";
      targetUsername?: string;
      newPassword?: string;
      active?: boolean;
      isAdmin?: boolean;
    };

    const targetUsername = (body.targetUsername || "").trim().toLowerCase();
    if (!targetUsername) {
      return NextResponse.json(
        { error: "Usuário alvo não informado." },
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

    if (body.action === "reset_password") {
      const nextPass = (body.newPassword || "qaz@123").trim();
      if (nextPass.length < 4) {
        return NextResponse.json(
          { error: "A senha precisa ter pelo menos 4 caracteres." },
          { status: 400 }
        );
      }
      const { data, error } = await supabase.rpc("app_reset_user_password", {
        p_actor_username: user.username,
        p_target_username: targetUsername,
        p_new_password: nextPass,
      });
      if (error || data !== true) {
        return NextResponse.json(
          { error: error?.message || "Não foi possível redefinir a senha." },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { ok: true, message: `Senha de ${targetUsername} redefinida com sucesso.` },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (body.action === "toggle_active") {
      if (targetUsername === user.username.toLowerCase() && !body.active) {
        return NextResponse.json(
          { error: "Você não pode desativar o seu próprio usuário gerente." },
          { status: 400 }
        );
      }
      const { data, error } = await supabase.rpc("app_toggle_user_active", {
        p_actor_username: user.username,
        p_target_username: targetUsername,
        p_active: Boolean(body.active),
      });
      if (error || data !== true) {
        return NextResponse.json(
          { error: error?.message || "Não foi possível alterar o status." },
          { status: 400 }
        );
      }
      return NextResponse.json(
        {
          ok: true,
          message: body.active
            ? `Acesso de ${targetUsername} reativado.`
            : `Acesso de ${targetUsername} bloqueado.`,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (body.action === "toggle_admin") {
      if (targetUsername === user.username.toLowerCase() && !body.isAdmin) {
        return NextResponse.json(
          { error: "Você não pode remover sua própria permissão de gerente." },
          { status: 400 }
        );
      }
      const { data, error } = await supabase.rpc("app_toggle_user_admin", {
        p_actor_username: user.username,
        p_target_username: targetUsername,
        p_is_admin: Boolean(body.isAdmin),
      });
      if (error || data !== true) {
        return NextResponse.json(
          { error: error?.message || "Não foi possível alterar permissão." },
          { status: 400 }
        );
      }
      return NextResponse.json(
        {
          ok: true,
          message: body.isAdmin
            ? `${targetUsername} agora tem permissão de Gerente.`
            : `Permissão de gerente removida de ${targetUsername}.`,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch {
    return NextResponse.json(
      { error: "Erro inesperado ao atualizar usuário." },
      { status: 500 }
    );
  }
}
