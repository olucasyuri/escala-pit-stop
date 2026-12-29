import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import ExcelJS from "exceljs";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { getSaoPauloTodayIso } from "@/lib/rhidClient";
import type { RechamadoTratativaStatus } from "@/types/rechamados";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 30;

interface ExportRowInput {
  clientKey: string;
  clientId?: string | null;
  clientName: string;
  cityUf?: string;
  entriesCount: number;
  tvCallsToday?: number;
  tvTicketsToday?: number;
  openOcsCount?: number;
  inLiveCallNow?: boolean;
  inLiveChatNow?: boolean;
  crossedChatAndPhone?: boolean;
  channels?: string[];
  currentHandler?: string;
  primaryReason?: string;
  problemSummary?: string;
  firstTime?: string;
  lastTime?: string;
}

interface RawTratativaRow {
  id: string;
  snapshot_date: string;
  client_key: string;
  client_id: string | null;
  client_name: string;
  city_uf: string | null;
  entries_count: number;
  tv_calls_today: number;
  tv_tickets_today: number;
  channels: unknown;
  current_handler: string | null;
  primary_reason: string | null;
  problem_summary: string | null;
  status: string;
  responsible_name: string;
  action_tags: unknown;
  action_taken: string;
  resolution_note: string | null;
  discord_notified_at: string | null;
  discord_notified_targets: unknown;
  baseline_entries_count?: number | null;
  returned_after_resolved?: boolean | null;
  returned_entries_count?: number | null;
  cycle_number?: number | null;
  parent_tratativa_id?: string | null;
  return_handled_at?: string | null;
  updated_at: string;
}

const C_NAVY = "FF162133";
const C_SUB = "FF1E3A5F";
const C_EMERALD_DARK = "FF065F46";
const C_EMERALD_BG = "FFDCFCE7";
const C_EMERALD_TXT = "FF166534";
const C_AMBER_DARK = "FF92400E";
const C_AMBER_BG = "FFFEF3C7";
const C_AMBER_TXT = "FF92400E";
const C_ROSE_BG = "FFFFE4E6";
const C_ROSE_TXT = "FF9F1239";
const C_SKY_BG = "FFE0F2FE";
const C_SKY_TXT = "FF075985";
const C_PURPLE_BG = "FFF3E8FF";
const C_PURPLE_TXT = "FF6B21A8";
const C_ZEBRA = "FFF8FAFC";
const C_WHITE = "FFFFFFFF";
const C_BORDER = "FFCBD5E1";

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: C_BORDER } },
  bottom: { style: "thin", color: { argb: C_BORDER } },
  left: { style: "thin", color: { argb: C_BORDER } },
  right: { style: "thin", color: { argb: C_BORDER } },
};

