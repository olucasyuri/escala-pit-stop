import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import ExcelJS from "exceljs";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { getServerSessionUser } from "@/lib/authSession";
import { createSeedWorkspaceState, INITIAL_WEEK_MONDAY } from "@/lib/seedData";
import {
  ABSENCE_REASON_META,
  buildShiftMap,
  computeDayCapacity,
  findAbsenceForPersonOnDate,
  formatBrDate,
  formatDayMonth,
  formatMinutesAsHours,
  getWeekDays,
  minutesToTime,
  resolveAgentShiftForDate,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import type {
  AbsenceReasonType,
  AnalyticsSettings,
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  ControlDeskSaturdayShift,
  PauseBlock,
  SectorType,
  ShiftPeriod,
  TeamAbsence,
} from "@/types/schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

const WEEKDAY_FULL: Record<number, string> = {
  1: "Segunda-feira",
  2: "Terça-feira",
  3: "Quarta-feira",
  4: "Quinta-feira",
  5: "Sexta-feira",
  6: "Sábado",
};

const PERIOD_STYLES: Record<string, { bg: string; fg: string; label: string }> = {
  manhã: { bg: "FFE0F2FE", fg: "FF075985", label: "Manhã" },
  tarde: { bg: "FFE0E7FF", fg: "FF3730A3", label: "Tarde" },
  estagiário: { bg: "FFCCFBF1", fg: "FF115E59", label: "Estagiário" },
};

const C_NAVY = "FF1B283B";
const C_BLUE = "FF235282";
const C_SUB = "FFDCEEFF";
const C_SKY = "FFF0F9FF";
const C_SKY_TXT = "FF0C4A6E";
const C_ZEBRA = "FFF8FAFC";
const C_WHITE = "FFFFFFFF";
const C_FOLGA_BG = "FFFEF3C7";
const C_FOLGA_TXT = "FF92400E";
const C_OFF_BG = "FFFFE4E6";
const C_OFF_TXT = "FFBE123C";
const C_SAT_BG = "FFEFF6FF";
const C_SAT_DIFF_BG = "FFDBEAFE";
const C_SAT_DIFF_TXT = "FF1E3A8A";
const C_EMERALD_BG = "FFDCFCE7";
const C_EMERALD_TXT = "FF166534";
const C_SLATE_BG = "FFF1F5F9";
const C_SLATE_TXT = "FF475569";
const C_BORDER = "FFCBD5E1";

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: C_BORDER } },
  bottom: { style: "thin", color: { argb: C_BORDER } },
  left: { style: "thin", color: { argb: C_BORDER } },
  right: { style: "thin", color: { argb: C_BORDER } },
};

const headerBorder: Partial<ExcelJS.Borders> = {
  top: { style: "medium", color: { argb: C_NAVY } },
  bottom: { style: "medium", color: { argb: C_NAVY } },
  left: { style: "thin", color: { argb: C_BORDER } },
  right: { style: "thin", color: { argb: C_BORDER } },
};

