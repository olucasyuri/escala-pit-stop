"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle, Info, X } from "lucide-react";

export type KpiStatus = "good" | "warning" | "critical" | "info" | "neutral";

interface KpiCardProps {
  title: string;
  value: string | number;
  unit?: string;
  icon?: React.ReactNode;
  status?: KpiStatus;
  statusLabel?: string;
  summary: string;
  progressPct?: number;
  progressLabel?: string;
  helpWhat: string;
  helpFormula?: string;
  helpTarget?: string;
}

const CARD_TONE: Record<
  KpiStatus,
  {
    border: string;
    bg: string;
    badge: string;
    bar: string;
    value: string;
    iconBg: string;
  }
> = {
  good: {
    border: "border-emerald-200",
    bg: "bg-white",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    bar: "bg-emerald-500",
    value: "text-emerald-900",
    iconBg: "bg-emerald-50 text-emerald-700",
  },
  warning: {
    border: "border-amber-300",
    bg: "bg-amber-50/25",
    badge: "bg-amber-100 text-amber-900 border-amber-300",
    bar: "bg-amber-500",
    value: "text-amber-950",
    iconBg: "bg-amber-100 text-amber-700",
  },
  critical: {
    border: "border-rose-300",
    bg: "bg-rose-50/40",
    badge: "bg-rose-100 text-rose-800 border-rose-300",
    bar: "bg-rose-500",
    value: "text-rose-800",
    iconBg: "bg-rose-100 text-rose-700",
  },
  info: {
    border: "border-sky-200",
    bg: "bg-white",
    badge: "bg-sky-50 text-sky-800 border-sky-200",
    bar: "bg-sky-500",
    value: "text-slate-900",
    iconBg: "bg-sky-50 text-sky-700",
  },
  neutral: {
    border: "border-slate-200",
    bg: "bg-white",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    bar: "bg-slate-500",
    value: "text-slate-900",
    iconBg: "bg-slate-100 text-slate-700",
  },
};

export function KpiCard({
  title,
  value,
  unit,
  icon,
  status = "neutral",
  statusLabel,
  summary,
  progressPct,
  progressLabel,
  helpWhat,
  helpFormula,
  helpTarget,
}: KpiCardProps) {
  const [showHelp, setShowHelp] = useState(false);
  const tone = CARD_TONE[status];
  const clampedPct =
    typeof progressPct === "number" && Number.isFinite(progressPct)
      ? Math.max(0, Math.min(100, Math.round(progressPct)))
      : null;

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border p-4 shadow-sm transition ${tone.border} ${tone.bg}`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              {title}
            </p>
            {statusLabel && (
              <span
                className={`mt-1 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${tone.badge}`}
              >
                {statusLabel}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {icon && (
              <div className={`rounded-xl p-1.5 ${tone.iconBg}`}>{icon}</div>
            )}
            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              title={showHelp ? "Fechar explicação" : "Entender este indicador"}
              aria-label={`Explicação do indicador ${title}`}
              className={`rounded-lg p-1 transition ${
                showHelp
                  ? "bg-slate-800 text-white"
                  : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              }`}
            >
              {showHelp ? (
                <X className="h-3.5 w-3.5" />
              ) : (
                <HelpCircle className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-baseline gap-1.5">
          <span className={`font-mono text-2xl font-extrabold sm:text-[26px] ${tone.value}`}>
            {value}
          </span>
          {unit && (
            <span className="text-xs font-semibold text-slate-500">{unit}</span>
          )}
        </div>

        {clampedPct !== null && (
          <div className="mt-2">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
              <div
                className={`h-full rounded-full transition-all ${tone.bar}`}
                style={{ width: `${clampedPct}%` }}
              />
            </div>
            {progressLabel && (
              <p className="mt-1 text-[10px] font-semibold text-slate-500">
                {progressLabel}
              </p>
            )}
          </div>
        )}
      </div>

      <p className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] leading-snug text-slate-600">
        {summary}
      </p>

      {showHelp && (
        <div className="mt-2.5 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-700">
          <p>
            <strong className="text-slate-900">O que é:</strong> {helpWhat}
          </p>
          {helpFormula && (
            <p>
              <strong className="text-slate-900">Como é calculado:</strong>{" "}
              {helpFormula}
            </p>
          )}
          {helpTarget && (
            <p>
              <strong className="text-slate-900">Meta / Referência:</strong>{" "}
              {helpTarget}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

interface SummaryHighlight {
  label: string;
  value: string;
  tone?: "good" | "warning" | "critical" | "neutral";
}

interface ExecutiveSummaryBannerProps {
  status: "good" | "warning" | "critical" | "info";
  eyebrow: string;
  headline: string;
  description: string;
  highlights?: SummaryHighlight[];
  action?: React.ReactNode;
}

const BANNER_TONE: Record<
  ExecutiveSummaryBannerProps["status"],
  {
    wrapper: string;
    stripe: string;
    eyebrow: string;
    icon: React.ReactNode;
  }
> = {
  good: {
    wrapper: "border-emerald-200 bg-emerald-50/60",
    stripe: "bg-emerald-500",
    eyebrow: "text-emerald-800",
    icon: <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />,
  },
  warning: {
    wrapper: "border-amber-300 bg-amber-50/70",
    stripe: "bg-amber-500",
    eyebrow: "text-amber-900",
    icon: <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />,
  },
  critical: {
    wrapper: "border-rose-300 bg-rose-50/70",
    stripe: "bg-rose-500",
    eyebrow: "text-rose-800",
    icon: <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" />,
  },
  info: {
    wrapper: "border-sky-200 bg-sky-50/60",
    stripe: "bg-sky-500",
    eyebrow: "text-sky-800",
    icon: <Info className="h-5 w-5 shrink-0 text-sky-600" />,
  },
};

const HIGHLIGHT_TONE: Record<
  NonNullable<SummaryHighlight["tone"]>,
  string
> = {
  good: "bg-emerald-100/80 text-emerald-900 border-emerald-200",
  warning: "bg-amber-100/80 text-amber-950 border-amber-300",
  critical: "bg-rose-100/80 text-rose-900 border-rose-300",
  neutral: "bg-white text-slate-800 border-slate-200",
};

export function ExecutiveSummaryBanner({
  status,
  eyebrow,
  headline,
  description,
  highlights,
  action,
}: ExecutiveSummaryBannerProps) {
  const tone = BANNER_TONE[status];

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border p-4 shadow-sm ${tone.wrapper}`}
    >
      <div className={`absolute inset-y-0 left-0 w-1.5 ${tone.stripe}`} />
      <div className="flex flex-col gap-3 pl-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5">{tone.icon}</div>
          <div className="min-w-0">
            <p
              className={`text-[10px] font-extrabold uppercase tracking-wider ${tone.eyebrow}`}
            >
              {eyebrow}
            </p>
            <h3 className="mt-0.5 text-sm font-extrabold text-slate-900 sm:text-[15px]">
              {headline}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
              {description}
            </p>
            {highlights && highlights.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {highlights.map((h) => (
                  <span
                    key={h.label}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] ${
                      HIGHLIGHT_TONE[h.tone || "neutral"]
                    }`}
                  >
                    <span className="font-medium opacity-80">{h.label}:</span>
                    <strong className="font-mono font-extrabold">{h.value}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        {action && <div className="shrink-0 pl-8 lg:pl-0">{action}</div>}
      </div>
    </section>
  );
}
