"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Search,
  UserCheck,
} from "lucide-react";
import {
  ABSENCE_REASON_META,
  addDays,
  buildShiftMap,
  findAbsenceForPersonOnDate,
  formatBrDate,
  formatDayMonth,
  getHolidayLabel,
  getWeekDays,
  resolveAgentShiftForDate,
  type WeekAnalyticsSummary,
} from "@/lib/scheduleEngine";
import { exportCallCenterWeekCsv } from "@/lib/csvExport";
import { INITIAL_WEEK_MONDAY } from "@/lib/seedData";
import type {
  CallCenterAgent,
  CallCenterShift,
  ShiftPeriod,
  TeamAbsence,
} from "@/types/schedule";

interface CallCenterGridTabProps {
  agents: CallCenterAgent[];
  shifts: CallCenterShift[];
  absences: TeamAbsence[];
  weekMonday: string;
  weekSummary: WeekAnalyticsSummary;
  onChangeWeekMonday: (nextMonday: string) => void;
  onToggleShiftOff: (agent: CallCenterAgent, dateIso: string, weekday: number) => void;
  onEditAgent: (agent: CallCenterAgent) => void;
  onAddAgent: () => void;
  onEditDayShift: (agent: CallCenterAgent, shift: CallCenterShift, dayLabel: string) => void;
  onOpenAbsences: () => void;
}