function solidFill(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function colLetter(colIdx: number): string {
  let n = colIdx;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function computePauseRanges(startHhmm: string | null, pauses: PauseBlock[]) {
  if (!startHhmm || !pauses || pauses.length === 0) return [];
  const s0 = timeToMinutes(startHhmm);
  return [...pauses]
    .sort((a, b) => a.startMinuteOffset - b.startMinuteOffset)
    .map((p) => {
      const ps = s0 + p.startMinuteOffset;
      const pe = ps + p.durationMinutes;
      return {
        label: p.label,
        range: `${minutesToTime(ps)} – ${minutesToTime(pe)}`,
        dur: p.durationMinutes,
      };
    });
}

function normalizeDemandMap(
  raw: unknown,
  fallback: Record<number, number>
): Record<number, number> {
  if (!raw || typeof raw !== "object") return { ...fallback };
  const out: Record<number, number> = { ...fallback };
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const h = Number(k);
    const val = Number(v);
    if (!Number.isNaN(h) && !Number.isNaN(val)) out[h] = val;
  }
  return out;
}

async function fetchLiveData(): Promise<{
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  settings: AnalyticsSettings;
  absences: TeamAbsence[];
  cdMembers: ControlDeskMember[];
  cdShifts: ControlDeskSaturdayShift[];
}> {
  const supabase = createNoStoreSupabaseClient();
  const fallback = createSeedWorkspaceState();

  if (!supabase) {
    return {
      agents: fallback.agents,
      shifts: fallback.shifts,
      settings: fallback.settings,
      absences: fallback.absences,
      cdMembers: fallback.controlDeskMembers,
      cdShifts: fallback.controlDeskShifts,
    };
  }

  const [agentsRes, shiftsRes, settingsRes, absencesRes, cdMembersRes, cdShiftsRes] =
    await Promise.all([
      supabase
        .from("cc_agents")
        .select("*")
        .eq("active", true)
        .order("sort_order", { ascending: true }),
      supabase.from("cc_shifts").select("*"),
      supabase.from("cc_settings").select("*").eq("id", "default").maybeSingle(),
      supabase.from("team_absences").select("*"),
      supabase
        .from("cd_members")
        .select("*")
        .eq("active", true)
        .order("sort_order", { ascending: true }),
      supabase.from("cd_saturday_shifts").select("*"),
    ]);

  if (agentsRes.error || !agentsRes.data || agentsRes.data.length === 0) {
    return {
      agents: fallback.agents,
      shifts: fallback.shifts,
      settings: fallback.settings,
      absences: fallback.absences,
      cdMembers: fallback.controlDeskMembers,
      cdShifts: fallback.controlDeskShifts,
    };
  }

  const agents: CallCenterAgent[] = agentsRes.data.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    period: (row.period as ShiftPeriod) || "manhã",
    dailyMinutes: Number(row.daily_minutes ?? 432),
    defaultStart: String(row.default_start ?? "08:00"),
    defaultEnd: String(row.default_end ?? "15:12"),
    saturdayStart: String(row.saturday_start ?? "08:00"),
    saturdayEnd: String(row.saturday_end ?? "15:12"),
    defaultOffWeekday: Number(row.default_off_weekday ?? 6),
    pauses: Array.isArray(row.pauses_json) ? (row.pauses_json as PauseBlock[]) : [],
    saturdayPauses: Array.isArray(row.saturday_pauses_json)
      ? (row.saturday_pauses_json as PauseBlock[])
      : null,
    active: Boolean(row.active ?? true),
    sortOrder: Number(row.sort_order ?? 1),
  }));

  const shifts: CallCenterShift[] = (shiftsRes.data || []).map((row) => ({
    id: String(row.id),
    agentId: String(row.agent_id),
    shiftDate: String(row.shift_date),
    isOff: Boolean(row.is_off),
    startTime: row.start_time ? String(row.start_time) : null,
    endTime: row.end_time ? String(row.end_time) : null,
    customPauses: Array.isArray(row.custom_pauses_json)
      ? (row.custom_pauses_json as PauseBlock[])
      : null,
  }));

  const stRow = settingsRes.data;
  const settings: AnalyticsSettings = stRow
    ? {
        id: "default",
        tmaMinutes: Number(stRow.tma_minutes ?? 10),
        discountPauses: Boolean(stRow.discount_pauses ?? true),
        occupancyRate: Number(stRow.occupancy_rate ?? 1),
        hourlyDemand: normalizeDemandMap(
          stRow.hourly_demand_json,
          fallback.settings.hourlyDemand
        ),
        saturdayHourlyDemand: normalizeDemandMap(
          stRow.saturday_hourly_demand_json,
          fallback.settings.saturdayHourlyDemand
        ),
      }
    : fallback.settings;

  const absences: TeamAbsence[] = !absencesRes.error
    ? (absencesRes.data || []).map((row) => ({
        id: String(row.id),
        personId: String(row.person_id),
        personName: String(row.person_name),
        sector: (row.sector as SectorType) || "call_center",
        reasonType: (row.reason_type as AbsenceReasonType) || "outro",
        reasonDetail: row.reason_detail ? String(row.reason_detail) : "",
        startDate: String(row.start_date),
        endDate: String(row.end_date),
        impactSchedule: Boolean(row.impact_schedule ?? true),
        createdAt: String(row.created_at ?? new Date().toISOString()),
      }))
    : [];

  const cdMembers: ControlDeskMember[] = (cdMembersRes.data || []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    defaultSchedule: String(row.default_schedule ?? "08h às 18h"),
    active: Boolean(row.active ?? true),
    sortOrder: Number(row.sort_order ?? 1),
  }));

  const cdShifts: ControlDeskSaturdayShift[] = (cdShiftsRes.data || []).map((row) => ({
    id: String(row.id),
    memberId: String(row.member_id),
    saturdayDate: String(row.saturday_date),
    works: Boolean(row.works),
    compOffDate: row.comp_off_date ? String(row.comp_off_date) : null,
    notes: row.notes ? String(row.notes) : null,
  }));

  return { agents, shifts, settings, absences, cdMembers, cdShifts };
}

