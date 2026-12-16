import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import {
  AUTHORIZED_WIZARDS,
  type HogwartsHouse,
  type PublicWizardItem,
} from "@/lib/hogwartsTheme";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

interface WizardRow {
  username: string;
  display_name: string;
  house: string;
  role_title: string;
}

const VALID_HOUSES: HogwartsHouse[] = [
  "gryffindor",
  "slytherin",
  "ravenclaw",
  "hufflepuff",
];

export async function GET() {
  noStore();
  const fallback: PublicWizardItem[] = AUTHORIZED_WIZARDS.map((w) => ({
    username: w.username,
    displayName: w.displayName,
    house: w.defaultHouse,
    roleTitle: w.roleTitle,
  }));

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { wizards: fallback },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { data, error } = await supabase.rpc("app_list_public_wizards");
  if (error || !Array.isArray(data) || data.length === 0) {
    return NextResponse.json(
      { wizards: fallback },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const wizards: PublicWizardItem[] = (data as WizardRow[]).map((row) => ({
    username: String(row.username),
    displayName: String(row.display_name),
    house: VALID_HOUSES.includes(row.house as HogwartsHouse)
      ? (row.house as HogwartsHouse)
      : "gryffindor",
    roleTitle: String(row.role_title || "Equipe Operações"),
  }));

  return NextResponse.json(
    { wizards },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
