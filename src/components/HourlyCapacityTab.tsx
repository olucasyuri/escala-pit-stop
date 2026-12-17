"use client";

import React from "react";
import { Clock, Coffee, Pencil, PhoneCall } from "lucide-react";
import {
  OPERATING_HOURS,
  formatMinutesAsHours,
  type DayCapacityReport,
  type WeekAnalyticsSummary,
} from "@/lib/scheduleEngine";
import type { AnalyticsSettings, CallCenterAgent, CallCenterShift } from "@/types/schedule";

interface HourlyCapacityTabProps {
  weekSummary: WeekAnalyticsSummary;
  selectedDayIdx: number;
  settings: AnalyticsSettings;
  onSelectDayIdx: (idx: number) => void;
  onChangeDemandHour: (isSaturday: boolean, hour: number, value: number) => void;
  onEditDayShift: (agent: CallCenterAgent, shift: CallCenterShift, dayLabel: string) => void;
}

const GANTT_START_MIN = 7 * 60; // 07:00
const GANTT_END_MIN = 20 * 60; // 20:00
const GANTT_SPAN = GANTT_END_MIN - GANTT_START_MIN; // 780 min

function pctFromMinutes(min: number): number {
  return Math.max(0, Math.min(100, ((min - GANTT_START_MIN) / GANTT_SPAN) * 100));
}