export async function GET(request: NextRequest) {
  noStore();
  const sessionUser = getServerSessionUser();
  if (!sessionUser) {
    return NextResponse.json(
      { error: "Autenticação necessária para baixar a escala." },
      { status: 401 }
    );
  }
  try {
    const weekParam = request.nextUrl.searchParams.get("week");
    const weekMonday =
      weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam)
        ? weekParam
        : INITIAL_WEEK_MONDAY;

    const { agents, shifts, settings, absences, cdMembers, cdShifts } =
      await fetchLiveData();
    const weekDays = getWeekDays(weekMonday);
    const satDay = weekDays[5];
    const shiftMap = buildShiftMap(shifts);

    const sortedAgents = [...agents].sort((a, b) => {
      const sDiff = timeToMinutes(a.defaultStart) - timeToMinutes(b.defaultStart);
      if (sDiff !== 0) return sDiff;
      const eDiff = timeToMinutes(a.defaultEnd) - timeToMinutes(b.defaultEnd);
      if (eDiff !== 0) return eDiff;
      const aP = a.pauses[0]?.startMinuteOffset ?? 9999;
      const bP = b.pauses[0]?.startMinuteOffset ?? 9999;
      if (aP !== bP) return aP - bP;
      return a.name.localeCompare(b.name, "pt-BR");
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = "Central de Gestão — Call Center & Control Desk";
    wb.created = new Date();

    // ========================================================================
    // ABA 1: Escala Call Center (com OFF e destaque de horário diferente no Sáb)
    // ========================================================================
    const ws1 = wb.addWorksheet("Escala Call Center", {
      views: [{ showGridLines: false, state: "frozen", xSplit: 2, ySplit: 4 }],
      pageSetup: {
        orientation: "landscape",
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
      },
    });

    const rangeSubtitle = `Semana de ${formatBrDate(weekDays[0].date)} a ${formatBrDate(
      satDay.date
    )}  |  Jornada Padrão: 07:12  |  Pausas NR-17: 10-20-10  |  * Sábado destacado em azul indica horário diferente da semana`;

    ws1.mergeCells("A1:M1");
    ws1.getCell("A1").value = "ESCALA SEMANAL 5×2 — CALL CENTER (TELE)";
    ws1.getCell("A1").font = { name: "Calibri", size: 15, bold: true, color: { argb: C_WHITE } };
    ws1.getCell("A1").fill = solidFill(C_NAVY);
    ws1.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    ws1.getRow(1).height = 32;

    ws1.mergeCells("A2:M2");
    ws1.getCell("A2").value = rangeSubtitle;
    ws1.getCell("A2").font = { name: "Calibri", size: 10, italic: true, color: { argb: "FFE2E8F0" } };
    ws1.getCell("A2").fill = solidFill(C_NAVY);
    ws1.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };
    ws1.getRow(2).height = 20;
    ws1.getRow(3).height = 8;

    const headers1 = [
      "Colaborador",
      "Turno",
      ...weekDays.map((d) => `${d.fullLabel.split("-")[0]}\n${d.dayMonth}`),
      "Folga / OFF\nna Semana",
      "Dias",
      "1ª Pausa\nSeg–Sex",
      "Lanche\nSeg–Sex",
      "2ª Pausa\nSeg–Sex",
    ];
    ws1.getRow(4).height = 30;
    headers1.forEach((h, i) => {
      const c = ws1.getCell(4, i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill(i === 7 ? "FF1E40AF" : i + 1 <= 10 ? C_BLUE : "FF0F4C81");
      c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      c.border = headerBorder;
    });

    const startRow = 5;
    sortedAgents.forEach((a, idx) => {
      const r = startRow + idx;
      ws1.getRow(r).height = 24;
      const rowBg = idx % 2 === 0 ? C_WHITE : C_ZEBRA;

      const cName = ws1.getCell(r, 1);
      cName.value = a.name;
      cName.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_NAVY } };
      cName.fill = solidFill(rowBg);
      cName.alignment = { horizontal: "left", vertical: "middle" };
      cName.border = thinBorder;

      const ps = PERIOD_STYLES[a.period] || { bg: C_SLATE_BG, fg: C_SLATE_TXT, label: a.period };
      const cPer = ws1.getCell(r, 2);
      cPer.value = ps.label;
      cPer.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: ps.fg } };
      cPer.fill = solidFill(ps.bg);
      cPer.alignment = { horizontal: "center", vertical: "middle" };
      cPer.border = thinBorder;

      const offSummary: string[] = [];
      let workDaysCount = 0;

      weekDays.forEach((d, dIdx) => {
        const cell = ws1.getCell(r, 3 + dIdx);
        cell.border = thinBorder;
        cell.alignment = { horizontal: "center", vertical: "middle" };

        const activeOff = findAbsenceForPersonOnDate(a.id, d.date, absences, true);
        if (activeOff) {
          const meta = ABSENCE_REASON_META[activeOff.reasonType];
          cell.value = `OFF (${meta.shortLabel})`;
          cell.font = { name: "Calibri", size: 9, bold: true, color: { argb: C_OFF_TXT } };
          cell.fill = solidFill(C_OFF_BG);
          offSummary.push(`${d.shortLabel} (${meta.shortLabel})`);
          return;
        }

        const sh = resolveAgentShiftForDate(a, d.date, d.weekday, shiftMap);
        if (sh.isOff || !sh.startTime || !sh.endTime) {
          cell.value = "FOLGA";
          cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_FOLGA_TXT } };
          cell.fill = solidFill(C_FOLGA_BG);
          offSummary.push(d.fullLabel.split("-")[0]);
        } else {
          workDaysCount++;
          const isDiffSat =
            d.isSaturday &&
            (sh.startTime !== a.defaultStart || sh.endTime !== a.defaultEnd);
          cell.value = isDiffSat
            ? `${sh.startTime} – ${sh.endTime} *`
            : `${sh.startTime} – ${sh.endTime}`;
          cell.font = {
            name: "Calibri",
            size: 10,
            bold: true,
            color: { argb: isDiffSat ? C_SAT_DIFF_TXT : C_NAVY },
          };
          cell.fill = solidFill(
            isDiffSat ? C_SAT_DIFF_BG : d.isSaturday ? C_SAT_BG : rowBg
          );
        }
      });

      const cOff = ws1.getCell(r, 9);
      cOff.value = offSummary.join(", ") || "—";
      cOff.font = { name: "Calibri", size: 9, bold: true, color: { argb: C_FOLGA_TXT } };
      cOff.fill = solidFill(rowBg);
      cOff.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cOff.border = thinBorder;

      const cDays = ws1.getCell(r, 10);
      cDays.value = {
        formula: `COUNTIFS(C${r}:H${r},"<>FOLGA",C${r}:H${r},"<>OFF*")`,
      };
      cDays.font = {
        name: "Calibri",
        size: 10.5,
        bold: true,
        color: { argb: workDaysCount === 5 ? C_EMERALD_TXT : C_FOLGA_TXT },
      };
      cDays.fill = solidFill(workDaysCount === 5 ? C_EMERALD_BG : C_FOLGA_BG);
      cDays.alignment = { horizontal: "center", vertical: "middle" };
      cDays.border = thinBorder;

      const pauses = computePauseRanges(a.defaultStart, a.pauses);
      const pVals =
        pauses.length === 1
          ? ["—", `${pauses[0].range} (${pauses[0].dur}m)`, "—"]
          : [
              pauses[0]?.range || "—",
              pauses[1]?.range || "—",
              pauses[2]?.range || "—",
            ];
      pVals.forEach((pv, pIdx) => {
        const cp = ws1.getCell(r, 11 + pIdx);
        cp.value = pv;
        cp.font = { name: "Calibri", size: 9.5, color: { argb: C_SKY_TXT } };
        cp.fill = solidFill(C_SKY);
        cp.alignment = { horizontal: "center", vertical: "middle" };
        cp.border = thinBorder;
      });
    });

    const endRow = startRow + sortedAgents.length - 1;
    const rEsc = endRow + 1;
    const rOff = endRow + 2;
    ws1.getRow(rEsc).height = 24;
    ws1.getRow(rOff).height = 22;

    ws1.mergeCells(`A${rEsc}:B${rEsc}`);
    ws1.getCell(`A${rEsc}`).value = "Total Escalados no Dia";
    ws1.getCell(`A${rEsc}`).font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
    ws1.getCell(`A${rEsc}`).alignment = { horizontal: "left", vertical: "middle" };

    ws1.mergeCells(`A${rOff}:B${rOff}`);
    ws1.getCell(`A${rOff}`).value = "Folgas + OFF no Dia";
    ws1.getCell(`A${rOff}`).font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_FOLGA_TXT } };
    ws1.getCell(`A${rOff}`).alignment = { horizontal: "left", vertical: "middle" };

    for (let c = 1; c <= 13; c++) {
      ws1.getCell(rEsc, c).fill = solidFill(C_SUB);
      ws1.getCell(rEsc, c).border = headerBorder;
      ws1.getCell(rOff, c).fill = solidFill(c <= 8 ? C_FOLGA_BG : C_SLATE_BG);
      ws1.getCell(rOff, c).border = thinBorder;
    }

    for (let d = 0; d < 6; d++) {
      const col = 3 + d;
      const ltr = colLetter(col);
      const ce = ws1.getCell(rEsc, col);
      ce.value = {
        formula: `COUNTIFS(${ltr}${startRow}:${ltr}${endRow},"<>FOLGA",${ltr}${startRow}:${ltr}${endRow},"<>OFF*")`,
      };
      ce.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
      ce.alignment = { horizontal: "center", vertical: "middle" };

      const co = ws1.getCell(rOff, col);
      co.value = {
        formula: `COUNTIF(${ltr}${startRow}:${ltr}${endRow},"FOLGA")+COUNTIF(${ltr}${startRow}:${ltr}${endRow},"OFF*")`,
      };
      co.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_FOLGA_TXT } };
      co.alignment = { horizontal: "center", vertical: "middle" };
    }

    const cSum = ws1.getCell(rEsc, 10);
    cSum.value = { formula: `SUM(J${startRow}:J${endRow})` };
    cSum.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
    cSum.alignment = { horizontal: "center", vertical: "middle" };

    const rNote = rOff + 2;
    ws1.mergeCells(`A${rNote}:M${rNote}`);
    ws1.getCell(`A${rNote}`).value =
      "ATENÇÃO SÁBADO (*): Células em azul na coluna Sábado indicam horário especial diferente da semana. Consulte a aba 'Operação Sábado' para ver todos os horários e pausas exatas 10-20-10 do sábado!";
    ws1.getCell(`A${rNote}`).font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_SAT_DIFF_TXT } };
    ws1.getCell(`A${rNote}`).fill = solidFill(C_SAT_DIFF_BG);
    ws1.getCell(`A${rNote}`).alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    ws1.getRow(rNote).height = 26;

    [20, 12, 15, 15, 15, 15, 15, 16, 16, 7.5, 14.5, 16, 14.5].forEach((w, idx) => {
      ws1.getColumn(idx + 1).width = w;
    });

    // ========================================================================
    // ABA 2 (DESTAQUE!): Operação Sábado — Horários Especiais, Pausas & TMA
    // ========================================================================
    const wsSat = wb.addWorksheet("Operação Sábado", {
      views: [{ showGridLines: false, state: "frozen", xSplit: 2, ySplit: 5 }],
      pageSetup: {
        orientation: "landscape",
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
      },
    });

    wsSat.mergeCells("A1:K1");
    wsSat.getCell("A1").value = `OPERAÇÃO DE SÁBADO (${formatBrDate(
      satDay.date
    )}) — HORÁRIOS ESPECIAIS E PAUSAS 10-20-10`;
    wsSat.getCell("A1").font = { name: "Calibri", size: 15, bold: true, color: { argb: C_WHITE } };
    wsSat.getCell("A1").fill = solidFill("FF1E3A8A");
    wsSat.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    wsSat.getRow(1).height = 34;

    wsSat.mergeCells("A2:K2");
    wsSat.getCell("A2").value =
      "Aba exclusiva do sábado: destaque para quem muda de horário em relação à semana, pausas 10-20-10 exatas do sábado e capacidade por hora";
    wsSat.getCell("A2").font = { name: "Calibri", size: 10, italic: true, color: { argb: "FFDBEAFE" } };
    wsSat.getCell("A2").fill = solidFill("FF1E3A8A");
    wsSat.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };
    wsSat.getRow(2).height = 20;
    wsSat.getRow(3).height = 8;

    wsSat.mergeCells("A4:K4");
    wsSat.getCell("A4").value = "1. COLABORADORES ESCALADOS NO SÁBADO (ORDENADO POR HORÁRIO DE ENTRADA)";
    wsSat.getCell("A4").font = { name: "Calibri", size: 11, bold: true, color: { argb: C_WHITE } };
    wsSat.getCell("A4").fill = solidFill(C_NAVY);
    wsSat.getCell("A4").alignment = { horizontal: "left", vertical: "middle" };
    wsSat.getRow(4).height = 24;

    const satHeaders = [
      "Colaborador",
      "Turno\nSemana",
      "Horário\nSeg–Sex",
      "Horário\nSÁBADO",
      "Alteração de\nHorário",
      "1ª Pausa Sáb.\n(10 min)",
      "Lanche Sáb.\n(20 min)",
      "2ª Pausa Sáb.\n(10 min)",
      "Total\nPausas",
      "Tempo\nEfetivo",
      "Cap. Dia\n(lig.)",
    ];
    wsSat.getRow(5).height = 30;
    satHeaders.forEach((h, i) => {
      const c = wsSat.getCell(5, i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill(i === 3 ? "FF1D4ED8" : i >= 5 && i <= 7 ? "FF0F4C81" : C_BLUE);
      c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      c.border = headerBorder;
    });

    const satReport = computeDayCapacity(agents, satDay, shiftMap, settings, absences);
    const satOffList: { agent: CallCenterAgent; reason: string }[] = [];

    for (const a of sortedAgents) {
      const offAb = findAbsenceForPersonOnDate(a.id, satDay.date, absences, true);
      if (offAb) {
        satOffList.push({
          agent: a,
          reason: `OFF — ${ABSENCE_REASON_META[offAb.reasonType].label}`,
        });
        continue;
      }
      const sh = resolveAgentShiftForDate(a, satDay.date, 6, shiftMap);
      if (sh.isOff || !sh.startTime || !sh.endTime) {
        satOffList.push({ agent: a, reason: "Folga 5×2" });
      }
    }

    let rS = 6;
    satReport.timeline.forEach((row, idx) => {
      wsSat.getRow(rS).height = 24;
      const bg = idx % 2 === 0 ? C_WHITE : C_ZEBRA;
      const a = row.agent;
      const ps = PERIOD_STYLES[a.period] || { bg: C_SLATE_BG, fg: C_SLATE_TXT, label: a.period };
      const satRange = `${row.shift.startTime} – ${row.shift.endTime}`;
      const weekRange = `${a.defaultStart} – ${a.defaultEnd}`;
      const isDifferent =
        row.shift.startTime !== a.defaultStart || row.shift.endTime !== a.defaultEnd;

      const p1 = row.pauses[0] ? `${row.pauses[0].startLabel} – ${row.pauses[0].endLabel}` : "—";
      const p2 = row.pauses[1] ? `${row.pauses[1].startLabel} – ${row.pauses[1].endLabel}` : "—";
      const p3 = row.pauses[2] ? `${row.pauses[2].startLabel} – ${row.pauses[2].endLabel}` : "—";

      const vals = [
        a.name,
        ps.label,
        weekRange,
        satRange,
        isDifferent ? "HORÁRIO ESPECIAL" : "Mesmo horário",
        p1,
        p2,
        p3,
        `${row.totalPauseMinutes} min`,
        formatMinutesAsHours(row.effectiveMinutes),
        Number(row.dailyCallsCapacity.toFixed(1)),
      ];

      vals.forEach((v, i) => {
        const c = wsSat.getCell(rS, i + 1);
        c.value = v;
        c.border = thinBorder;
        c.alignment = { horizontal: i === 0 ? "left" : "center", vertical: "middle" };

        if (i === 0) {
          c.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_NAVY } };
          c.fill = solidFill(bg);
        } else if (i === 1) {
          c.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: ps.fg } };
          c.fill = solidFill(ps.bg);
        } else if (i === 2) {
          c.font = { name: "Calibri", size: 9.5, color: { argb: C_SLATE_TXT } };
          c.fill = solidFill(bg);
        } else if (i === 3) {
          c.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_SAT_DIFF_TXT } };
          c.fill = solidFill(C_SAT_DIFF_BG);
        } else if (i === 4) {
          c.font = {
            name: "Calibri",
            size: 9,
            bold: true,
            color: { argb: isDifferent ? C_FOLGA_TXT : C_EMERALD_TXT },
          };
          c.fill = solidFill(isDifferent ? C_FOLGA_BG : C_EMERALD_BG);
        } else if (i >= 5 && i <= 7) {
          c.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_SKY_TXT } };
          c.fill = solidFill(C_SKY);
        } else if (i === 10) {
          c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
          c.fill = solidFill(C_SUB);
        } else {
          c.font = { name: "Calibri", size: 9.5, color: { argb: C_NAVY } };
          c.fill = solidFill(bg);
        }
      });
      rS++;
    });

    // Totalizador Sábado
    wsSat.getRow(rS).height = 24;
    wsSat.mergeCells(`A${rS}:C${rS}`);
    wsSat.getCell(`A${rS}`).value = `Total Escalados no Sábado: ${satReport.scheduledCount} operadores`;
    wsSat.getCell(`A${rS}`).font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
    wsSat.getCell(`A${rS}`).alignment = { horizontal: "left", vertical: "middle" };
    for (let c = 1; c <= 11; c++) {
      wsSat.getCell(rS, c).fill = solidFill(C_SUB);
      wsSat.getCell(rS, c).border = headerBorder;
    }
    const cSatTotCalls = wsSat.getCell(rS, 11);
    cSatTotCalls.value = Number(satReport.totalNetCalls.toFixed(1));
    cSatTotCalls.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_NAVY } };
    cSatTotCalls.alignment = { horizontal: "center", vertical: "middle" };
    rS += 2;

    // Seção 2: Folgas / OFF no Sábado + Cobertura Hora a Hora lado a lado
    wsSat.mergeCells(`A${rS}:D${rS}`);
    wsSat.getCell(`A${rS}`).value = `2. FOLGAS & OFF NO SÁBADO (${satOffList.length})`;
    wsSat.getCell(`A${rS}`).font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_WHITE } };
    wsSat.getCell(`A${rS}`).fill = solidFill(C_NAVY);
    wsSat.getCell(`A${rS}`).alignment = { horizontal: "left", vertical: "middle" };

    wsSat.mergeCells(`F${rS}:K${rS}`);
    wsSat.getCell(`F${rS}`).value = `3. CAPACIDADE HORA A HORA NO SÁBADO (TMA ${settings.tmaMinutes} min)`;
    wsSat.getCell(`F${rS}`).font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_WHITE } };
    wsSat.getCell(`F${rS}`).fill = solidFill("FF1E40AF");
    wsSat.getCell(`F${rS}`).alignment = { horizontal: "left", vertical: "middle" };
    wsSat.getRow(rS).height = 24;
    rS++;

    // Subcabeçalhos
    const leftSub = ["Colaborador", "Turno", "Horário Semana", "Status no Sábado"];
    leftSub.forEach((h, i) => {
      const c = wsSat.getCell(rS, 1 + i);
      c.value = h;
      c.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill("FF334E68");
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.border = headerBorder;
    });

    const rightSub = ["Faixa", "No Turno", "Atendendo", "Em Pausa", "Cap. (lig./h)", "Meta"];
    rightSub.forEach((h, i) => {
      const c = wsSat.getCell(rS, 6 + i);
      c.value = h;
      c.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill("FF334E68");
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.border = headerBorder;
    });
    wsSat.getRow(rS).height = 22;
    rS++;

    const satActiveHours = satReport.hourly.filter(
      (h) => h.hour >= 7 && h.hour <= 15
    );
    const maxSubRows = Math.max(satOffList.length, satActiveHours.length);

    for (let i = 0; i < maxSubRows; i++) {
      const curR = rS + i;
      wsSat.getRow(curR).height = 21;
      const bg = i % 2 === 0 ? C_WHITE : C_ZEBRA;

      if (i < satOffList.length) {
        const offItem = satOffList[i];
        const ps = PERIOD_STYLES[offItem.agent.period] || {
          bg: C_SLATE_BG,
          fg: C_SLATE_TXT,
          label: offItem.agent.period,
        };
        const isAbs = offItem.reason.startsWith("OFF");
        const lVals = [
          offItem.agent.name,
          ps.label,
          `${offItem.agent.defaultStart} – ${offItem.agent.defaultEnd}`,
          offItem.reason,
        ];
        lVals.forEach((v, ci) => {
          const c = wsSat.getCell(curR, 1 + ci);
          c.value = v;
          c.border = thinBorder;
          c.alignment = { horizontal: ci === 0 ? "left" : "center", vertical: "middle" };
          if (ci === 0) {
            c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
            c.fill = solidFill(bg);
          } else if (ci === 1) {
            c.font = { name: "Calibri", size: 9, bold: true, color: { argb: ps.fg } };
            c.fill = solidFill(ps.bg);
          } else if (ci === 3) {
            c.font = {
              name: "Calibri",
              size: 9.5,
              bold: true,
              color: { argb: isAbs ? C_OFF_TXT : C_FOLGA_TXT },
            };
            c.fill = solidFill(isAbs ? C_OFF_BG : C_FOLGA_BG);
          } else {
            c.font = { name: "Calibri", size: 9.5, color: { argb: C_SLATE_TXT } };
            c.fill = solidFill(bg);
          }
        });
      }

      if (i < satActiveHours.length) {
        const slot = satActiveHours[i];
        const rVals = [
          slot.rangeLabel,
          slot.agentsAtHalfHour,
          slot.attendingAtHalfHour,
          slot.agentsInPause,
          Number(slot.netCallsCapacity.toFixed(1)),
          slot.demandCalls,
        ];
        const deficit = slot.demandCalls > 0 && slot.balanceCalls < -0.1;
        rVals.forEach((v, ci) => {
          const c = wsSat.getCell(curR, 6 + ci);
          c.value = v;
          c.border = thinBorder;
          c.alignment = { horizontal: "center", vertical: "middle" };
          if (ci === 4) {
            c.font = {
              name: "Calibri",
              size: 10,
              bold: true,
              color: { argb: deficit ? C_OFF_TXT : C_EMERALD_TXT },
            };
            c.fill = solidFill(deficit ? C_OFF_BG : C_EMERALD_BG);
          } else {
            c.font = { name: "Calibri", size: 9.5, bold: ci === 0, color: { argb: C_NAVY } };
            c.fill = solidFill(bg);
          }
        });
      }
    }

    [20, 11.5, 14.5, 16, 17, 15, 15, 15, 11, 11, 11].forEach((w, idx) => {
      wsSat.getColumn(idx + 1).width = w;
    });

    // ========================================================================
    // ABA 3: Pausas Seg–Sex (Referência limpa da semana)
    // ========================================================================
    const ws2 = wb.addWorksheet("Pausas Seg-Sex", {
      views: [{ showGridLines: false, state: "frozen", xSplit: 2, ySplit: 5 }],
      pageSetup: {
        orientation: "landscape",
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
      },
    });

    ws2.mergeCells("A1:K1");
    ws2.getCell("A1").value = "QUADRO DE HORÁRIOS E PAUSAS NR-17 (10-20-10) — SEGUNDA A SEXTA";
    ws2.getCell("A1").font = { name: "Calibri", size: 15, bold: true, color: { argb: C_WHITE } };
    ws2.getCell("A1").fill = solidFill(C_NAVY);
    ws2.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    ws2.getRow(1).height = 32;

    ws2.mergeCells("A2:K2");
    ws2.getCell("A2").value =
      "Horários de entrada, saída, pausas escalonadas e tempo efetivo em atendimento de Segunda a Sexta-feira";
    ws2.getCell("A2").font = { name: "Calibri", size: 10, italic: true, color: { argb: "FFE2E8F0" } };
    ws2.getCell("A2").fill = solidFill(C_NAVY);
    ws2.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };
    ws2.getRow(2).height = 20;
    ws2.getRow(3).height = 10;

    ws2.mergeCells("A4:K4");
    ws2.getCell("A4").value = "JORNADA E PAUSAS — SEGUNDA A SEXTA-FEIRA";
    ws2.getCell("A4").font = { name: "Calibri", size: 11, bold: true, color: { argb: C_WHITE } };
    ws2.getCell("A4").fill = solidFill(C_BLUE);
    ws2.getCell("A4").alignment = { horizontal: "left", vertical: "middle" };
    ws2.getRow(4).height = 24;

    const hdrs2 = [
      "Colaborador",
      "Turno",
      "Início",
      "Fim",
      "Jornada",
      "1ª Pausa (10m)",
      "Lanche (20m)",
      "2ª Pausa (10m)",
      "Total Pausas",
      "Tempo Efetivo",
      "Folga Fixa (5×2)",
    ];
    ws2.getRow(5).height = 26;
    hdrs2.forEach((h, i) => {
      const c = ws2.getCell(5, i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill("FF334E68");
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.border = headerBorder;
    });

    let r2 = 6;
    sortedAgents.forEach((a, idx) => {
      ws2.getRow(r2).height = 22;
      const bg = idx % 2 === 0 ? C_WHITE : C_ZEBRA;
      const dur = Math.max(0, timeToMinutes(a.defaultEnd) - timeToMinutes(a.defaultStart));
      const pauses = computePauseRanges(a.defaultStart, a.pauses);
      const totP = pauses.reduce((acc, p) => acc + p.dur, 0);
      const eff = Math.max(0, dur - totP);
      const ps = PERIOD_STYLES[a.period] || { bg: C_SLATE_BG, fg: C_SLATE_TXT, label: a.period };

      const [p1, p2, p3] =
        pauses.length === 1
          ? ["—", `${pauses[0].range} (${pauses[0].dur}m)`, "—"]
          : [pauses[0]?.range || "—", pauses[1]?.range || "—", pauses[2]?.range || "—"];

      const vals = [
        a.name,
        ps.label,
        a.defaultStart,
        a.defaultEnd,
        formatMinutesAsHours(dur),
        p1,
        p2,
        p3,
        `${totP} min`,
        formatMinutesAsHours(eff),
        WEEKDAY_FULL[a.defaultOffWeekday] || "—",
      ];

      vals.forEach((v, i) => {
        const c = ws2.getCell(r2, i + 1);
        c.value = v;
        c.border = thinBorder;
        c.alignment = { horizontal: i === 0 ? "left" : "center", vertical: "middle" };
        if (i === 0) {
          c.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_NAVY } };
          c.fill = solidFill(bg);
        } else if (i === 1) {
          c.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: ps.fg } };
          c.fill = solidFill(ps.bg);
        } else if (i === 2 || i === 3) {
          c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
          c.fill = solidFill(bg);
        } else if (i >= 5 && i <= 7) {
          c.font = { name: "Calibri", size: 9.5, color: { argb: C_SKY_TXT } };
          c.fill = solidFill(C_SKY);
        } else if (i === 10) {
          c.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_FOLGA_TXT } };
          c.fill = solidFill(C_FOLGA_BG);
        } else {
          c.font = { name: "Calibri", size: 9.5, color: { argb: C_NAVY } };
          c.fill = solidFill(bg);
        }
      });
      r2++;
    });

    [20, 14, 11, 11, 11, 15, 16, 15, 12, 13, 15].forEach((w, idx) => {
      ws2.getColumn(idx + 1).width = w;
    });

    // ========================================================================
    // ABA 4: Control Desk (5x2)
    // ========================================================================
    const ws3 = wb.addWorksheet("Control Desk (5x2)", {
      views: [{ showGridLines: false }],
      pageSetup: {
        orientation: "landscape",
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
      },
    });

    const cdMap = new Map<string, ControlDeskSaturdayShift>();
    for (const s of cdShifts) {
      cdMap.set(`${s.memberId}__${s.saturdayDate}`, s);
    }

    ws3.mergeCells("A1:H1");
    ws3.getCell("A1").value = "ESCALA 5×2 — CONTROL DESK (SÁBADOS E FOLGAS COMPENSATÓRIAS)";
    ws3.getCell("A1").font = { name: "Calibri", size: 15, bold: true, color: { argb: C_WHITE } };
    ws3.getCell("A1").fill = solidFill(C_NAVY);
    ws3.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    ws3.getRow(1).height = 32;

    ws3.mergeCells("A2:H2");
    ws3.getCell("A2").value =
      "Dezembro/2026 e Janeiro/2027  |  Horário Padrão: 08h às 18h  |  Sábado trabalhado gera 1 folga compensatória";
    ws3.getCell("A2").font = { name: "Calibri", size: 10, italic: true, color: { argb: "FFE2E8F0" } };
    ws3.getCell("A2").fill = solidFill(C_NAVY);
    ws3.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };
    ws3.getRow(2).height = 20;

    const cdMonths = [
      { title: "DEZEMBRO/2026", sats: ["2026-12-19", "2026-12-26"] },
      {
        title: "JANEIRO/2027",
        sats: ["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30"],
      },
    ];

    let r3 = 4;
    for (const block of cdMonths) {
      const lastCol = 2 + block.sats.length + 1;
      const endLtr = colLetter(lastCol);
      ws3.mergeCells(`A${r3}:${endLtr}${r3}`);
      ws3.getCell(`A${r3}`).value = block.title;
      ws3.getCell(`A${r3}`).font = { name: "Calibri", size: 11, bold: true, color: { argb: C_WHITE } };
      ws3.getCell(`A${r3}`).fill = solidFill(C_BLUE);
      ws3.getCell(`A${r3}`).alignment = { horizontal: "center", vertical: "middle" };
      ws3.getRow(r3).height = 25;
      r3++;

      const hdrs = [
        "Colaborador",
        "Horário",
        ...block.sats.map((s) => `${formatDayMonth(s)} (Sáb.)`),
        "Sábados",
      ];
      ws3.getRow(r3).height = 24;
      hdrs.forEach((h, i) => {
        const c = ws3.getCell(r3, i + 1);
        c.value = h;
        c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
        c.fill = solidFill("FF334E68");
        c.alignment = { horizontal: "center", vertical: "middle" };
        c.border = headerBorder;
      });
      r3++;

      const compRows: { name: string; text: string }[] = [];
      cdMembers.forEach((mem, idx) => {
        ws3.getRow(r3).height = 23;
        const bg = idx % 2 === 0 ? C_WHITE : C_ZEBRA;

        const c1 = ws3.getCell(r3, 1);
        c1.value = mem.name;
        c1.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_NAVY } };
        c1.fill = solidFill(bg);
        c1.alignment = { horizontal: "left", vertical: "middle" };
        c1.border = thinBorder;

        const c2 = ws3.getCell(r3, 2);
        c2.value = mem.defaultSchedule;
        c2.font = { name: "Calibri", size: 10, color: { argb: C_NAVY } };
        c2.fill = solidFill(bg);
        c2.alignment = { horizontal: "center", vertical: "middle" };
        c2.border = thinBorder;

        const offs: string[] = [];
        block.sats.forEach((sat, sIdx) => {
          const sh = cdMap.get(`${mem.id}__${sat}`);
          const works = Boolean(sh?.works);
          const cs = ws3.getCell(r3, 3 + sIdx);
          cs.value = works ? "Trabalha" : "Folga";
          cs.alignment = { horizontal: "center", vertical: "middle" };
          cs.border = thinBorder;
          if (works) {
            cs.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_EMERALD_TXT } };
            cs.fill = solidFill(C_EMERALD_BG);
            if (sh?.compOffDate) {
              offs.push(`${formatBrDate(sh.compOffDate)} (ref. Sáb ${formatDayMonth(sat)})`);
            }
          } else {
            cs.font = { name: "Calibri", size: 9.5, color: { argb: C_SLATE_TXT } };
            cs.fill = solidFill(C_SLATE_BG);
          }
        });

        const lastSatLtr = colLetter(2 + block.sats.length);
        const ct = ws3.getCell(r3, lastCol);
        ct.value = { formula: `COUNTIF(C${r3}:${lastSatLtr}${r3},"Trabalha")` };
        ct.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
        ct.fill = solidFill(C_SUB);
        ct.alignment = { horizontal: "center", vertical: "middle" };
        ct.border = thinBorder;

        if (offs.length > 0) {
          compRows.push({ name: mem.name, text: offs.join("  |  ") });
        }
        r3++;
      });

      r3++;
      ws3.mergeCells(`A${r3}:E${r3}`);
      ws3.getCell(`A${r3}`).value = `Folgas Compensatórias — ${block.title}`;
      ws3.getCell(`A${r3}`).font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_NAVY } };
      ws3.getCell(`A${r3}`).fill = solidFill(C_SUB);
      ws3.getCell(`A${r3}`).alignment = { horizontal: "left", vertical: "middle" };
      for (let c = 1; c <= 5; c++) ws3.getCell(r3, c).border = thinBorder;
      ws3.getRow(r3).height = 22;
      r3++;

      const ch1 = ws3.getCell(r3, 1);
      ch1.value = "Colaborador";
      ch1.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      ch1.fill = solidFill(C_BLUE);
      ch1.alignment = { horizontal: "center", vertical: "middle" };
      ch1.border = headerBorder;

      ws3.mergeCells(`B${r3}:E${r3}`);
      const ch2 = ws3.getCell(r3, 2);
      ch2.value = "Data(s) da Folga Compensatória";
      ch2.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      ch2.fill = solidFill(C_BLUE);
      ch2.alignment = { horizontal: "left", vertical: "middle" };
      for (let c = 2; c <= 5; c++) ws3.getCell(r3, c).border = headerBorder;
      ws3.getRow(r3).height = 22;
      r3++;

      compRows.forEach((row) => {
        ws3.getRow(r3).height = 22;
        const cm = ws3.getCell(r3, 1);
        cm.value = row.name;
        cm.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_NAVY } };
        cm.fill = solidFill(C_WHITE);
        cm.alignment = { horizontal: "left", vertical: "middle" };
        cm.border = thinBorder;

        ws3.mergeCells(`B${r3}:E${r3}`);
        const co = ws3.getCell(r3, 2);
        co.value = row.text;
        co.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_FOLGA_TXT } };
        co.fill = solidFill(C_FOLGA_BG);
        co.alignment = { horizontal: "left", vertical: "middle" };
        for (let c = 2; c <= 5; c++) ws3.getCell(r3, c).border = thinBorder;
        r3++;
      });

      r3 += 2;
    }

    [18, 15, 15, 15, 15, 15, 15, 12].forEach((w, idx) => {
      ws3.getColumn(idx + 1).width = w;
    });

    const buffer = await wb.xlsx.writeBuffer();
    const uint8 = new Uint8Array(buffer as ArrayBuffer);

    return new NextResponse(uint8, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Escala_5x2_CallCenter_ControlDesk_${weekMonday}.xlsx"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao gerar Excel";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
