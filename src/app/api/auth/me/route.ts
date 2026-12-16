import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import type { AuthUser, HogwartsHouse } from "@/lib/hogwartsTheme";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

interface UserRpcRow {
  id: string;
  username: string;
  display_name: string;
  house: string;
  role_title: string;
  must_change_password: boolean;
}

export async function GET() {
  noStore();
  const sessionUser = getServerSessionUser();
  if (!sessionUser) {
    return NextResponse.json(
      { user: null },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { user: sessionUser },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data } = await supabase.rpc("app_get_user", {
    p_username: sessionUser.username,
  });
  const rows = Array.isArray(data) ? (data as UserRpcRow[]) : [];
  const row = rows[0];

  if (!row) {
    return NextResponse.json(
      { user: null },
      { status: 200, headers: { "Cache-Control": "no-store" } }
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
    : sessionUser.house;

  const freshUser: AuthUser = {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    house,
    roleTitle: String(row.role_title || sessionUser.roleTitle),
    mustChangePassword: Boolean(row.must_change_password),
  };

  return NextResponse.json(
    { user: freshUser },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
