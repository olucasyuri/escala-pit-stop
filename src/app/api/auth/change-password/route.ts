import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import {
  createSessionToken,
  getServerSessionUser,
  getSessionCookieOptions,
} from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import type { AuthUser } from "@/lib/hogwartsTheme";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function POST(request: NextRequest) {
  noStore();
  const sessionUser = getServerSessionUser();
  if (!sessionUser) {
    return NextResponse.json(
      { error: "Sessão expirada. Faça login novamente." },
      { status: 401 }
    );
  }

  try {
    const body = (await request.json()) as {
      currentPassword?: string;
      newPassword?: string;
    };

    const currentPassword = body.currentPassword || "";
    const newPassword = (body.newPassword || "").trim();

    if (!currentPassword || !newPassword) {
      return NextResponse.json(
        { error: "Preencha a senha atual e a nova senha." },
        { status: 400 }
      );
    }

    if (newPassword.length < 4) {
      return NextResponse.json(
        { error: "A nova senha precisa ter pelo menos 4 caracteres." },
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

    const { data, error } = await supabase.rpc("app_change_password", {
      p_username: sessionUser.username,
      p_current_password: currentPassword,
      p_new_password: newPassword,
    });

    if (error) {
      return NextResponse.json(
        { error: `Erro ao atualizar senha: ${error.message}` },
        { status: 500 }
      );
    }

    if (data !== true) {
      return NextResponse.json(
        { error: "A senha atual informada está incorreta." },
        { status: 400 }
      );
    }

    const updatedUser: AuthUser = {
      ...sessionUser,
      mustChangePassword: false,
    };
    const token = createSessionToken(updatedUser);
    const cookieOpts = getSessionCookieOptions();

    const response = NextResponse.json(
      {
        user: updatedUser,
        message: "Protego Maxima! Sua nova senha foi selada com sucesso.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    response.cookies.set(cookieOpts.name, token, cookieOpts);
    return response;
  } catch {
    return NextResponse.json(
      { error: "Erro inesperado ao atualizar senha." },
      { status: 500 }
    );
  }
}
