import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import ExcelJS from "exceljs";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { formatSecAsMmSs } from "@/lib/telephonyAnalytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";

const WD_LABEL: Record<number, string> = {
  1: "Segunda",
  2: "Terça",
  3: "Quarta",
  4: "Quinta",
  5: "Sexta",
};

interface DailyRow {
  snapshot_date: string;
  weekday: number;
  received: number;
  answered: number;
  abandoned: number;
  abandon_rate: number;
  avg_queue_sec: number;
  avg_talk_sec: number;
  peak_queue: number;
  max_queue_sec: number;
  tickets_today: number;
  closed_today: number;
  hourly_json: unknown;
  samples_count: number;
}

interface OpRow {
  operator_key: string;
  operator_name: string;
  answered: number;
  overdue: number;
  pauses_today: number;
  avg_talk_sec: number | null;
}

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado." },
      { status: 500 }
    );
  }

  const sp = request.nextUrl.searchParams;
  const fromParam = sp.get("from")?.trim() || null;
  const toParam = sp.get("to")?.trim() || null;

  let dailyQ = supabase
    .from("workdesk_daily_snapshots")
    .select("*")
    .order("snapshot_date", { ascending: true })
    .limit(400);
  if (fromParam) dailyQ = dailyQ.gte("snapshot_date", fromParam);
  if (toParam) dailyQ = dailyQ.lte("snapshot_date", toParam);

  let opQ = supabase
    .from("workdesk_daily_operators")
    .select("*")
    .order("snapshot_date", { ascending: true })
    .limit(5000);
  if (fromParam) opQ = opQ.gte("snapshot_date", fromParam);
  if (toParam) opQ = opQ.lte("snapshot_date", toParam);

  const [dailyRes, opRes] = await Promise.all([dailyQ, opQ]);
  const dailyRows = (dailyRes.data || []) as unknown as DailyRow[];
  const opRows = (opRes.data || []) as unknown as OpRow[];

  const wb = new ExcelJS.Workbook();
  wb.creator = "Mapa do Maroto Ops — Central Workdesk";
  wb.created = new Date();

  // Aba 1: Resumo Diário
  const wsDaily = wb.addWorksheet("Resumo Diário (Seg-Sex)");
  wsDaily.columns = [
    { header: "Data", key: "date", width: 14 },
    { header: "Dia", key: "day", width: 12 },
    { header: "Recebidas", key: "received", width: 12 },
    { header: "Atendidas", key: "answered", width: 12 },
    { header: "Abandonadas", key: "abandoned", width: 14 },
    { header: "% Abandono", key: "abdRate", width: 13 },
    { header: "TMA Médio", key: "tma", width: 12 },
    { header: "TME Fila", key: "tme", width: 12 },
    { header: "Pico Fila", key: "peakQueue", width: 12 },
    { header: "Tickets/Chat", key: "tickets", width: 14 },
    { header: "Capturas", key: "samples", width: 11 },
  ];

  const headerStyle = {
    fill: {
      type: "pattern" as const,
      pattern: "solid" as const,
      fgColor: { argb: "FF1B2B4B" },
    },
    font: { bold: true, color: { argb: "FFFFFFFF" }, size: 11 },
    alignment: { vertical: "middle" as const, horizontal: "center" as const },
  };

  wsDaily.getRow(1).eachCell((cell) => {
    cell.fill = headerStyle.fill;
    cell.font = headerStyle.font;
    cell.alignment = headerStyle.alignment;
  });
  wsDaily.getRow(1).height = 24;

  for (const r of dailyRows) {
    const [y, m, d] = r.snapshot_date.split("-");
    wsDaily.addRow({
      date: `${d}/${m}/${y}`,
      day: WD_LABEL[Number(r.weekday)] || "—",
      received: Number(r.received ?? 0),
      answered: Number(r.answered ?? 0),
      abandoned: Number(r.abandoned ?? 0),
      abdRate: `${Number(r.abandon_rate ?? 0).toFixed(1)}%`,
      tma: formatSecAsMmSs(Number(r.avg_talk_sec ?? 0)),
      tme: formatSecAsMmSs(Number(r.avg_queue_sec ?? 0)),
      peakQueue: Number(r.peak_queue ?? 0),
      tickets: Number(r.tickets_today ?? 0),
      samples: Number(r.samples_count ?? 1),
    });
  }

  // Aba 2: Produção por Operador
  const wsOps = wb.addWorksheet("Produção por Operador");
  wsOps.columns = [
    { header: "Operador", key: "name", width: 24 },
    { header: "Dias Ativos", key: "days", width: 13 },
    { header: "Total Atendidas", key: "answered", width: 16 },
    { header: "Média Lig./Dia", key: "avgDay", width: 15 },
    { header: "TMA Médio", key: "tma", width: 13 },
    { header: "Estouradas (>9m)", key: "overdue", width: 17 },
    { header: "Média Pausas/Dia", key: "pauses", width: 17 },
  ];
  wsOps.getRow(1).eachCell((cell) => {
    cell.fill = headerStyle.fill;
    cell.font = headerStyle.font;
    cell.alignment = headerStyle.alignment;
  });
  wsOps.getRow(1).height = 24;

  const opAgg = new Map<
    string,
    {
      name: string;
      days: number;
      answered: number;
      overdue: number;
      pauses: number;
      talkSum: number;
      talkDen: number;
    }
  >();

  for (const r of opRows) {
    const cur = opAgg.get(r.operator_key) || {
      name: r.operator_name,
      days: 0,
      answered: 0,
      overdue: 0,
      pauses: 0,
      talkSum: 0,
      talkDen: 0,
    };
    const ans = Number(r.answered ?? 0);
    if (ans > 0 || Number(r.pauses_today ?? 0) > 0) cur.days += 1;
    cur.answered += ans;
    cur.overdue += Number(r.overdue ?? 0);
    cur.pauses += Number(r.pauses_today ?? 0);
    if (r.avg_talk_sec !== null && Number(r.avg_talk_sec) > 0) {
      const w = Math.max(1, ans);
      cur.talkSum += Number(r.avg_talk_sec) * w;
      cur.talkDen += w;
    }
    opAgg.set(r.operator_key, cur);
  }

  const sortedOps = Array.from(opAgg.values()).sort((a, b) => b.answered - a.answered);
  for (const o of sortedOps) {
    wsOps.addRow({
      name: o.name,
      days: o.days,
      answered: o.answered,
      avgDay: o.days > 0 ? Number((o.answered / o.days).toFixed(1)) : 0,
      tma: o.talkDen > 0 ? formatSecAsMmSs(o.talkSum / o.talkDen) : "00:00",
      overdue: o.overdue,
      pauses: o.days > 0 ? Number((o.pauses / o.days).toFixed(1)) : 0,
    });
  }

  // Aba 3: Curva Hora a Hora (07h–23h)
  const wsHourly = wb.addWorksheet("Curva Hora a Hora (07h-23h)");
  wsHourly.columns = [
    { header: "Faixa Horária", key: "hour", width: 16 },
    { header: "Média/Dia", key: "avg", width: 14 },
    { header: "Total no Período", key: "total", width: 18 },
    { header: "Pico Máximo", key: "max", width: 14 },
  ];
  wsHourly.getRow(1).eachCell((cell) => {
    cell.fill = headerStyle.fill;
    cell.font = headerStyle.font;
    cell.alignment = headerStyle.alignment;
  });
  wsHourly.getRow(1).height = 24;

  const hStats = new Map<number, { sum: number; max: number }>();
  for (let h = 7; h <= 23; h++) hStats.set(h, { sum: 0, max: 0 });
  for (const r of dailyRows) {
    if (Array.isArray(r.hourly_json)) {
      for (const item of r.hourly_json) {
        const obj = (item || {}) as Record<string, unknown>;
        const hr = Number(obj.hour);
        const cnt = Number(obj.count);
        const st = hStats.get(hr);
        if (st && Number.isFinite(cnt)) {
          st.sum += cnt;
          if (cnt > st.max) st.max = cnt;
        }
      }
    }
  }
  const nDays = Math.max(1, dailyRows.length);
  for (let h = 7; h <= 23; h++) {
    const st = hStats.get(h) || { sum: 0, max: 0 };
    wsHourly.addRow({
      hour: `${String(h).padStart(2, "0")}:00 às ${String(h).padStart(2, "0")}:59`,
      avg: dailyRows.length > 0 ? Number((st.sum / nDays).toFixed(1)) : 0,
      total: st.sum,
      max: st.max,
    });
  }

  const outBuf = await wb.xlsx.writeBuffer();
  const suffix =
    fromParam || toParam
      ? `${fromParam || "inicio"}_a_${toParam || "hoje"}`
      : "completo";

  return new NextResponse(Buffer.from(outBuf), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Relatorio_Central_Workdesk_${suffix}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