export function HourlyCapacityTab({
  weekSummary,
  selectedDayIdx,
  settings,
  onSelectDayIdx,
  onChangeDemandHour,
  onEditDayShift,
}: HourlyCapacityTabProps) {
  const day: DayCapacityReport = weekSummary.days[selectedDayIdx] ?? weekSummary.days[0];

  return (
    <div className="space-y-6">
      {/* Seletor de dia e KPIs do dia */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Cobertura por Horário &amp; Pausas 10-20-10 — {day.fullLabel} ({day.dayMonth})
            </h2>
            <p className="text-xs text-slate-500">
              TMA atual: <strong className="font-mono">{settings.tmaMinutes} min</strong> ·
              Ocupação:{" "}
              <strong className="font-mono">{Math.round(settings.occupancyRate * 100)}%</strong>{" "}
              · Pausas 10-20-10:{" "}
              <strong>{settings.discountPauses ? "Descontadas" : "Não descontadas"}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {weekSummary.days.map((d, idx) => (
              <button
                key={d.date}
                type="button"
                onClick={() => onSelectDayIdx(idx)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  idx === selectedDayIdx
                    ? "bg-navy-900 text-white shadow-sm"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {d.shortLabel} {d.dayMonth}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <span className="text-[11px] font-medium text-slate-500">Escalados / Folgas</span>
            <p className="mt-0.5 font-mono text-lg font-bold text-slate-900">
              {day.scheduledCount}{" "}
              <span className="text-xs font-normal text-slate-400">
                / {day.offCount} folgas
              </span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <span className="text-[11px] font-medium text-slate-500">
              Capacidade Líquida Dia
            </span>
            <p className="mt-0.5 font-mono text-lg font-bold text-navy-900">
              {day.totalNetCalls.toFixed(1)}{" "}
              <span className="text-xs font-normal text-slate-500">ligações</span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <span className="text-[11px] font-medium text-slate-500">
              Impacto Pausas 10-20-10
            </span>
            <p className="mt-0.5 font-mono text-lg font-bold text-amber-700">
              −{day.totalPauseLossCalls.toFixed(1)}{" "}
              <span className="text-xs font-normal text-slate-500">
                lig. (bruto: {day.totalGrossCalls.toFixed(0)})
              </span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <span className="text-[11px] font-medium text-slate-500">
              Saldo vs Meta do Dia
            </span>
            <p
              className={`mt-0.5 font-mono text-lg font-bold ${
                day.totalBalanceCalls >= 0 ? "text-emerald-600" : "text-rose-600"
              }`}
            >
              {day.totalBalanceCalls >= 0 ? "+" : ""}
              {day.totalBalanceCalls.toFixed(1)}{" "}
              <span className="text-xs font-normal text-slate-500">
                (meta: {day.totalDemandCalls})
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Linha do Tempo (Gantt) com Pausas 10-20-10 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Clock className="h-4 w-4 text-navy-800" />
              Linha do Tempo dos Turnos &amp; Pausas 10-20-10 (07:00 às 20:00)
            </h3>
            <p className="text-xs text-slate-500">
              Barra escura = em atendimento · Trechos claros = pausas regulamentares
              10-20-10 (ou 15m estagiário). Clique na linha para ajustar o horário ou as
              pausas deste dia.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-4 rounded bg-navy-900" /> Turno atendendo
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-4 rounded border border-sky-300 bg-sky-200" /> Pausa
              10-20-10
            </span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <div className="min-w-[780px]">
            {/* Cabeçalho de horas */}
            <div className="flex items-center border-b border-slate-200 pb-2 text-[11px] font-mono text-slate-500">
              <div className="w-56 shrink-0 pr-3 font-sans font-semibold text-slate-700">
                Operador &amp; Pausas
              </div>
              <div className="relative flex-1">
                <div className="relative text-left">
                  {OPERATING_HOURS.map((h) => (
                    <span
                      key={h}
                      style={{
                        left: `${pctFromMinutes(h * 60)}%`,
                      }}
                      className="absolute -translate-x-1/2"
                    >
                      {String(h).padStart(2, "0")}h
                    </span>
                  ))}
                </div>
                <div className="h-4" />
              </div>
              <div className="w-24 shrink-0 pl-3 text-right font-sans font-semibold text-slate-700">
                Cap./dia
              </div>
            </div>

            {/* Linhas por agente (ordenadas por entrada, saída e 1ª pausa) */}
            <div>
              {day.timeline.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  Nenhum colaborador escalado neste dia.
                </p>
              ) : (
                day.timeline.map((row, rowIdx) => {
                  const leftPct = pctFromMinutes(row.startMin);
                  const widthPct = Math.max(
                    1,
                    pctFromMinutes(row.endMin) - leftPct
                  );
                  const prev = rowIdx > 0 ? day.timeline[rowIdx - 1] : null;
                  const isNewTimeGroup =
                    prev !== null &&
                    (prev.startMin !== row.startMin || prev.endMin !== row.endMin);
                  const hasCustomDayPauses = Boolean(
                    row.shift.customPauses && row.shift.customPauses.length > 0
                  );

                  return (
                    <div
                      key={row.agent.id}
                      onClick={() =>
                        onEditDayShift(
                          row.agent,
                          row.shift,
                          `${day.shortLabel} ${day.dayMonth}`
                        )
                      }
                      className={`group flex cursor-pointer items-center py-2 transition hover:bg-slate-50 ${
                        rowIdx === 0
                          ? ""
                          : isNewTimeGroup
                            ? "border-t border-slate-200/90"
                            : "border-t border-slate-100"
                      }`}
                    >
                      <div className="flex w-56 shrink-0 items-center justify-between pr-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {row.agent.name}
                            </p>
                            {hasCustomDayPauses && (
                              <span
                                title="Pausas personalizadas para este dia"
                                className="shrink-0 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800"
                              >
                                dia
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[10px] text-slate-500">
                            {row.shift.startTime}–{row.shift.endTime} ·{" "}
                            {row.agent.period}
                          </p>
                          {row.pauses.length > 0 && (
                            <p
                              className="truncate font-mono text-[10px] text-sky-700"
                              title={row.pauses
                                .map((p) => `${p.label}: ${p.startLabel}–${p.endLabel}`)
                                .join(" | ")}
                            >
                              Pausas: {row.pauses.map((p) => p.startLabel).join(" · ")}
                            </p>
                          )}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-navy-50 px-1.5 py-0.5 text-[10px] font-semibold text-navy-800 opacity-0 transition group-hover:opacity-100">
                          <Pencil className="h-2.5 w-2.5" />
                          Editar
                        </span>
                      </div>

                      {/* Trilha do Gantt */}
                      <div className="relative h-7 flex-1 rounded-md bg-slate-100/70">
                        {/* Linhas verticais das horas */}
                        {OPERATING_HOURS.map((h) => (
                          <div
                            key={h}
                            style={{ left: `${pctFromMinutes(h * 60)}%` }}
                            className="pointer-events-none absolute bottom-0 top-0 w-px bg-slate-200/70"
                          />
                        ))}

                        {/* Barra do turno */}
                        <div
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          className="absolute bottom-1 top-1 rounded-md bg-navy-900 shadow-sm transition group-hover:bg-navy-800"
                          title={`${row.agent.name}: ${row.shift.startTime}–${row.shift.endTime} (${formatMinutesAsHours(row.totalShiftMinutes)})`}
                        />

                        {/* Trechos claros de pausas 10-20-10 */}
                        {row.pauses.map((p, idx) => {
                          const pLeft = pctFromMinutes(p.startMin);
                          const pWidth = Math.max(
                            0.6,
                            pctFromMinutes(p.endMin) - pLeft
                          );
                          return (
                            <div
                              key={`${row.agent.id}-p-${idx}`}
                              style={{ left: `${pLeft}%`, width: `${pWidth}%` }}
                              title={`${p.label}: ${p.startLabel} às ${p.endLabel} (${p.durationMinutes} min)`}
                              className="absolute bottom-1 top-1 z-10 rounded-sm bg-sky-200 ring-1 ring-sky-300/80"
                            />
                          );
                        })}
                      </div>

                      <div className="w-24 shrink-0 pl-3 text-right">
                        {row.agent.countsForVoice === false ? (
                          <span
                            title="Apoio à gestão — fora da fila de voz"
                            className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800"
                          >
                            Gestão
                          </span>
                        ) : (
                          <>
                            <span className="font-mono text-xs font-bold text-navy-900">
                              {row.dailyCallsCapacity.toFixed(1)}
                            </span>
                            <span className="ml-0.5 text-[10px] text-slate-400">lig.</span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Tabela Analítica Hora a Hora com Meta Editável */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <PhoneCall className="h-4 w-4 text-navy-800" />
              Capacidade Hora a Hora &amp; Sobra/Falta ({day.fullLabel})
            </h3>
            <p className="text-xs text-slate-500">
              Edite a coluna <strong>Meta (lig./h)</strong> diretamente abaixo para
              recalcular sobra/falta de ligações e headcount necessário em tempo real.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
            <Coffee className="h-3.5 w-3.5 text-sky-600" />
            {day.isSaturday ? "Editando metas de Sábado" : "Editando metas de Seg–Sex"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Faixa Horária</th>
                <th className="px-3 py-3 text-center">No turno (hh:30)</th>
                <th className="px-3 py-3 text-center">Atendendo</th>
                <th className="px-3 py-3 text-center">Em pausa</th>
                <th className="px-3 py-3 text-right">Cap. Bruta</th>
                <th className="px-3 py-3 text-right">Cap. Líquida</th>
                <th className="px-3 py-3 text-center">Meta (lig./h)</th>
                <th className="px-3 py-3 text-right">Saldo (lig.)</th>
                <th className="px-4 py-3 text-right">Sobra / Falta (pessoas)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {day.hourly.map((slot) => {
                const isDeficit = slot.demandCalls > 0 && slot.balanceCalls < -0.1;
                return (
                  <tr
                    key={slot.hour}
                    className={`transition hover:bg-slate-50 ${
                      isDeficit ? "bg-rose-50/40" : ""
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                      {slot.rangeLabel}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-slate-700">
                      {slot.agentsAtHalfHour}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-semibold text-navy-900">
                      {slot.attendingAtHalfHour}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-sky-700">
                      {slot.agentsInPause > 0 ? slot.agentsInPause : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-500">
                      {slot.grossCallsCapacity.toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-navy-900">
                      {slot.netCallsCapacity.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        max={500}
                        value={slot.demandCalls}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          onChangeDemandHour(day.isSaturday, slot.hour, val);
                        }}
                        className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center font-mono text-xs font-semibold text-slate-800 focus:border-navy-700 focus:outline-none"
                      />
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono font-bold ${
                        slot.demandCalls === 0
                          ? "text-slate-400"
                          : isDeficit
                            ? "text-rose-600"
                            : "text-emerald-600"
                      }`}
                    >
                      {slot.demandCalls === 0
                        ? "—"
                        : `${slot.balanceCalls >= 0 ? "+" : ""}${slot.balanceCalls.toFixed(1)}`}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {slot.demandCalls === 0 ? (
                        <span className="font-mono text-slate-300">—</span>
                      ) : (
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                            isDeficit
                              ? "bg-rose-100 text-rose-700"
                              : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {slot.balanceAgents >= 0 ? "+" : ""}
                          {slot.balanceAgents.toFixed(1)} ag.
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-mono text-xs font-bold">
              <tr>
                <td className="px-4 py-3 font-sans text-slate-800">Total do Dia</td>
                <td className="px-3 py-3 text-center text-slate-500">—</td>
                <td className="px-3 py-3 text-center text-slate-500">—</td>
                <td className="px-3 py-3 text-center text-slate-500">—</td>
                <td className="px-3 py-3 text-right text-slate-600">
                  {day.totalGrossCalls.toFixed(1)}
                </td>
                <td className="px-3 py-3 text-right text-navy-900">
                  {day.totalNetCalls.toFixed(1)}
                </td>
                <td className="px-3 py-3 text-center text-slate-800">
                  {day.totalDemandCalls}
                </td>
                <td
                  className={`px-3 py-3 text-right ${
                    day.totalBalanceCalls >= 0 ? "text-emerald-600" : "text-rose-600"
                  }`}
                >
                  {day.totalBalanceCalls >= 0 ? "+" : ""}
                  {day.totalBalanceCalls.toFixed(1)}
                </td>
                <td className="px-4 py-3 text-right text-slate-500">
                  {day.totalEffectiveHours.toFixed(1)}h efet.
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
