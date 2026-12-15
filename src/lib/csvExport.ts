import {
  buildShiftMap,
  formatBrDate,
  getWeekDays,
  resolveAgentShiftForDate,
  type WeekAnalyticsSummary,
} from "@/lib/scheduleEngine";
import type {
  CallCenterAgent,
  CallCenterShift,
  ControlDeskMember,
  ControlDeskSaturdayShift,
} from "@/types/schedule";

function triggerCsvDownload(filename: string, rows: string[][]): void {
  const csvContent =
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
          .join(";")
      )
      .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportCallCenterWeekCsv(
  agents: CallCenterAgent[],
  shifts: CallCenterShift[],
  weekSummary: WeekAnalyticsSummary
): void {
  const activeAgents = agents.filter((a) => a.active);
  const weekDays = getWeekDays(weekSummary.weekMonday);
  const shiftMap = buildShiftMap(shifts);

  const rows: string[][] = [
    ["ESCALA 5x2 - CALL CENTER", `Semana iniciando em ${formatBrDate(weekSummary.weekMonday)}`],
    [],
    [
      "Colaborador",
      "Turno",
      ...weekDays.map((d) => `${d.shortLabel} ${d.dayMonth}`),
      "Dias",
    ],
  ];

  for (const agent of activeAgents) {
    const cells = weekDays.map((d) => {
      const sh = resolveAgentShiftForDate(agent, d.date, d.weekday, shiftMap);
      return sh.isOff ? "Folga" : `${sh.startTime ?? ""} - ${sh.endTime ?? ""}`;
    });
    rows.push([
      agent.name,
      agent.period,
      ...cells,
      String(weekSummary.agentWeeklyWorkdays[agent.id] ?? 0),
    ]);
  }

  rows.push([]);
  rows.push([
    "Escalados",
    "",
    ...weekSummary.days.map((d) => String(d.scheduledCount)),
    "",
  ]);
  rows.push([
    "Folgas",
    "",
    ...weekSummary.days.map((d) => String(d.offCount)),
    "",
  ]);
  rows.push([
    "Capacidade Líquida (ligações/dia)",
    "",
    ...weekSummary.days.map((d) => d.totalNetCalls.toFixed(1).replace(".", ",")),
    weekSummary.totalWeeklyNetCalls.toFixed(1).replace(".", ","),
  ]);

  rows.push([]);
  rows.push(["CAPACIDADE HORA A HORA (LIGAÇÕES/HORA)"]);
  rows.push(["Faixa", ...weekSummary.days.map((d) => `${d.shortLabel} ${d.dayMonth}`)]);

  const hoursCount = weekSummary.days[0]?.hourly.length ?? 0;
  for (let i = 0; i < hoursCount; i++) {
    const label = weekSummary.days[0].hourly[i].rangeLabel;
    rows.push([
      label,
      ...weekSummary.days.map((d) =>
        d.hourly[i].netCallsCapacity.toFixed(1).replace(".", ",")
      ),
    ]);
  }

  triggerCsvDownload(`escala-callcenter-${weekSummary.weekMonday}.csv`, rows);
}

export function exportControlDeskCsv(
  members: ControlDeskMember[],
  shifts: ControlDeskSaturdayShift[],
  saturdays: string[],
  monthLabel: string
): void {
  const activeMembers = members.filter((m) => m.active);
  const shiftMap = new Map<string, ControlDeskSaturdayShift>();
  for (const s of shifts) {
    shiftMap.set(`${s.memberId}__${s.saturdayDate}`, s);
  }

  const rows: string[][] = [
    ["ESCALA 5x2 - CONTROL DESK", monthLabel],
    [],
    ["Colaborador", "Horário", ...saturdays.map((s) => `${formatBrDate(s)} (Sáb.)`), "Folgas Compensatórias"],
  ];

  for (const m of activeMembers) {
    const compOffs: string[] = [];
    const cells = saturdays.map((sat) => {
      const sh = shiftMap.get(`${m.id}__${sat}`);
      if (sh?.works) {
        if (sh.compOffDate) compOffs.push(formatBrDate(sh.compOffDate));
        return "Trabalha";
      }
      return "Folga";
    });
    rows.push([m.name, m.defaultSchedule, ...cells, compOffs.join(" e ") || "-"]);
  }

  triggerCsvDownload(`escala-controldesk-${monthLabel.replace("/", "-")}.csv`, rows);
}