function solidFill(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function fmtBrDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function fmtBrtTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function statusMeta(st: string): { label: string; bg: string; fg: string } {
  switch (st as RechamadoTratativaStatus) {
    case "resolvido":
      return { label: "Resolvido", bg: C_EMERALD_BG, fg: C_EMERALD_TXT };
    case "em_acompanhamento":
      return { label: "Em Acompanhamento", bg: "FFE0F7FA", fg: "FF0E7490" };
    case "escalonado":
      return { label: "Escalonado N2 / Dev", bg: C_PURPLE_BG, fg: C_PURPLE_TXT };
    case "em_andamento":
      return { label: "Em Andamento", bg: C_SKY_BG, fg: C_SKY_TXT };
    case "aguardando_cliente":
      return { label: "Aguardando Cliente", bg: C_AMBER_BG, fg: C_AMBER_TXT };
    default:
      return { label: "Pendente", bg: C_ROSE_BG, fg: C_ROSE_TXT };
  }
}

function channelPt(ch: string): string {
  const up = String(ch || "").toUpperCase();
  if (up === "CHAT") return "Chat";
  if (up === "ESPECIALISTA") return "Especialista";
  if (up === "TV_LIVE") return "Telefone";
  if (up === "OUTRO_SETOR") return "Outros Setores";
  return "PITSTOP";
}

function baseClientKey(raw: string | null | undefined): string {
  return String(raw || "").replace(/#c\d+$/i, "").trim();
}

function normalizeClientMatchKey(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function toStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => String(x || "").trim()).filter(Boolean);
}

type EntriesFilter = "three_plus" | "only_2" | "all_2plus";

function matchesEntriesFilter(count: number, filter: EntriesFilter): boolean {
  if (filter === "three_plus") return count >= 3;
  if (filter === "only_2") return count <= 2;
  return true;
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
      dateIso?: string;
      scopeLabel?: string;
      entriesFilter?: EntriesFilter;
      rows?: ExportRowInput[];
      controlDeskNames?: string[];
    };

    const entriesFilter: EntriesFilter =
      body.entriesFilter === "three_plus" || body.entriesFilter === "only_2"
        ? body.entriesFilter
        : "all_2plus";

    const dateIso =
      body.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(body.dateIso)
        ? body.dateIso
        : getSaoPauloTodayIso();
    const scopeLabel = (body.scopeLabel || "Minha Operação").trim();
    const inputRows = Array.isArray(body.rows) ? body.rows : [];
    const controlDeskNames = Array.isArray(body.controlDeskNames)
      ? Array.from(
          new Set(
            body.controlDeskNames
              .map((n) => String(n || "").trim())
              .filter(Boolean)
          )
        )
      : [];

    // Busca sempre o estado mais atual das tratativas direto do Supabase
    const trRes = await supabase
      .from("rechamado_tratativas")
      .select("*")
      .eq("snapshot_date", dateIso)
      .order("updated_at", { ascending: false });

    if (trRes.error) {
      return NextResponse.json({ error: trRes.error.message }, { status: 500 });
    }

    // Índice completo do radar para calcular o total real de entradas por cliente antes do filtro
    const inputByKey = new Map<string, ExportRowInput>();
    const inputByName = new Map<string, ExportRowInput>();
    for (const r of inputRows) {
      if (!r || !r.clientKey) continue;
      inputByKey.set(baseClientKey(r.clientKey), r);
      const nk = normalizeClientMatchKey(r.clientName);
      if (nk && !inputByName.has(nk)) inputByName.set(nk, r);
    }

    const dbTratativas = ((trRes.data || []) as RawTratativaRow[]).filter(
      (tr) => {
        const bk = baseClientKey(tr.client_key);
        const nk = normalizeClientMatchKey(tr.client_name);
        const radar =
          inputByKey.get(bk) || (nk ? inputByName.get(nk) : null) || null;
        const eff = Math.max(
          radar?.entriesCount ?? 0,
          Number(tr.returned_entries_count ?? 0),
          Number(tr.entries_count ?? 0)
        );
        return matchesEntriesFilter(eff, entriesFilter);
      }
    );

    const filteredInputRows = inputRows.filter((r) =>
      r && r.clientKey
        ? matchesEntriesFilter(Number(r.entriesCount || 0), entriesFilter)
        : false
    );

    const isNewerCycle = (cand: RawTratativaRow, curr: RawTratativaRow): boolean => {
      const cc = Number(cand.cycle_number ?? 1);
      const currC = Number(curr.cycle_number ?? 1);
      if (cc !== currC) return cc > currC;
      return (cand.updated_at || "") > (curr.updated_at || "");
    };

    const latestByKey = new Map<string, RawTratativaRow>();
    const latestByName = new Map<string, RawTratativaRow>();
    for (const t of dbTratativas) {
      const bk = baseClientKey(t.client_key);
      const prevK = latestByKey.get(bk);
      if (!prevK || isNewerCycle(t, prevK)) latestByKey.set(bk, t);
      const nk = normalizeClientMatchKey(t.client_name);
      if (nk) {
        const prevN = latestByName.get(nk);
        if (!prevN || isNewerCycle(t, prevN)) latestByName.set(nk, t);
      }
    }

    const treatedList: Array<{
      radar: ExportRowInput | null;
      tr: RawTratativaRow;
    }> = [];
    for (const tr of dbTratativas) {
      const nk = normalizeClientMatchKey(tr.client_name);
      const bk = baseClientKey(tr.client_key);
      treatedList.push({
        radar: inputByKey.get(bk) || (nk ? inputByName.get(nk) : null) || null,
        tr,
      });
    }

    type PendingExportRow = ExportRowInput & {
      isReturnPending?: boolean;
      nextCycle?: number;
    };

    const pendingList: PendingExportRow[] = [];
    const seenPendingNames = new Set<string>();
    const seenPendingKeys = new Set<string>();

    // 1) Retornos ainda NÃO re-tratados entram no topo de Faltam Tratar
    const uniqueLatest = Array.from(
      new Map(
        Array.from(latestByKey.values()).map((t) => [
          normalizeClientMatchKey(t.client_name) || baseClientKey(t.client_key),
          t,
        ])
      ).values()
    );
    for (const latest of uniqueLatest) {
      if (
        !latest.returned_after_resolved ||
        latest.return_handled_at ||
        latest.status === "em_acompanhamento"
      ) {
        continue;
      }
      const bk = baseClientKey(latest.client_key);
      const nk = normalizeClientMatchKey(latest.client_name);
      if (seenPendingKeys.has(bk) || (nk && seenPendingNames.has(nk))) continue;
      seenPendingKeys.add(bk);
      if (nk) seenPendingNames.add(nk);
      const radar = inputByKey.get(bk) || (nk ? inputByName.get(nk) : null) || null;
      const nextCycle = Number(latest.cycle_number ?? 1) + 1;
      const baseReason = radar?.primaryReason || latest.primary_reason || "";
      pendingList.push({
        clientKey: bk,
        clientId: radar?.clientId ?? latest.client_id,
        clientName: radar?.clientName || latest.client_name,
        cityUf: radar?.cityUf ?? latest.city_uf ?? "",
        entriesCount: Math.max(
          radar?.entriesCount ?? 0,
          Number(latest.returned_entries_count ?? 0),
          Number(latest.entries_count ?? 0)
        ),
        tvCallsToday: radar?.tvCallsToday ?? latest.tv_calls_today,
        tvTicketsToday: radar?.tvTicketsToday ?? latest.tv_tickets_today,
        openOcsCount: radar?.openOcsCount ?? 0,
        inLiveCallNow: radar?.inLiveCallNow ?? false,
        inLiveChatNow: radar?.inLiveChatNow ?? false,
        crossedChatAndPhone: radar?.crossedChatAndPhone ?? false,
        channels: radar?.channels ?? toStringList(latest.channels),
        currentHandler: radar?.currentHandler ?? latest.current_handler ?? "",
        primaryReason: `[RETORNO PENDENTE] ${baseReason}`.trim(),
        problemSummary:
          radar?.problemSummary ||
          latest.problem_summary ||
          `Retorno após tratativa de ${latest.responsible_name}.`,
        firstTime: radar?.firstTime || "--:--",
        lastTime: radar?.lastTime || "--:--",
        isReturnPending: true,
        nextCycle,
      });
    }

    // 2) Clientes sem nenhuma tratativa ainda
    for (const r of filteredInputRows) {
      if (!r || !r.clientKey) continue;
      const bk = baseClientKey(r.clientKey);
      const nk = normalizeClientMatchKey(r.clientName);
      if (latestByKey.has(bk)) continue;
      if (nk && latestByName.has(nk)) continue;
      if (seenPendingKeys.has(bk) || (nk && seenPendingNames.has(nk))) continue;
      seenPendingKeys.add(bk);
      if (nk) seenPendingNames.add(nk);
      pendingList.push(r);
    }

    pendingList.sort((a, b) => {
      const aRet = a.isReturnPending ? 1 : 0;
      const bRet = b.isReturnPending ? 1 : 0;
      if (aRet !== bRet) return bRet - aRet;
      const aLive = a.inLiveCallNow || a.inLiveChatNow ? 1 : 0;
      const bLive = b.inLiveCallNow || b.inLiveChatNow ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      if ((b.entriesCount || 0) !== (a.entriesCount || 0)) {
        return (b.entriesCount || 0) - (a.entriesCount || 0);
      }
      if (Boolean(a.crossedChatAndPhone) !== Boolean(b.crossedChatAndPhone)) {
        return a.crossedChatAndPhone ? -1 : 1;
      }
      return String(a.clientName || "").localeCompare(
        String(b.clientName || ""),
        "pt-BR"
      );
    });

    // Conta clientes únicos (sem duplicar ciclos de retorno no total de rechamados)
    const uniqueClientIds = new Set<string>();
    for (const r of filteredInputRows) {
      if (!r || !r.clientKey) continue;
      uniqueClientIds.add(normalizeClientMatchKey(r.clientName) || baseClientKey(r.clientKey));
    }
    for (const tr of dbTratativas) {
      uniqueClientIds.add(normalizeClientMatchKey(tr.client_name) || baseClientKey(tr.client_key));
    }
    const treatedUniqueIds = new Set<string>();
    for (const { tr } of treatedList) {
      if (tr.status !== "em_acompanhamento") {
        treatedUniqueIds.add(normalizeClientMatchKey(tr.client_name) || baseClientKey(tr.client_key));
      }
    }

    const totalClients = uniqueClientIds.size;
    const totalTreated = treatedList.length;
    const totalPending = pendingList.length;
    const coveragePct =
      totalClients > 0
        ? Math.min(100, Math.round((treatedUniqueIds.size / totalClients) * 100))
        : 0;

    const statusCount = {
      resolvido: treatedList.filter((x) => x.tr.status === "resolvido").length,
      em_acompanhamento: treatedList.filter(
        (x) => x.tr.status === "em_acompanhamento"
      ).length,
      em_andamento: treatedList.filter((x) => x.tr.status === "em_andamento")
        .length,
      escalonado: treatedList.filter((x) => x.tr.status === "escalonado").length,
      aguardando_cliente: treatedList.filter(
        (x) => x.tr.status === "aguardando_cliente"
      ).length,
      pendente: treatedList.filter((x) => x.tr.status === "pendente").length,
      returned: treatedList.filter((x) => Boolean(x.tr.returned_after_resolved))
        .length,
      discordSent: treatedList.filter((x) => Boolean(x.tr.discord_notified_at))
        .length,
    };

    // Ranking de quem tratou e quantas tratativas
    interface RankBucket {
      name: string;
      total: number;
      resolvido: number;
      em_acompanhamento: number;
      em_andamento: number;
      escalonado: number;
      aguardando_cliente: number;
      pendente: number;
      discordSent: number;
    }
    const rankMap = new Map<string, RankBucket>();
    const ensureBucket = (rawName: string): RankBucket => {
      const key = rawName.trim().toLowerCase();
      let b = rankMap.get(key);
      if (!b) {
        b = {
          name: rawName.trim(),
          total: 0,
          resolvido: 0,
          em_acompanhamento: 0,
          em_andamento: 0,
          escalonado: 0,
          aguardando_cliente: 0,
          pendente: 0,
          discordSent: 0,
        };
        rankMap.set(key, b);
      }
      return b;
    };
    for (const cdName of controlDeskNames) ensureBucket(cdName);
    for (const item of treatedList) {
      const b = ensureBucket(item.tr.responsible_name || "Não informado");
      b.total += 1;
      const st = item.tr.status as RechamadoTratativaStatus;
      if (st === "resolvido") b.resolvido += 1;
      else if (st === "em_acompanhamento") b.em_acompanhamento += 1;
      else if (st === "em_andamento") b.em_andamento += 1;
      else if (st === "escalonado") b.escalonado += 1;
      else if (st === "aguardando_cliente") b.aguardando_cliente += 1;
      else b.pendente += 1;
      if (item.tr.discord_notified_at) b.discordSent += 1;
    }

    const ranking = Array.from(rankMap.values()).sort((a, b) =>
      b.total !== a.total
        ? b.total - a.total
        : a.name.localeCompare(b.name, "pt-BR")
    );

    const generatedAtBrt = new Date().toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = "Mapa do Maroto Ops — Control Desk";
    wb.created = new Date();

    // ==================== ABA 1: RESUMO & PRODUTIVIDADE ====================
    const ws1 = wb.addWorksheet("Resumo & Produtividade", {
      views: [{ showGridLines: false }],
    });

    ws1.mergeCells("A1:H1");
    const t1 = ws1.getCell("A1");
    t1.value = `RELATÓRIO DE RECHAMADOS & TRATATIVAS — ${fmtBrDate(dateIso)}`;
    t1.font = { name: "Calibri", size: 15, bold: true, color: { argb: C_WHITE } };
    t1.fill = solidFill(C_NAVY);
    t1.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
    ws1.getRow(1).height = 32;

    ws1.mergeCells("A2:H2");
    const sub1 = ws1.getCell("A2");
    sub1.value = `Escopo: ${scopeLabel}  ·  Gerado em: ${generatedAtBrt} (BRT)  ·  Por: ${user.displayName}`;
    sub1.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FFE2E8F0" } };
    sub1.fill = solidFill(C_SUB);
    sub1.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
    ws1.getRow(2).height = 22;

    // Bloco KPIs
    ws1.getRow(4).height = 20;
    ws1.mergeCells("A4:H4");
    const kpiTitle = ws1.getCell("A4");
    kpiTitle.value = "INDICADORES DO DIA";
    kpiTitle.font = { name: "Calibri", size: 11, bold: true, color: { argb: C_NAVY } };

    const kpis: Array<[string, string | number, string, string]> = [
      ["Total de Rechamados", totalClients, C_ZEBRA, C_NAVY],
      ["Tratados", totalTreated, C_EMERALD_BG, C_EMERALD_TXT],
      ["Faltam Tratar", totalPending, totalPending > 0 ? C_AMBER_BG : C_EMERALD_BG, totalPending > 0 ? C_AMBER_TXT : C_EMERALD_TXT],
      ["Cobertura", `${coveragePct}%`, coveragePct >= 100 ? C_EMERALD_BG : C_SKY_BG, coveragePct >= 100 ? C_EMERALD_TXT : C_SKY_TXT],
      ["Resolvidos", statusCount.resolvido, C_EMERALD_BG, C_EMERALD_TXT],
      ["Acompanhamento", statusCount.em_acompanhamento, "FFE0F7FA", "FF0E7490"],
      ["Retornaram!", statusCount.returned, statusCount.returned > 0 ? C_ROSE_BG : C_ZEBRA, statusCount.returned > 0 ? C_ROSE_TXT : C_NAVY],
      ["Enviados no Discord", statusCount.discordSent, C_ZEBRA, C_NAVY],
    ];

    ws1.getRow(5).height = 18;
    ws1.getRow(6).height = 28;
    kpis.forEach(([label, val, bg, fg], idx) => {
      const col = idx + 1;
      const cl = ws1.getCell(5, col);
      cl.value = label;
      cl.font = { name: "Calibri", size: 9, bold: true, color: { argb: "FF475569" } };
      cl.fill = solidFill(bg);
      cl.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cl.border = { top: { style: "thin", color: { argb: C_BORDER } }, left: { style: "thin", color: { argb: C_BORDER } }, right: { style: "thin", color: { argb: C_BORDER } } };

      const cv = ws1.getCell(6, col);
      cv.value = val;
      cv.font = { name: "Calibri", size: 15, bold: true, color: { argb: fg } };
      cv.fill = solidFill(bg);
      cv.alignment = { horizontal: "center", vertical: "middle" };
      cv.border = { bottom: { style: "medium", color: { argb: C_NAVY } }, left: { style: "thin", color: { argb: C_BORDER } }, right: { style: "thin", color: { argb: C_BORDER } } };
    });

    // Bloco Ranking Control Desk
    ws1.getRow(8).height = 22;
    ws1.mergeCells("A8:H8");
    const rkTitle = ws1.getCell("A8");
    rkTitle.value = "PRODUTIVIDADE CONTROL DESK — QUEM TRATOU E QUANTAS TRATATIVAS";
    rkTitle.font = { name: "Calibri", size: 11, bold: true, color: { argb: C_NAVY } };

    const rkHeaders = [
      "Responsável",
      "Total Tratadas",
      "Resolvidos",
      "Acompanh.",
      "Em Andamento",
      "Escalonado N2",
      "Aguardando",
      "Enviadas Discord",
    ];
    const rkHeaderRow = ws1.getRow(9);
    rkHeaderRow.height = 24;
    rkHeaders.forEach((h, i) => {
      const c = rkHeaderRow.getCell(i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill(C_NAVY);
      c.alignment = { horizontal: i === 0 ? "left" : "center", vertical: "middle", wrapText: true };
      c.border = thinBorder;
    });

    let rr = 10;
    ranking.forEach((item, idx) => {
      const row = ws1.getRow(rr);
      row.height = 22;
      const bg = idx % 2 === 0 ? C_WHITE : C_ZEBRA;
      const vals = [
        item.name,
        item.total,
        item.resolvido,
        item.em_acompanhamento,
        item.em_andamento,
        item.escalonado,
        item.aguardando_cliente,
        item.discordSent,
      ];
      vals.forEach((v, i) => {
        const c = row.getCell(i + 1);
        c.value = v;
        c.font = {
          name: "Calibri",
          size: 10,
          bold: i === 0 || i === 1,
          color: { argb: i === 1 && item.total > 0 ? C_EMERALD_TXT : C_NAVY },
        };
        c.fill = solidFill(bg);
        c.alignment = { horizontal: i === 0 ? "left" : "center", vertical: "middle" };
        c.border = thinBorder;
      });
      rr++;
    });

    // Linha TOTAL
    const totRow = ws1.getRow(rr);
    totRow.height = 24;
    [
      "TOTAL TRATADO",
      totalTreated,
      statusCount.resolvido,
      statusCount.em_acompanhamento,
      statusCount.em_andamento,
      statusCount.escalonado,
      statusCount.aguardando_cliente,
      statusCount.discordSent,
    ].forEach((v, i) => {
      const c = totRow.getCell(i + 1);
      c.value = v;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
      c.fill = solidFill("FFE2E8F0");
      c.alignment = { horizontal: i === 0 ? "left" : "center", vertical: "middle" };
      c.border = thinBorder;
    });

    [26, 15, 13, 15, 15, 18, 16, 15].forEach((w, idx) => {
      ws1.getColumn(idx + 1).width = w;
    });

    // ==================== ABA 2: TRATADOS ====================
    const ws2 = wb.addWorksheet(`Tratados (${totalTreated})`, {
      views: [{ state: "frozen", ySplit: 4 }],
    });

    ws2.mergeCells("A1:R1");
    const t2 = ws2.getCell("A1");
    t2.value = `CLIENTES TRATADOS PELO CONTROL DESK — ${fmtBrDate(dateIso)} (${totalTreated} registro(s))`;
    t2.font = { name: "Calibri", size: 14, bold: true, color: { argb: C_WHITE } };
    t2.fill = solidFill(C_EMERALD_DARK);
    t2.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
    ws2.getRow(1).height = 28;

    ws2.mergeCells("A2:R2");
    const s2 = ws2.getCell("A2");
    s2.value = `Resolvidos: ${statusCount.resolvido}  ·  Em Acompanhamento: ${statusCount.em_acompanhamento}  ·  Retornaram no Dia: ${statusCount.returned}  ·  Em Andamento: ${statusCount.em_andamento}  ·  Escalonados N2: ${statusCount.escalonado}`;
    s2.font = { name: "Calibri", size: 10, italic: true, color: { argb: C_EMERALD_TXT } };
    s2.fill = solidFill(C_EMERALD_BG);
    s2.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
    ws2.getRow(2).height = 20;

    ws2.getRow(3).height = 8;

    const treatedHeaders = [
      "Cliente",
      "ID",
      "Cidade/UF",
      "Contatos",
      "Lig. TV",
      "Chat/Cham.",
      "Canais",
      "Atendente",
      "Motivo do Rechamado",
      "Status",
      "Retornou no Dia?",
      "Quem Tratou (Control Desk)",
      "Tags de Ação",
      "Ação Tomada",
      "Resultado / Próximo Passo",
      "Hora Tratativa",
      "Discord Enviado",
      "Destinatários Discord",
    ];
    const h2 = ws2.getRow(4);
    h2.height = 26;
    treatedHeaders.forEach((h, i) => {
      const c = h2.getCell(i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill(C_NAVY);
      c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      c.border = thinBorder;
    });

    if (treatedList.length === 0) {
      ws2.mergeCells("A5:R5");
      const empty = ws2.getCell("A5");
      empty.value = "Nenhuma tratativa registrada ainda nesta data.";
      empty.font = { name: "Calibri", size: 11, italic: true, color: { argb: "FF64748B" } };
      empty.alignment = { horizontal: "center", vertical: "middle" };
      ws2.getRow(5).height = 26;
    } else {
      treatedList.forEach(({ radar, tr }, idx) => {
        const rNum = 5 + idx;
        const row = ws2.getRow(rNum);
        const bg = idx % 2 === 0 ? C_WHITE : C_ZEBRA;
        const st = statusMeta(tr.status);
        const channels = toStringList(tr.channels).map(channelPt).join(" + ");
        const tags = toStringList(tr.action_tags).join(", ");
        const discordTargets = toStringList(tr.discord_notified_targets).join(", ");
        const returned = Boolean(tr.returned_after_resolved);
        const cycleNum = Number(tr.cycle_number ?? 1);
        const clientLabel =
          cycleNum > 1 ? `${tr.client_name} (${cycleNum}ª tratativa)` : tr.client_name;
        const baseCnt = Math.max(
          Number(tr.baseline_entries_count ?? 0),
          Number(tr.entries_count ?? 0)
        );
        const retCnt = Number(tr.returned_entries_count ?? tr.entries_count ?? 0);
        const returnedTxt = returned
          ? tr.return_handled_at
            ? `SIM (Re-tratado · ${baseCnt}× → ${retCnt}×)`
            : `SIM — PENDENTE (${baseCnt}× → ${retCnt}×)`
          : "Não";

        const vals = [
          clientLabel,
          tr.client_id || radar?.clientId || "",
          tr.city_uf || radar?.cityUf || "",
          tr.entries_count,
          tr.tv_calls_today,
          tr.tv_tickets_today,
          channels,
          tr.current_handler || radar?.currentHandler || "",
          tr.primary_reason || radar?.primaryReason || "",
          st.label,
          returnedTxt,
          tr.responsible_name,
          tags,
          tr.action_taken,
          tr.resolution_note || "",
          fmtBrtTime(tr.updated_at),
          tr.discord_notified_at ? fmtBrtTime(tr.discord_notified_at) : "Não",
          discordTargets,
        ];
        vals.forEach((v, ci) => {
          const c = row.getCell(ci + 1);
          c.value = v;
          const isStatus = ci === 9;
          const isReturnedCol = ci === 10;
          const isCenter = [1, 3, 4, 5, 10, 15, 16].includes(ci);
          c.font = {
            name: "Calibri",
            size: 10,
            bold: ci === 0 || ci === 11 || isStatus || (isReturnedCol && returned),
            color: {
              argb: isStatus
                ? st.fg
                : isReturnedCol && returned
                  ? C_ROSE_TXT
                  : C_NAVY,
            },
          };
          c.fill = solidFill(
            isStatus
              ? st.bg
              : isReturnedCol && returned
                ? C_ROSE_BG
                : bg
          );
          c.alignment = {
            horizontal: isCenter || isStatus ? "center" : "left",
            vertical: "middle",
            wrapText: true,
          };
          c.border = thinBorder;
        });
        row.height = Math.max(24, Math.min(72, Math.ceil(tr.action_taken.length / 50) * 16 + 10));
      });
    }

    ws2.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: Math.max(4, 4 + treatedList.length), column: 18 },
    };
    [30, 10, 18, 10, 9, 11, 20, 18, 32, 18, 16, 22, 26, 40, 28, 16, 16, 22].forEach(
      (w, idx) => {
        ws2.getColumn(idx + 1).width = w;
      }
    );

    // ==================== ABA 3: FALTAM TRATAR ====================
    const ws3 = wb.addWorksheet(`Faltam Tratar (${totalPending})`, {
      views: [{ state: "frozen", ySplit: 4 }],
    });

    ws3.mergeCells("A1:M1");
    const t3 = ws3.getCell("A1");
    t3.value = `CLIENTES QUE FALTAM TRATAR — ${fmtBrDate(dateIso)} (${totalPending} pendente(s))`;
    t3.font = { name: "Calibri", size: 14, bold: true, color: { argb: C_WHITE } };
    t3.fill = solidFill(totalPending > 0 ? C_AMBER_DARK : C_EMERALD_DARK);
    t3.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
    ws3.getRow(1).height = 28;

    ws3.mergeCells("A2:M2");
    const s3 = ws3.getCell("A2");
    s3.value =
      totalPending > 0
        ? "Ordenados por prioridade: Ao Vivo agora → 3× ou mais contatos → Chat + Telefone → Demais pendentes."
        : "Excelente! 100% dos rechamados identificados hoje já receberam tratativa do Control Desk.";
    s3.font = {
      name: "Calibri",
      size: 10,
      italic: true,
      color: { argb: totalPending > 0 ? C_AMBER_TXT : C_EMERALD_TXT },
    };
    s3.fill = solidFill(totalPending > 0 ? C_AMBER_BG : C_EMERALD_BG);
    s3.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
    ws3.getRow(2).height = 20;

    ws3.getRow(3).height = 8;

    const pendingHeaders = [
      "Prioridade",
      "Cliente",
      "ID",
      "Cidade/UF",
      "Contatos",
      "Lig. TV",
      "Chat/Cham.",
      "Canais",
      "Atendente Atual",
      "OCs Abertas",
      "Motivo Principal",
      "Resumo do Problema",
      "Janela (1º → Último)",
    ];
    const h3 = ws3.getRow(4);
    h3.height = 26;
    pendingHeaders.forEach((h, i) => {
      const c = h3.getCell(i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill(C_NAVY);
      c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      c.border = thinBorder;
    });

    if (pendingList.length === 0) {
      ws3.mergeCells("A5:M5");
      const doneCell = ws3.getCell("A5");
      doneCell.value = "🎉 Parabéns! Nenhum cliente pendente de tratativa nesta data.";
      doneCell.font = { name: "Calibri", size: 12, bold: true, color: { argb: C_EMERALD_TXT } };
      doneCell.fill = solidFill(C_EMERALD_BG);
      doneCell.alignment = { horizontal: "center", vertical: "middle" };
      ws3.getRow(5).height = 30;
    } else {
      pendingList.forEach((p, idx) => {
        const row = ws3.getRow(5 + idx);
        const bg = idx % 2 === 0 ? C_WHITE : C_ZEBRA;
        const isLive = Boolean(p.inLiveCallNow || p.inLiveChatNow);
        const prioLabel = p.isReturnPending
          ? `RETORNO (${p.nextCycle || 2}ª)`
          : isLive
            ? "AO VIVO AGORA"
            : p.entriesCount >= 3
              ? "ALTA (3×+)"
              : p.crossedChatAndPhone
                ? "ALTA (Chat+Tel)"
                : "NORMAL";
        const prioBg = p.isReturnPending || isLive
          ? C_ROSE_BG
          : p.entriesCount >= 3 || p.crossedChatAndPhone
            ? C_AMBER_BG
            : C_SKY_BG;
        const prioFg = p.isReturnPending || isLive
          ? C_ROSE_TXT
          : p.entriesCount >= 3 || p.crossedChatAndPhone
            ? C_AMBER_TXT
            : C_SKY_TXT;

        const vals = [
          prioLabel,
          p.clientName,
          p.clientId || "",
          p.cityUf || "",
          p.entriesCount,
          p.tvCallsToday ?? 0,
          p.tvTicketsToday ?? 0,
          (p.channels || []).map(channelPt).join(" + "),
          p.currentHandler || "",
          p.openOcsCount ?? 0,
          p.primaryReason || "",
          p.problemSummary || "",
          `${p.firstTime || "--:--"} → ${p.lastTime || "--:--"}`,
        ];
        vals.forEach((v, ci) => {
          const c = row.getCell(ci + 1);
          c.value = v;
          const isPrio = ci === 0;
          const isCenter = [2, 4, 5, 6, 9, 12].includes(ci);
          c.font = {
            name: "Calibri",
            size: 10,
            bold: isPrio || ci === 1,
            color: { argb: isPrio ? prioFg : C_NAVY },
          };
          c.fill = solidFill(isPrio ? prioBg : bg);
          c.alignment = {
            horizontal: isCenter || isPrio ? "center" : "left",
            vertical: "middle",
            wrapText: true,
          };
          c.border = thinBorder;
        });
        row.height = 28;
      });
    }

    ws3.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: Math.max(4, 4 + pendingList.length), column: 13 },
    };
    [16, 30, 10, 18, 10, 9, 11, 20, 18, 11, 34, 40, 18].forEach((w, idx) => {
      ws3.getColumn(idx + 1).width = w;
    });

    const buffer = await wb.xlsx.writeBuffer();
    const uint8 = new Uint8Array(buffer as ArrayBuffer);

    return new NextResponse(uint8, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="rechamados_controldesk_${dateIso}.xlsx"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao gerar planilha Excel (.xlsx).",
      },
      { status: 500 }
    );
  }
}
