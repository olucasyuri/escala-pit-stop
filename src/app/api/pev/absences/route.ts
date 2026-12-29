import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import {
  loadPevAbsences,
  loadPevMembers,
  mapPevAbsenceRow,
} from "@/lib/pevMonitor";
import {
  sendPevDailyAbsencesToDiscord,
  sendPevMonthlyVacationsToDiscord,
} from "@/lib/discordVoldemort";
import { PEV_REGIONS, type PevAbsenceType } from "@/types/pev";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 30;

const VALID_TYPES = new Set<PevAbsenceType>([
  "ferias",
  "folga",
  "falta",
  "atestado",
  "licenca",
]);
const VALID_REGIONS = new Set<string>(PEV_REGIONS);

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
    const monthIso = request.nextUrl.searchParams.get("month") || undefined;
    const activeOnDate = request.nextUrl.searchParams.get("activeOnDate") || undefined;

    const [absences, members] = await Promise.all([
      loadPevAbsences(supabase, { monthIso, activeOnDate }),
      loadPevMembers(supabase, false),
    ]);

    return NextResponse.json({ absences, members }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar ausências PEV." },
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
      action?: "notify_vacations_month" | "notify_today_absences" | "create";
      monthIso?: string;
      dateIso?: string;
      memberId?: string | null;
      memberName?: string;
      region?: string;
      type?: string;
      startDate?: string;
      endDate?: string;
      announcedInAdvance?: boolean;
      reason?: string | null;
      notes?: string | null;
    };

    if (body.action === "notify_vacations_month") {
      const res = await sendPevMonthlyVacationsToDiscord(supabase, {
        monthIso: body.monthIso,
        manual: true,
      });
      return NextResponse.json(
        { ok: res.sent, result: res, error: res.error },
        { status: res.sent ? 200 : 400 }
      );
    }

    if (body.action === "notify_today_absences") {
      const res = await sendPevDailyAbsencesToDiscord(supabase, {
        dateIso: body.dateIso,
        manual: true,
      });
      return NextResponse.json(
        { ok: res.sent, result: res, error: res.error },
        { status: res.sent ? 200 : 400 }
      );
    }

    const memberName = String(body.memberName || "").trim();
    const region = String(body.region || "").trim();
    const rawType = String(body.type || "folga").trim().toLowerCase() as PevAbsenceType;
    const type: PevAbsenceType = VALID_TYPES.has(rawType) ? rawType : "folga";
    const startDate = String(body.startDate || "").trim();
    const endDate = String(body.endDate || startDate).trim();

    if (!memberName) {
      return NextResponse.json(
        { error: "Informe o colaborador PEV." },
        { status: 400 }
      );
    }
    if (!VALID_REGIONS.has(region)) {
      return NextResponse.json(
        { error: "Selecione uma região PEV válida." },
        { status: 400 }
      );
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      return NextResponse.json(
        { error: "Informe datas válidas (início e fim)." },
        { status: 400 }
      );
    }
    if (endDate < startDate) {
      return NextResponse.json(
        { error: "A data final não pode ser anterior à data inicial." },
        { status: 400 }
      );
    }

    const ins = await supabase
      .from("pev_absences")
      .insert({
        member_id: body.memberId ? String(body.memberId).trim() : null,
        member_name: memberName,
        region,
        type,
        start_date: startDate,
        end_date: endDate,
        announced_in_advance: body.announcedInAdvance !== false,
        reason: body.reason ? String(body.reason).trim() : null,
        notes: body.notes ? String(body.notes).trim() : null,
        created_by: user.displayName,
        updated_at: new Date().toISOString(),
      })
      .select("*")
      .single();

    if (ins.error || !ins.data) {
      return NextResponse.json(
        { error: ins.error?.message || "Erro ao registrar ausência PEV." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { ok: true, absence: mapPevAbsenceRow(ins.data) },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao processar ausência PEV." },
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
      memberId?: string | null;
      memberName?: string;
      region?: string;
      type?: string;
      startDate?: string;
      endDate?: string;
      announcedInAdvance?: boolean;
      reason?: string | null;
      notes?: string | null;
    };

    const id = String(body.id || "").trim();
    if (!id) {
      return NextResponse.json({ error: "ID não informado." }, { status: 400 });
    }

    const updateObj: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (body.memberId !== undefined) updateObj.member_id = body.memberId || null;
    if (body.memberName !== undefined) updateObj.member_name = String(body.memberName).trim();
    if (body.region !== undefined && VALID_REGIONS.has(String(body.region).trim())) {
      updateObj.region = String(body.region).trim();
    }
    if (body.type !== undefined) {
      const rt = String(body.type).trim().toLowerCase() as PevAbsenceType;
      if (VALID_TYPES.has(rt)) updateObj.type = rt;
    }
    if (body.startDate && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) {
      updateObj.start_date = body.startDate;
    }
    if (body.endDate && /^\d{4}-\d{2}-\d{2}$/.test(body.endDate)) {
      updateObj.end_date = body.endDate;
    }
    if (body.announcedInAdvance !== undefined) {
      updateObj.announced_in_advance = Boolean(body.announcedInAdvance);
    }
    if (body.reason !== undefined) {
      updateObj.reason = body.reason ? String(body.reason).trim() : null;
    }
    if (body.notes !== undefined) {
      updateObj.notes = body.notes ? String(body.notes).trim() : null;
    }

    const upd = await supabase
      .from("pev_absences")
      .update(updateObj)
      .eq("id", id)
      .select("*")
      .single();

    if (upd.error || !upd.data) {
      return NextResponse.json(
        { error: upd.error?.message || "Erro ao atualizar ausência PEV." },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, absence: mapPevAbsenceRow(upd.data) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao atualizar ausência PEV." },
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
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  const id = (request.nextUrl.searchParams.get("id") || "").trim();
  if (!id) {
    return NextResponse.json({ error: "ID não informado." }, { status: 400 });
  }

  const del = await supabase.from("pev_absences").delete().eq("id", id);
  if (del.error) {
    return NextResponse.json({ error: del.error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
