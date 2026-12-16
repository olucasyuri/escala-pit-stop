import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import {
  createSessionToken,
  getServerSessionUser,
  getSessionCookieOptions,
} from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import type { AuthUser, HogwartsHouse } from "@/lib/hogwartsTheme";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function POST(request: NextRequest) {
  noStore();
  const sessionUser = getServerSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { house?: string };
    const validHouses: HogwartsHouse[] = [
      "gryffindor",
      "slytherin",
      "ravenclaw",
      "hufflepuff",
    ];
    if (!body.house || !validHouses.includes(body.house as HogwartsHouse)) {
      return NextResponse.json({ error: "Casa inválida." }, { status: 400 });
    }

    const nextHouse = body.house as HogwartsHouse;
    const supabase = createNoStoreSupabaseClient();
    if (supabase) {
      await supabase.rpc("app_update_house", {
        p_username: sessionUser.username,
        p_house: nextHouse,
      });
    }

    const updatedUser: AuthUser = { ...sessionUser, house: nextHouse };
    const token = createSessionToken(updatedUser);
    const cookieOpts = getSessionCookieOptions();

    const response = NextResponse.json(
      { user: updatedUser },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    response.cookies.set(cookieOpts.name, token, cookieOpts);
    return response;
  } catch {
    return NextResponse.json(
      { error: "Erro ao alterar casa de Hogwarts." },
      { status: 500 }
    );
  }
}
