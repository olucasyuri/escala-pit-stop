import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import {
  MUSE_ENDPOINT_URL,
  MUSE_TOOLS,
  loadMuseConfig,
  rotateMuseApiKey,
  setMuseEnabled,
} from "@/lib/museMcpServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function GET() {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Apenas administradores podem gerenciar o Conector Muse." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const cfg = await loadMuseConfig(supabase);
    return NextResponse.json(
      {
        enabled: cfg.enabled,
        apiKey: cfg.apiKey,
        endpointUrl: MUSE_ENDPOINT_URL,
        lastUsedAt: cfg.lastUsedAt,
        requestCount: cfg.requestCount,
        updatedAt: cfg.updatedAt,
        tools: MUSE_TOOLS.map((t) => ({ name: t.name, description: t.description })),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar configuração Muse." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Apenas administradores podem alterar o Conector Muse." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as { action?: string; enabled?: boolean };
    let cfg;
    if (body?.action === "rotate_key") {
      cfg = await rotateMuseApiKey(supabase);
    } else if (body?.action === "toggle") {
      cfg = await setMuseEnabled(supabase, Boolean(body.enabled));
    } else {
      return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
    }

    return NextResponse.json(
      {
        ok: true,
        enabled: cfg.enabled,
        apiKey: cfg.apiKey,
        endpointUrl: MUSE_ENDPOINT_URL,
        lastUsedAt: cfg.lastUsedAt,
        requestCount: cfg.requestCount,
        updatedAt: cfg.updatedAt,
        tools: MUSE_TOOLS.map((t) => ({ name: t.name, description: t.description })),
      },
      { status: 200 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar Conector Muse." },
      { status: 500 }
    );
  }
}
