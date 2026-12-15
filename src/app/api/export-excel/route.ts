import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getSupabaseClient } from "@/lib/supabase";
import { createSeedWorkspaceState, INITIAL_WEEK_MONDAY } from "@/lib/seedData";
import {
  buildShiftMap,
  formatBrDate,
  formatDayMonth,
  formatMinutesAsHours,
  getWeekDays,
  minutesToTime,
  resolveAgentShiftForDate,
  timeToMinutes,
} from "@/lib/scheduleEngine";
import type {
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  ControlDeskSaturdayShift,
  PauseBlock,
  ShiftPeriod,
} from "@/types/schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
const C_SAT_BG = "FFEFF6FF";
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

async function fetchLiveData(): Promise<{
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  cdMembers: ControlDeskMember[];
  cdShifts: ControlDeskSaturdayShift[];
}> {
  const supabase = getSupabaseClient();
  const fallback = createSeedWorkspaceState();

  if (!supabase) {
    return {
      agents: fallback.agents,
      shifts: fallback.shifts,
      cdMembers: fallback.controlDeskMembers,
      cdShifts: fallback.controlDeskShifts,
    };
  }

  const [agentsRes, shiftsRes, cdMembersRes, cdShiftsRes] = await Promise.all([
    supabase.from("cc_agents").select("*").eq("active", true).order("sort_order", { ascending: true }),
    supabase.from("cc_shifts").select("*"),
    supabase.from("cd_members").select("*").eq("active", true).order("sort_order", { ascending: true }),
    supabase.from("cd_saturday_shifts").select("*"),
  ]);

  if (agentsRes.error || !agentsRes.data || agentsRes.data.length === 0) {
    return {
      agents: fallback.agents,
      shifts: fallback.shifts,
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

  return { agents, shifts, cdMembers, cdShifts };
}

export async function GET(request: NextRequest) {
  try {
    const weekParam = request.nextUrl.searchParams.get("week");
    const weekMonday =
      weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam)
        ? weekParam
        : INITIAL_WEEK_MONDAY;

    const { agents, shifts, cdMembers, cdShifts } = await fetchLiveData();
    const weekDays = getWeekDays(weekMonday);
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
    wb.creator = "Escala 5x2 — Call Center & Control Desk";
    wb.created = new Date();

    // ========================================================================
    // ABA 1: Escala Call Center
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
      weekDays[5].date
    )}  |  Jornada Padrão: 07:12  |  Pausas NR-17: 10-20-10 (40 min)  |  Domingo: Folga Fixa`;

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
      "Folga na\nSemana",
      "Dias",
      "1ª Pausa\n(10 min)",
      "Lanche\n(20 min)",
      "2ª Pausa\n(10 min)",
    ];
    ws1.getRow(4).height = 30;
    headers1.forEach((h, i) => {
      const c = ws1.getCell(4, i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill(i + 1 <= 10 ? C_BLUE : "FF0F4C81");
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

      const offNames: string[] = [];
      weekDays.forEach((d, dIdx) => {
        const sh = resolveAgentShiftForDate(a, d.date, d.weekday, shiftMap);
        const cell = ws1.getCell(r, 3 + dIdx);
        cell.border = thinBorder;
        cell.alignment = { horizontal: "center", vertical: "middle" };
        if (sh.isOff) {
          cell.value = "FOLGA";
          cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_FOLGA_TXT } };
          cell.fill = solidFill(C_FOLGA_BG);
          offNames.push(d.fullLabel.split("-")[0]);
        } else {
          cell.value = `${sh.startTime} – ${sh.endTime}`;
          cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
          cell.fill = solidFill(d.isSaturday ? C_SAT_BG : rowBg);
        }
      });

      const cOff = ws1.getCell(r, 9);
      cOff.value = offNames.join(", ") || "—";
      cOff.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_FOLGA_TXT } };
      cOff.fill = solidFill(rowBg);
      cOff.alignment = { horizontal: "center", vertical: "middle" };
      cOff.border = thinBorder;

      const cDays = ws1.getCell(r, 10);
      cDays.value = { formula: `COUNTIF(C${r}:H${r},"<>FOLGA")` };
      cDays.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: C_EMERALD_TXT } };
      cDays.fill = solidFill(C_EMERALD_BG);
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
    ws1.getCell(`A${rOff}`).value = "Total de Folgas no Dia";
    ws1.getCell(`A${rOff}`).font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_FOLGA_TXT } };
    ws1.getCell(`A${rOff}`).alignment = { horizontal: "left", vertical: "middle" };

    for (let c = 1; c <= 13; c++) {
      const ce = ws1.getCell(rEsc, c);
      ce.fill = solidFill(C_SUB);
      ce.border = headerBorder;
      const co = ws1.getCell(rOff, c);
      co.fill = solidFill(c <= 8 ? C_FOLGA_BG : C_SLATE_BG);
      co.border = thinBorder;
    }

    for (let d = 0; d < 6; d++) {
      const col = 3 + d;
      const ltr = colLetter(col);
      const ce = ws1.getCell(rEsc, col);
      ce.value = { formula: `COUNTIF(${ltr}${startRow}:${ltr}${endRow},"<>FOLGA")` };
      ce.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_NAVY } };
      ce.alignment = { horizontal: "center", vertical: "middle" };

      const co = ws1.getCell(rOff, col);
      co.value = { formula: `COUNTIF(${ltr}${startRow}:${ltr}${endRow},"FOLGA")` };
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
      "Observações: 1) Domingo é folga fixa para toda a equipe (escala 5×2).  2) Pausas exibidas referem-se à jornada Seg–Sex; consulte a aba 'Pausas 10-20-10' para as pausas de sábado.  3) Trocas devem ser alinhadas previamente com a supervisão.";
    ws1.getCell(`A${rNote}`).font = { name: "Calibri", size: 9, italic: true, color: { argb: C_SLATE_TXT } };
    ws1.getCell(`A${rNote}`).alignment = { horizontal: "left", vertical: "middle", wrapText: true };
    ws1.getRow(rNote).height = 26;

    [20, 12, 14.5, 14.5, 14.5, 14.5, 14.5, 14.5, 13.5, 7.5, 14.5, 16, 14.5].forEach(
      (w, idx) => {
        ws1.getColumn(idx + 1).width = w;
      }
    );

    // ========================================================================
    // ABA 2: Pausas 10-20-10 (Seg–Sex + Sábado)
    // ========================================================================
    const ws2 = wb.addWorksheet("Pausas 10-20-10", {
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
    ws2.getCell("A1").value = "QUADRO DE HORÁRIOS E PAUSAS NR-17 (10-20-10) — CALL CENTER";
    ws2.getCell("A1").font = { name: "Calibri", size: 15, bold: true, color: { argb: C_WHITE } };
    ws2.getCell("A1").fill = solidFill(C_NAVY);
    ws2.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    ws2.getRow(1).height = 32;

    ws2.mergeCells("A2:K2");
    ws2.getCell("A2").value =
      "Horários de entrada, saída, pausas escalonadas e tempo efetivo em atendimento (Seg–Sex e Sábado)";
    ws2.getCell("A2").font = { name: "Calibri", size: 10, italic: true, color: { argb: "FFE2E8F0" } };
    ws2.getCell("A2").fill = solidFill(C_NAVY);
    ws2.getCell("A2").alignment = { horizontal: "center", vertical: "middle" };
    ws2.getRow(2).height = 20;
    ws2.getRow(3).height = 10;

    ws2.mergeCells("A4:K4");
    ws2.getCell("A4").value = "1. JORNADA E PAUSAS — SEGUNDA A SEXTA-FEIRA";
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

    const satDay = weekDays[5];
    r2 += 1;
    ws2.mergeCells(`A${r2}:K${r2}`);
    ws2.getCell(`A${r2}`).value = `2. JORNADA E PAUSAS — SÁBADO (${formatBrDate(
      satDay.date
    )}) — SOMENTE ESCALADOS`;
    ws2.getCell(`A${r2}`).font = { name: "Calibri", size: 11, bold: true, color: { argb: C_WHITE } };
    ws2.getCell(`A${r2}`).fill = solidFill(C_BLUE);
    ws2.getCell(`A${r2}`).alignment = { horizontal: "left", vertical: "middle" };
    ws2.getRow(r2).height = 24;
    r2++;

    const hdrsSat = [
      "Colaborador",
      "Turno Habitual",
      "Início Sáb.",
      "Fim Sáb.",
      "Jornada",
      "1ª Pausa Sáb.",
      "Lanche Sáb.",
      "2ª Pausa Sáb.",
      "Total Pausas",
      "Tempo Efetivo",
      "Status",
    ];
    ws2.getRow(r2).height = 26;
    hdrsSat.forEach((h, i) => {
      const c = ws2.getCell(r2, i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 10, bold: true, color: { argb: C_WHITE } };
      c.fill = solidFill("FF334E68");
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.border = headerBorder;
    });
    r2++;

    const satWorkers = sortedAgents
      .map((a) => ({ a, sh: resolveAgentShiftForDate(a, satDay.date, 6, shiftMap) }))
      .filter(({ sh }) => !sh.isOff && sh.startTime && sh.endTime)
      .sort((x, y) => {
        const d = timeToMinutes(x.sh.startTime!) - timeToMinutes(y.sh.startTime!);
        return d !== 0 ? d : x.a.name.localeCompare(y.a.name, "pt-BR");
      });

    satWorkers.forEach(({ a, sh }, idx) => {
      ws2.getRow(r2).height = 22;
      const bg = idx % 2 === 0 ? C_WHITE : C_ZEBRA;
      const dur = Math.max(0, timeToMinutes(sh.endTime!) - timeToMinutes(sh.startTime!));
      const pSrc = sh.customPauses && sh.customPauses.length > 0 ? sh.customPauses : a.pauses;
      const pauses = computePauseRanges(sh.startTime!, pSrc);
      const totP = pauses.reduce((acc, p) => acc + p.dur, 0);
      const eff = Math.max(0, dur - totP);
      const ps = PERIOD_STYLES[a.period] || { bg: C_SLATE_BG, fg: C_SLATE_TXT, label: a.period };

      const vals = [
        a.name,
        ps.label,
        sh.startTime!,
        sh.endTime!,
        formatMinutesAsHours(dur),
        pauses[0]?.range || "—",
        pauses[1]?.range || "—",
        pauses[2]?.range || "—",
        `${totP} min`,
        formatMinutesAsHours(eff),
        "Escalado",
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
          c.fill = solidFill(C_SAT_BG);
        } else if (i >= 5 && i <= 7) {
          c.font = { name: "Calibri", size: 9.5, color: { argb: C_SKY_TXT } };
          c.fill = solidFill(C_SKY);
        } else if (i === 10) {
          c.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: C_EMERALD_TXT } };
          c.fill = solidFill(C_EMERALD_BG);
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
    // ABA 3: Control Desk (5x2)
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
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao gerar Excel";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
