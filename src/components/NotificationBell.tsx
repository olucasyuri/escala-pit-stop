"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  CheckCheck,
  Megaphone,
  MessageSquare,
  Palmtree,
  UserMinus,
  X,
} from "lucide-react";
import {
  ABSENCE_REASON_META,
  addDays,
  daysDiff,
  formatBrDate,
  getTodayIso,
} from "@/lib/scheduleEngine";
import type { TeamAbsence, TeamAnnouncement } from "@/types/schedule";
import type { AppSectionId } from "@/components/OverviewAnalyticsTab";

interface NotificationBellProps {
  username: string;
  absences: TeamAbsence[];
  announcements: TeamAnnouncement[];
  chatUnreadCount: number;
  onNavigate: (tab: AppSectionId) => void;
}

interface ReminderItem {
  id: string;
  kind: "chat" | "vacation" | "announcement" | "off";
  title: string;
  subtitle: string;
  badge: string;
  targetTab: AppSectionId;
  urgent: boolean;
  alwaysUnread?: boolean;
}

export function NotificationBell({
  username,
  absences,
  announcements,
  chatUnreadCount,
  onNavigate,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [seenIds, setSeenIds] = useState<string[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const storageKey = `hp_seen_reminders_${username.toLowerCase()}`;
  const todayIso = useMemo(() => getTodayIso(), []);
  const tomorrowIso = useMemo(() => addDays(todayIso, 1), [todayIso]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setSeenIds(parsed.map((x) => String(x)));
        }
      }
    } catch {
      // silencioso
    }
  }, [storageKey]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", onOutside);
    }
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  const reminders = useMemo<ReminderItem[]>(() => {
    const items: ReminderItem[] = [];

    // 1. Mensagens não lidas no Corujal (sempre destacam enquanto não lidas!)
    if (chatUnreadCount > 0) {
      items.push({
        id: `chat-unread-${chatUnreadCount}`,
        kind: "chat",
        title:
          chatUnreadCount === 1
            ? "1 mensagem não lida no Corujal"
            : `${chatUnreadCount} mensagens não lidas no Corujal`,
        subtitle: "Clique para abrir o chat e ler as mensagens pendentes.",
        badge: "Chat",
        targetTab: "chat",
        urgent: true,
        alwaysUnread: true,
      });
    }

    // 2. Lembretes de Férias (em andamento hoje, começando nos próximos 10 dias ou retornando amanhã)
    const vacations = absences.filter((a) => a.reasonType === "ferias");
    for (const v of vacations) {
      const returnDate = addDays(v.endDate, 1);
      if (todayIso >= v.startDate && todayIso <= v.endDate) {
        const remaining = daysDiff(todayIso, v.endDate) + 1;
        items.push({
          id: `vac-active-${v.id}-${todayIso}`,
          kind: "vacation",
          title:
            remaining <= 2
              ? `${v.personName} retorna de férias em breve`
              : `${v.personName} está de férias hoje`,
          subtitle: `Período ${formatBrDate(v.startDate)} → ${formatBrDate(
            v.endDate
          )} · Retorno ${formatBrDate(returnDate)}`,
          badge: "Férias",
          targetTab: "vacations",
          urgent: remaining <= 2,
        });
      } else if (v.startDate > todayIso) {
        const until = daysDiff(todayIso, v.startDate);
        if (until <= 10) {
          items.push({
            id: `vac-soon-${v.id}-${v.startDate}`,
            kind: "vacation",
            title:
              until === 1
                ? `Férias de ${v.personName} começam amanhã!`
                : `Férias de ${v.personName} em ${until} dias`,
            subtitle: `Início ${formatBrDate(v.startDate)} até ${formatBrDate(
              v.endDate
            )}`,
            badge: "Férias",
            targetTab: "vacations",
            urgent: until <= 3,
          });
        }
      }
    }

    // 3. Faltas / Ausências OFF hoje ou agendadas para amanhã
    const offs = absences.filter((a) => a.reasonType !== "ferias");
    for (const o of offs) {
      const meta = ABSENCE_REASON_META[o.reasonType];
      if (todayIso >= o.startDate && todayIso <= o.endDate) {
        items.push({
          id: `off-today-${o.id}-${todayIso}`,
          kind: "off",
          title: `OFF hoje: ${o.personName} (${meta.shortLabel})`,
          subtitle: `${formatBrDate(o.startDate)} → ${formatBrDate(o.endDate)}${
            o.reasonDetail ? ` · ${o.reasonDetail}` : ""
          }`,
          badge: "OFF Hoje",
          targetTab: "absences",
          urgent: true,
        });
      } else if (o.startDate === tomorrowIso) {
        items.push({
          id: `off-tomorrow-${o.id}-${tomorrowIso}`,
          kind: "off",
          title: `Amanhã OFF: ${o.personName} (${meta.shortLabel})`,
          subtitle: `Início agendado para ${formatBrDate(o.startDate)}`,
          badge: "Amanhã",
          targetTab: "absences",
          urgent: false,
        });
      }
    }

    // 4. Avisos ativos do Mural (não expirados)
    for (const ann of announcements) {
      if (ann.expiresAt && ann.expiresAt < todayIso) continue;
      items.push({
        id: `ann-${ann.id}`,
        kind: "announcement",
        title: ann.title,
        subtitle: ann.content.slice(0, 95) + (ann.content.length > 95 ? "..." : ""),
        badge:
          ann.priority === "alta" || ann.category === "urgente"
            ? "Urgente"
            : "Aviso",
        targetTab: "announcements",
        urgent: ann.priority === "alta" || ann.category === "urgente",
      });
    }

    return items;
  }, [absences, announcements, chatUnreadCount, todayIso, tomorrowIso]);

  const seenSet = useMemo(() => new Set(seenIds), [seenIds]);

  const unreadRemindersCount = useMemo(
    () =>
      reminders.filter((r) => r.alwaysUnread || !seenSet.has(r.id)).length,
    [reminders, seenSet]
  );

  const persistSeen = (nextIds: string[]) => {
    const unique = Array.from(new Set(nextIds)).slice(-200);
    setSeenIds(unique);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(unique));
    } catch {
      // silencioso
    }
  };

  const handleClickReminder = (item: ReminderItem) => {
    if (!item.alwaysUnread) {
      persistSeen([...seenIds, item.id]);
    }
    setOpen(false);
    onNavigate(item.targetTab);
  };

  const handleMarkAllSeen = () => {
    const dismissible = reminders
      .filter((r) => !r.alwaysUnread)
      .map((r) => r.id);
    persistSeen([...seenIds, ...dismissible]);
  };

  const renderIcon = (kind: ReminderItem["kind"]) => {
    if (kind === "chat") {
      return <MessageSquare className="h-4 w-4 text-rose-600" />;
    }
    if (kind === "vacation") {
      return <Palmtree className="h-4 w-4 text-teal-700" />;
    }
    if (kind === "off") {
      return <UserMinus className="h-4 w-4 text-amber-700" />;
    }
    return <Megaphone className="h-4 w-4 text-[#740001]" />;
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`relative inline-flex items-center justify-center rounded-xl border p-2 transition ${
          open
            ? "border-amber-500 bg-[#1a132b] text-amber-200"
            : "border-amber-300/70 bg-white text-stone-700 hover:bg-amber-50"
        }`}
        title="Sino de Lembretes (Férias, Avisos, OFF e Chat)"
        aria-label="Abrir lembretes"
      >
        <Bell className="h-4 w-4" />
        {unreadRemindersCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 font-mono text-[10px] font-bold text-white shadow-sm ring-2 ring-[#fffdf8]">
            {unreadRemindersCount > 9 ? "9+" : unreadRemindersCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed left-3 right-3 top-16 z-50 overflow-hidden rounded-2xl border border-amber-300/80 bg-[#fffdf8] shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-96">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-amber-400/30 bg-gradient-to-r from-[#1a132b] to-[#3a1624] px-4 py-3 text-amber-50">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-amber-300" />
              <div>
                <p className="font-display text-xs font-bold tracking-wide text-amber-100">
                  Sino de Lembretes
                </p>
                <p className="text-[10px] text-amber-200/70">
                  Férias, avisos, OFF do dia e mensagens
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {reminders.some((r) => !r.alwaysUnread && !seenSet.has(r.id)) && (
                <button
                  type="button"
                  onClick={handleMarkAllSeen}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-white/20"
                  title="Marcar lembretes como vistos"
                >
                  <CheckCheck className="h-3 w-3" />
                  Vistos
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-amber-200/70 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Lista de lembretes */}
          <div className="max-h-[68vh] divide-y divide-amber-100 overflow-y-auto">
            {reminders.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-stone-500">
                <span className="mb-1 block text-2xl">✨</span>
                Tudo em dia! Nenhum lembrete pendente no momento.
              </div>
            ) : (
              reminders.map((item) => {
                const isUnread = item.alwaysUnread || !seenSet.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleClickReminder(item)}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-amber-50/80 ${
                      isUnread ? "bg-amber-50/40" : "bg-white opacity-75"
                    }`}
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-white shadow-sm">
                      {renderIcon(item.kind)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-stone-900">
                          {item.title}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                            item.urgent
                              ? "bg-rose-100 text-rose-700"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {item.badge}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-stone-500">
                        {item.subtitle}
                      </p>
                    </div>
                    {isUnread && (
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rose-600" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