export function CallCenterGridTab({
  agents,
  shifts,
  absences,
  weekMonday,
  weekSummary,
  onChangeWeekMonday,
  onToggleShiftOff,
  onEditAgent,
  onAddAgent,
  onEditDayShift,
  onOpenAbsences,
}: CallCenterGridTabProps) {
  const [periodFilter, setPeriodFilter] = useState<"todos" | ShiftPeriod>("todos");
  const [search, setSearch] = useState("");

  const weekDays = useMemo(() => getWeekDays(weekMonday), [weekMonday]);
  const shiftMap = useMemo(() => buildShiftMap(shifts), [shifts]);

  const filteredAgents = useMemo(() => {
    return agents
      .filter((a) => a.active)
      .filter((a) => (periodFilter === "todos" ? true : a.period === periodFilter))
      .filter((a) =>
        search.trim()
          ? a.name.toLowerCase().includes(search.trim().toLowerCase())
          : true
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [agents, periodFilter, search]);

  const weekRangeLabel = `${formatDayMonth(weekDays[0].date)} a ${formatDayMonth(
    weekDays[weekDays.length - 1].date
  )}`;

  const quickWeeks = [
    { monday: INITIAL_WEEK_MONDAY, label: "14/12" },
    { monday: "2026-12-21", label: "🎄 Natal (21/12)" },
    { monday: "2026-12-28", label: "🎆 Ano Novo (28/12)" },
    { monday: "2027-01-04", label: "04/01" },
  ];

  // Contagem por turno (Manhã / Estag. / Tarde) por dia da semana
  const shiftCountsByDate = useMemo(() => {
    const activeAgents = agents.filter((a) => a.active);
    const map: Record<string, { m: number; e: number; t: number }> = {};
    for (const d of weekDays) {
      let m = 0;
      let e = 0;
      let t = 0;
      for (const agent of activeAgents) {
        const activeAbsence = findAbsenceForPersonOnDate(
          agent.id,
          d.date,
          absences,
          true
        );
        if (activeAbsence) continue;
        const sh = resolveAgentShiftForDate(agent, d.date, d.weekday, shiftMap);
        if (sh.isOff) continue;
        if (agent.period === "manhã") m += 1;
        else if (agent.period === "estagiário") e += 1;
        else t += 1;
      }
      map[d.date] = { m, e, t };
    }
    return map;
  }, [agents, absences, weekDays, shiftMap]);

  return (
    <div className="space-y-4">
      {/* Barra de controles */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => onChangeWeekMonday(addDays(weekMonday, -7))}
              className="rounded-lg p-1.5 text-slate-600 transition hover:bg-white hover:text-slate-900"
              title="Semana anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-3 text-xs font-bold text-navy-900">
              Semana {weekRangeLabel}
            </span>
            <button
              type="button"
              onClick={() => onChangeWeekMonday(addDays(weekMonday, 7))}
              className="rounded-lg p-1.5 text-slate-600 transition hover:bg-white hover:text-slate-900"
              title="Próxima semana"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-[11px]">
            {quickWeeks.map((qw) => (
              <button
                key={qw.monday}
                type="button"
                onClick={() => onChangeWeekMonday(qw.monday)}
                className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                  weekMonday === qw.monday
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-slate-600 hover:bg-white hover:text-slate-900"
                }`}
              >
                {qw.label}
              </button>
            ))}
          </div>

          {/* Filtro por turno */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
            {(["todos", "manhã", "tarde", "estagiário"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriodFilter(p)}
                className={`rounded-lg px-2.5 py-1 font-semibold capitalize transition ${
                  periodFilter === p
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar operador..."
              className="w-44 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-navy-700 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => exportCallCenterWeekCsv(agents, shifts, weekSummary)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={onAddAgent}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-navy-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo Operador
          </button>
        </div>
      </div>

      {/* Instrução igual à referência visual */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
        <p>
          Toque no dia para alternar <strong>trabalho/folga</strong> (entra no horário
          habitual da pessoa; use o lápis ou &ldquo;Por horário&rdquo; para ajustar o
          horário específico). Toque no nome para editar a pessoa.{" "}
          <span className="font-medium text-slate-700">
            A 5×2 pede 5 dias nesta semana.
          </span>
        </p>
        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
          <UserCheck className="h-3.5 w-3.5" />
          {weekSummary.compliant5x2Count}/{weekSummary.activeAgentsCount} em 5×2
        </span>
      </div>

      {/* Grade Semanal (fiel à imagem 1) */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70">
                <th className="w-52 px-4 py-3 text-left text-xs font-semibold text-slate-600">
                  Tele (Call Center)
                </th>
                {weekDays.map((d) => {
                  const holiday = getHolidayLabel(d.date);
                  return (
                    <th
                      key={d.date}
                      className={`px-2 py-3 text-center text-xs font-semibold ${
                        holiday
                          ? "bg-amber-50/90 text-amber-900"
                          : "text-slate-700"
                      }`}
                    >
                      <div>{d.shortLabel}</div>
                      <div className="font-mono text-[11px] font-normal text-slate-400">
                        {d.dayMonth}
                      </div>
                      {holiday && (
                        <div className="mt-0.5 inline-block rounded-full bg-amber-200/80 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-900">
                          {holiday}
                        </div>
                      )}
                    </th>
                  );
                })}
                <th className="w-16 px-3 py-3 text-center text-xs font-semibold text-slate-600">
                  Dias
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAgents.map((agent) => {
                const daysWorked = weekSummary.agentWeeklyWorkdays[agent.id] ?? 0;
                const daysColor =
                  daysWorked === 5
                    ? "text-emerald-600"
                    : daysWorked < 5
                      ? "text-amber-600"
                      : "text-rose-600";

                return (
                  <tr key={agent.id} className="transition hover:bg-slate-50/60">
                    <td className="px-4 py-2">
                      <button
                        type="button"
                        onClick={() => onEditAgent(agent)}
                        className="group flex flex-wrap items-baseline gap-1.5 text-left"
                      >
                        <span className="text-sm font-semibold text-slate-900 group-hover:text-navy-700 group-hover:underline">
                          {agent.name}
                        </span>
                        <span className="text-[11px] font-medium text-slate-400">
                          {agent.period}
                        </span>
                      </button>
                    </td>

                    {weekDays.map((d) => {
                      const activeAbsence = findAbsenceForPersonOnDate(
                        agent.id,
                        d.date,
                        absences,
                        true
                      );

                      if (activeAbsence) {
                        const meta = ABSENCE_REASON_META[activeAbsence.reasonType];
                        return (
                          <td key={d.date} className="px-1.5 py-1.5">
                            <button
                              type="button"
                              onClick={onOpenAbsences}
                              title={`${agent.name} está OFF (${meta.label}: ${formatBrDate(
                                activeAbsence.startDate
                              )} a ${formatBrDate(activeAbsence.endDate)})${
                                activeAbsence.reasonDetail
                                  ? ` — ${activeAbsence.reasonDetail}`
                                  : ""
                              }`}
                              className="flex h-11 w-full flex-col items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-1.5 text-center transition hover:bg-rose-100"
                            >
                              <span className="text-[10px] font-extrabold uppercase tracking-wide text-rose-700">
                                OFF
                              </span>
                              <span className="truncate text-[10px] font-semibold text-rose-600">
                                {meta.shortLabel}
                              </span>
                            </button>
                          </td>
                        );
                      }

                      const sh = resolveAgentShiftForDate(
                        agent,
                        d.date,
                        d.weekday,
                        shiftMap
                      );
                      const isCustomTime =
                        !sh.isOff &&
                        ((d.isSaturday &&
                          (sh.startTime !== agent.saturdayStart ||
                            sh.endTime !== agent.saturdayEnd)) ||
                          (!d.isSaturday &&
                            (sh.startTime !== agent.defaultStart ||
                              sh.endTime !== agent.defaultEnd)));

                      const holiday = getHolidayLabel(d.date);
                      return (
                        <td
                          key={d.date}
                          className={`px-1.5 py-1.5 ${
                            holiday ? "bg-amber-50/40" : ""
                          }`}
                        >
                          <div className="group relative">
                            <button
                              type="button"
                              onClick={() =>
                                onToggleShiftOff(agent, d.date, d.weekday)
                              }
                              className={`flex h-11 w-full flex-col items-center justify-center rounded-lg px-2 text-center transition ${
                                sh.isOff
                                  ? holiday
                                    ? "border border-amber-200/90 bg-amber-50 text-[11px] font-bold text-amber-800 hover:bg-amber-100/80"
                                    : "bg-slate-100/90 text-xs font-medium text-slate-400 hover:bg-slate-200/80 hover:text-slate-600"
                                  : "bg-navy-900 font-mono text-[11px] font-semibold leading-tight text-white shadow-sm hover:bg-navy-800"
                              }`}
                            >
                              {sh.isOff ? (
                                <span>{holiday ? "Feriado" : "folga"}</span>
                              ) : (
                                <>
                                  <span>{sh.startTime}</span>
                                  <span className="text-slate-300">{sh.endTime}</span>
                                </>
                              )}
                            </button>

                            {/* Indicador de horário customizado (ex: Jonas quarta 11:20) */}
                            {isCustomTime && (
                              <span
                                title="Horário personalizado neste dia"
                                className="pointer-events-none absolute left-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-400"
                              />
                            )}

                            {/* Botão rápido de editar horário deste dia */}
                            <button
                              type="button"
                              title="Ajustar horário deste dia"
                              onClick={(e) => {
                                e.stopPropagation();
                                onEditDayShift(
                                  agent,
                                  sh,
                                  `${d.shortLabel} ${d.dayMonth}`
                                );
                              }}
                              className={`absolute right-1 top-1 hidden rounded p-0.5 transition group-hover:flex ${
                                sh.isOff
                                  ? "bg-white/90 text-slate-600 hover:text-navy-900"
                                  : "bg-white/15 text-white hover:bg-white/30"
                              }`}
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      );
                    })}

                    <td className="px-3 py-2 text-center">
                      <span className={`font-mono text-sm font-bold ${daysColor}`}>
                        {daysWorked}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Rodapé de Totais (Folgas, Escalados e Capacidade TMA) */}
            <tfoot className="border-t-2 border-slate-200 bg-slate-50/90 text-xs">
              <tr>
                <td className="px-4 py-2 font-medium text-slate-500">Folgas</td>
                {weekSummary.days.map((d) => (
                  <td
                    key={`off-${d.date}`}
                    className="px-2 py-2 text-center font-mono font-semibold text-slate-600"
                  >
                    {d.offCount}
                  </td>
                ))}
                <td className="px-3 py-2 text-center font-mono text-slate-400">
                  {weekSummary.days.reduce((acc, d) => acc + d.offCount, 0)}
                </td>
              </tr>

              <tr className="border-t border-slate-200/70">
                <td className="px-4 py-2 font-semibold text-slate-800">
                  <div>Escalados</div>
                  <div className="text-[10px] font-normal text-slate-400">
                    Manhã · Estag. · Tarde
                  </div>
                </td>
                {weekSummary.days.map((d) => {
                  const sc = shiftCountsByDate[d.date];
                  return (
                    <td
                      key={`sched-${d.date}`}
                      className="px-2 py-2 text-center font-mono font-bold text-slate-900"
                    >
                      <div>{d.scheduledCount}</div>
                      {sc && d.scheduledCount > 0 && (
                        <div className="mt-0.5 text-[10px] font-medium text-slate-500">
                          {sc.m}M{sc.e > 0 ? `·${sc.e}E` : ""}·{sc.t}T
                        </div>
                      )}
                    </td>
                  );
                })}
                <td className="px-3 py-2 text-center font-mono font-bold text-slate-700">
                  {weekSummary.days.reduce((acc, d) => acc + d.scheduledCount, 0)}
                </td>
              </tr>

              <tr className="border-t border-slate-200/70 bg-navy-50/60">
                <td className="px-4 py-2.5 font-semibold text-navy-900">
                  Capacidade (lig./dia)
                </td>
                {weekSummary.days.map((d) => (
                  <td
                    key={`cap-${d.date}`}
                    className="px-2 py-2.5 text-center font-mono font-bold text-navy-900"
                  >
                    {d.totalNetCalls.toFixed(0)}
                  </td>
                ))}
                <td className="px-3 py-2.5 text-center font-mono font-bold text-navy-900">
                  {weekSummary.totalWeeklyNetCalls.toFixed(0)}
                </td>
              </tr>

              <tr className="border-t border-slate-200/70">
                <td className="px-4 py-2 font-medium text-slate-500">
                  Saldo vs Meta (+/−)
                </td>
                {weekSummary.days.map((d) => (
                  <td
                    key={`bal-${d.date}`}
                    className={`px-2 py-2 text-center font-mono font-bold ${
                      d.totalBalanceCalls >= 0 ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {d.totalBalanceCalls >= 0 ? "+" : ""}
                    {d.totalBalanceCalls.toFixed(0)}
                  </td>
                ))}
                <td
                  className={`px-3 py-2 text-center font-mono font-bold ${
                    weekSummary.totalWeeklyNetCalls - weekSummary.totalWeeklyDemandCalls >= 0
                      ? "text-emerald-600"
                      : "text-rose-600"
                  }`}
                >
                  {weekSummary.totalWeeklyNetCalls - weekSummary.totalWeeklyDemandCalls >= 0
                    ? "+"
                    : ""}
                  {(
                    weekSummary.totalWeeklyNetCalls - weekSummary.totalWeeklyDemandCalls
                  ).toFixed(0)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Nota de rodapé inspirada na Imagem 1 */}
      <p className="px-1 text-[11px] leading-relaxed text-slate-500">
        Jornada padrão Call Center: <strong>07:12 (432 min)</strong> com pausas NR-17{" "}
        <strong>10-20-10 (40 min)</strong> = 06:32 efetivos/dia. Estagiário:{" "}
        <strong>06:00 (360 min)</strong> com pausa de 15 min. Domingo é folga fixa para
        toda a operação na escala 5×2.
      </p>
    </div>
  );
}
