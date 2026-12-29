import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { loadPevMembers, mapPevMemberRow } from "@/lib/pevMonitor";
import { PEV_REGIONS, type PevRoleType } from "@/types/pev";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

const VALID_REGIONS = new Set<string>(PEV_REGIONS);
const VALID_ROLES = new Set<PevRoleType>([
  "EFETIVO",
  "ESTAGIARIO",
  "EXTERNO",
  "RETAGUARDA",
]);

function cleanTime(raw: unknown, fallback: string): string {
  const s = String(raw || "").trim();
  return /^\d{2}:\d{2}$/.test(s) ? s : fallback;
}

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const onlyActive = request.nextUrl.searchParams.get("active") === "1";
    const members = await loadPevMembers(supabase, onlyActive);
    return NextResponse.json({ members }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao listar equipe PEV." },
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
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      name?: string;
      agendaName?: string;
      region?: string;
      roleType?: string;
      scheduledStart?: string;
      scheduledEnd?: string;
      rhidPersonName?: string | null;
      active?: boolean;
      notes?: string | null;
    };

    const name = String(body.name || "").trim();
    const agendaName = String(body.agendaName || name).trim();
    const region = String(body.region || "").trim();
    if (!name || !agendaName) {
      return NextResponse.json(
        { error: "Informe o nome do colaborador PEV." },
        { status: 400 }
      );
    }
    if (!VALID_REGIONS.has(region)) {
      return NextResponse.json(
        { error: "Selecione uma região PEV válida." },
        { status: 400 }
      );
    }

    const rawRole = String(body.roleType || "EFETIVO").trim().toUpperCase() as PevRoleType;
    const roleType: PevRoleType = VALID_ROLES.has(rawRole) ? rawRole : "EFETIVO";

    const ins = await supabase
      .from("pev_members")
      .insert({
        name,
        agenda_name: agendaName,
        region,
        role_type: roleType,
        scheduled_start: cleanTime(body.scheduledStart, "08:00"),
        scheduled_end: cleanTime(body.scheduledEnd, "18:00"),
        rhid_person_name: body.rhidPersonName ? String(body.rhidPersonName).trim() : null,
        active: body.active !== false,
        notes: body.notes ? String(body.notes).trim() : null,
        updated_at: new Date().toISOString(),
      })
      .select("*")
      .single();

    if (ins.error || !ins.data) {
      return NextResponse.json(
        { error: ins.error?.message || "Erro ao cadastrar colaborador PEV." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { ok: true, member: mapPevMemberRow(ins.data) },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao salvar colaborador PEV." },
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
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      id?: string;
      name?: string;
      agendaName?: string;
      region?: string;
      roleType?: string;
      scheduledStart?: string;
      scheduledEnd?: string;
      rhidPersonName?: string | null;
      active?: boolean;
      notes?: string | null;
    };

    const id = String(body.id || "").trim();
    if (!id) {
      return NextResponse.json({ error: "ID do colaborador não informado." }, { status: 400 });
    }

    const updateObj: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (body.name !== undefined) updateObj.name = String(body.name).trim();
    if (body.agendaName !== undefined) updateObj.agenda_name = String(body.agendaName).trim();
    if (body.region !== undefined && VALID_REGIONS.has(String(body.region).trim())) {
      updateObj.region = String(body.region).trim();
    }
    if (body.roleType !== undefined) {
      const rr = String(body.roleType).trim().toUpperCase() as PevRoleType;
      if (VALID_ROLES.has(rr)) updateObj.role_type = rr;
    }
    if (body.scheduledStart !== undefined) {
      updateObj.scheduled_start = cleanTime(body.scheduledStart, "08:00");
    }
    if (body.scheduledEnd !== undefined) {
      updateObj.scheduled_end = cleanTime(body.scheduledEnd, "18:00");
    }
    if (body.rhidPersonName !== undefined) {
      updateObj.rhid_person_name = body.rhidPersonName
        ? String(body.rhidPersonName).trim()
        : null;
    }
    if (body.active !== undefined) updateObj.active = Boolean(body.active);
    if (body.notes !== undefined) {
      updateObj.notes = body.notes ? String(body.notes).trim() : null;
    }

    const upd = await supabase
      .from("pev_members")
      .update(updateObj)
      .eq("id", id)
      .select("*")
      .single();

    if (upd.error || !upd.data) {
      return NextResponse.json(
        { error: upd.error?.message || "Erro ao atualizar colaborador PEV." },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, member: mapPevMemberRow(upd.data) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar colaborador PEV." },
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
  if (!user.isAdmin) {
    return NextResponse.json(
      { error: "Apenas administradores podem excluir colaboradores PEV." },
      { status: 403 }
    );
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  const id = (request.nextUrl.searchParams.get("id") || "").trim();
  if (!id) {
    return NextResponse.json({ error: "ID não informado." }, { status: 400 });
  }

  const del = await supabase.from("pev_members").delete().eq("id", id);
  if (del.error) {
    return NextResponse.json({ error: del.error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
