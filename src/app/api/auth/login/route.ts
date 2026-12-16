import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import {
  createSessionToken,
  getSessionCookieOptions,
} from "@/lib/authSession";
import type { AuthUser, HogwartsHouse } from "@/lib/hogwartsTheme";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

interface LoginRpcRow {
  id: string;
  username: string;
  display_name: string;
  house: string;
  role_title: string;
  is_admin: boolean;
  must_change_password: boolean;
}

export async function POST(request: NextRequest) {
  noStore();
  try {
    const body = (await request.json()) as {
      username?: string;
      password?: string;
    };

    const username = (body.username || "").trim();
    const password = body.password || "";

    if (!username || !password) {
      return NextResponse.json(
        { error: "Informe seu nome de usuário e a senha secreta do retrato." },
        { status: 400 }
      );
    }

    const supabase = createNoStoreSupabaseClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase não configurado no servidor." },
        { status: 500 }
      );
    }

    const { data, error } = await supabase.rpc("app_login_v2", {
      p_username: username,
      p_password: password,
    });

    if (error) {
      return NextResponse.json(
        { error: `Erro ao consultar autenticação: ${error.message}` },
        { status: 500 }
      );
    }

    const rows = Array.isArray(data) ? (data as LoginRpcRow[]) : [];
    const row = rows[0];

    if (!row) {
      return NextResponse.json(
        {
          error:
            "Acesso negado pela Mulher Gorda! Usuário ou senha incorretos.",
        },
        { status: 401 }
      );
    }

    const validHouses: HogwartsHouse[] = [
      "gryffindor",
      "slytherin",
      "ravenclaw",
      "hufflepuff",
    ];
    const house: HogwartsHouse = validHouses.includes(row.house as HogwartsHouse)
      ? (row.house as HogwartsHouse)
      : "gryffindor";

    const user: AuthUser = {
      id: String(row.id),
      username: String(row.username),
      displayName: String(row.display_name),
      house,
      roleTitle: String(row.role_title || "Gestor de Operações"),
      isAdmin: Boolean(row.is_admin),
      mustChangePassword: Boolean(row.must_change_password),
    };

    const token = createSessionToken(user);
    const cookieOpts = getSessionCookieOptions();

    const response = NextResponse.json(
      { user, message: "Alohomora! Portal aberto com sucesso." },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
    response.cookies.set(cookieOpts.name, token, cookieOpts);
    return response;
  } catch {
    return NextResponse.json(
      { error: "Erro inesperado ao tentar entrar." },
      { status: 500 }
    );
  }
}
