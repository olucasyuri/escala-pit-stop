"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Scale,
} from "lucide-react";
import {
  computeControlDeskMonthSummary,
  formatBrDate,
  formatDayMonth,
  getDefaultCompOffMonday,
  shiftMonth,
} from "@/lib/scheduleEngine";
import { exportControlDeskCsv } from "@/lib/csvExport";
import type { ControlDeskMember, ControlDeskSaturdayShift } from "@/types/schedule";

interface ControlDeskTabProps {
  members: ControlDeskMember[];
  shifts: ControlDeskSaturdayShift[];
  onToggleSaturdayWork: (memberId: string, saturdayDate: string) => void;
  onUpdateCompOffDate: (memberId: string, saturdayDate: string, compOffDate: string) => void;
  onAddMember: () => void;
  onEditMember: (member: ControlDeskMember) => void;
}

export function ControlDeskTab({
  members,
  shifts,
  onToggleSaturdayWork,
  onUpdateCompOffDate,
  onAddMember,
  onEditMember,
}: ControlDeskTabProps) {
  const [viewMode, setViewMode] = useState<"bimestre" | "mes">("bimestre");
  const [focusMonth, setFocusMonth] = useState<{ year: number; month: number }>({
    year: 2026,
    month: 12,
  });

  const activeMembers = useMemo(
    () => members.filter((m) => m.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [members]
  );

  const shiftMap = useMemo(() => {
    const map = new Map<string, ControlDeskSaturdayShift>();
    for (const s of shifts) {
      map.set(`${s.memberId}__${s.saturdayDate}`, s);
    }
    return map;
  }, [shifts]);

  const monthsToRender = useMemo(() => {
    if (viewMode === "bimestre") {
      const next = shiftMonth(focusMonth.year, focusMonth.month, 1);
      return [focusMonth, next];
    }
    return [focusMonth];
  }, [viewMode, focusMonth]);

  const monthSummaries = useMemo(
    () =>
      monthsToRender.map((m) =>
        computeControlDeskMonthSummary(members, shifts, m.year, m.month)
      ),
    [monthsToRender, members, shifts]
  );

  // Equilíbrio geral de sábados trabalhados por colaborador (nos meses visíveis + total histórico)
  const balanceStats = useMemo(() => {
    const visibleSaturdays = new Set(monthSummaries.flatMap((s) => s.saturdays));
    const stats = activeMembers.map((m) => {
      const visibleWorked = shifts.filter(
        (s) => s.memberId === m.id && s.works && visibleSaturdays.has(s.saturdayDate)
      ).length;
      const totalWorked = shifts.filter((s) => s.memberId === m.id && s.works).length;
      return { member: m, visibleWorked, totalWorked };
    });
    const maxVisible = Math.max(1, ...stats.map((s) => s.visibleWorked));
    return { stats, maxVisible };
  }, [activeMembers, shifts, monthSummaries]);

  return (
    <div className="space-y-6">
      {/* Cabeçalho estilo corporativo inspirado na Imagem 2 */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="bg-navy-900 px-5 py-4 text-white">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                ESCALA 5×2 — CONTROL DESK
              </h2>
              <p className="text-xs text-slate-300">
                Horário padrão: 08h às 18h · Trabalha o sábado o dia todo e ganha 1 folga
                compensatória na semana seguinte
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-white/10 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode("bimestre")}
                  className={`rounded-lg px-3 py-1 font-semibold transition ${
                    viewMode === "bimestre"
                      ? "bg-white text-navy-900"
                      : "text-slate-200 hover:text-white"
                  }`}
                >
                  2 Meses (Bimestre)
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("mes")}
                  className={`rounded-lg px-3 py-1 font-semibold transition ${
                    viewMode === "mes"
                      ? "bg-white text-navy-900"
                      : "text-slate-200 hover:text-white"
                  }`}
                >
                  Mês Único
                </button>
              </div>

              <button
                type="button"
                onClick={onAddMember}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-600"
              >
                <Plus className="h-3.5 w-3.5" />
                Novo Analista
              </button>
            </div>
          </div>
        </div>

        {/* Barra de navegação de mês */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFocusMonth((prev) => shiftMonth(prev.year, prev.month, -1))}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
              title="Mês anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-bold text-navy-900">
              {monthSummaries.map((s) => s.title).join(" e ")}
            </span>
            <button
              type="button"
              onClick={() => setFocusMonth((prev) => shiftMonth(prev.year, prev.month, 1))}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
              title="Próximo mês"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            {(focusMonth.year !== 2026 || focusMonth.month !== 12) && (
              <button
                type="button"
                onClick={() => setFocusMonth({ year: 2026, month: 12 })}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Dez/2026 &amp; Jan/2027
              </button>
            )}
          </div>

          <p className="text-xs text-slate-500">
            Clique em qualquer sábado para alternar{" "}
            <span className="font-semibold text-emerald-700">Trabalha</span> /{" "}
            <span className="font-semibold text-slate-600">Folga</span> — a folga
            compensatória é gerada automaticamente na segunda-feira seguinte.
          </p>
        </div>
      </div>

      {/* Blocos Mensais (idênticos ao Excel da Imagem 2 + interativos) */}
      <div className="space-y-6">
        {monthSummaries.map((summary) => {
          // Em Dezembro/2026, destacamos todos os sábados do mês, mas deixamos claro se algum não tiver ninguém
          return (
            <section
              key={`${summary.year}-${summary.month}`}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            >
              {/* Cabeçalho do mês */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1c4670] px-5 py-3 text-white">
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-sky-200" />
                  <h3 className="text-sm font-bold uppercase tracking-wide">
                    {summary.title}
                  </h3>
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px]">
                    {summary.saturdays.length} sábados · {summary.totalSaturdaysScheduled}{" "}
                    escalado(s)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    exportControlDeskCsv(
                      members,
                      shifts,
                      summary.saturdays,
                      summary.title
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV {summary.title}
                </button>
              </div>

              {/* Alertas inteligentes de cobertura */}
              {(summary.uncoveredSaturdays.length > 0 ||
                summary.compOffConflicts.length > 0) && (
                <div className="flex flex-wrap gap-3 border-b border-amber-200 bg-amber-50/70 px-5 py-2.5 text-xs text-amber-900">
                  {summary.uncoveredSaturdays.length > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      Sábados sem plantão:{" "}
                      <strong>
                        {summary.uncoveredSaturdays.map(formatDayMonth).join(", ")}
                      </strong>
                    </span>
                  )}
                  {summary.compOffConflicts.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-rose-700">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Conflito de folga compensatória no mesmo dia:{" "}
                      {summary.compOffConflicts
                        .map(
                          (c) =>
                            `${formatBrDate(c.date)} (${c.memberNames.join(" & ")})`
                        )
                        .join("; ")}
                    </span>
                  )}
                </div>
              )}

              {/* Tabela de Sábados */}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-center text-xs">
                  <thead>
                    <tr className="bg-[#235282] text-white">
                      <th className="w-44 px-4 py-2.5 text-left font-semibold">
                        Colaborador
                      </th>
                      <th className="w-32 px-3 py-2.5 font-semibold">Horário</th>
                      {summary.saturdays.map((sat) => (
                        <th key={sat} className="px-3 py-2.5 font-semibold">
                          {formatDayMonth(sat)} (Sáb.)
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeMembers.map((member) => (
                      <tr key={member.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-2.5 text-left">
                          <button
                            type="button"
                            onClick={() => onEditMember(member)}
                            className="group inline-flex items-center gap-1.5 font-semibold text-slate-900 hover:text-navy-700"
                          >
                            {member.name}
                            <Pencil className="h-3 w-3 text-slate-300 opacity-0 transition group-hover:opacity-100" />
                          </button>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-600">
                          {member.defaultSchedule}
                        </td>
                        {summary.saturdays.map((sat) => {
                          const sh = shiftMap.get(`${member.id}__${sat}`);
                          const works = Boolean(sh?.works);

                          return (
                            <td key={sat} className="p-1.5">
                              <button
                                type="button"
                                onClick={() => onToggleSaturdayWork(member.id, sat)}
                                className={`w-full rounded-lg px-3 py-2 text-xs font-semibold transition ${
                                  works
                                    ? "border border-emerald-200 bg-emerald-100/80 text-emerald-800 hover:bg-emerald-200/80"
                                    : "border border-slate-200/70 bg-slate-100/70 text-slate-500 hover:bg-slate-200/70"
                                }`}
                              >
                                {works ? "Trabalha" : "Folga"}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Subtabela: Folgas Compensatórias (igual à Imagem 2, com edição de data!) */}
              <div className="border-t border-slate-200 bg-slate-50/50 p-4">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="bg-sky-100/80 px-4 py-2 text-xs font-bold text-[#1c4670]">
                    Folgas compensatórias — {summary.title}
                  </div>
                  {summary.compOffByMember.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-slate-400">
                      Nenhum sábado escalado neste mês ainda. Clique em um sábado acima
                      para escalar e gerar a folga compensatória.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {summary.compOffByMember.map((entry) => (
                        <div
                          key={entry.member.id}
                          className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            <span className="text-xs font-bold text-slate-900">
                              {entry.member.name}
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              {entry.saturdaysWorked.length} folga(s)
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {entry.saturdaysWorked.map((sat) => {
                              const sh = shiftMap.get(`${entry.member.id}__${sat}`);
                              const compOff =
                                sh?.compOffDate || getDefaultCompOffMonday(sat);
                              return (
                                <div
                                  key={sat}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                                >
                                  <span className="text-slate-500">
                                    Sáb {formatDayMonth(sat)} →
                                  </span>
                                  <input
                                    type="date"
                                    value={compOff}
                                    onChange={(e) => {
                                      if (e.target.value) {
                                        onUpdateCompOffDate(
                                          entry.member.id,
                                          sat,
                                          e.target.value
                                        );
                                      }
                                    }}
                                    className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-navy-900 focus:border-navy-700 focus:outline-none"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* Painel Analítico de Equilíbrio de Rodízio do Control Desk */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-navy-800" />
          <h3 className="text-sm font-bold text-slate-900">
            Equilíbrio do Rodízio de Sábados — Control Desk
          </h3>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          Distribuição de sábados escalados no período exibido vs total acumulado para
          garantir divisão justa entre a equipe.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {balanceStats.stats.map(({ member, visibleWorked, totalWorked }) => {
            const pct = Math.round((visibleWorked / balanceStats.maxVisible) * 100);
            return (
              <div
                key={member.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">{member.name}</span>
                  <span className="font-mono text-xs font-bold text-navy-900">
                    {visibleWorked} sáb.
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    style={{ width: `${pct}%` }}
                    className="h-full rounded-full bg-navy-800 transition-all"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Total histórico registrado:{" "}
                  <strong className="font-mono text-slate-700">
                    {totalWorked} sábado(s)
                  </strong>{" "}
                  ({totalWorked} folga(s) compensatória(s))
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
