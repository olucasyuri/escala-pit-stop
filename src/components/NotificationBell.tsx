"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellRing,
  CheckCheck,
  Megaphone,
  MessageSquare,
  Palmtree,
  UserMinus,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  ABSENCE_REASON_META,
  addDays,
  daysDiff,
  formatBrDate,
  getTodayIso,
} from "@/lib/scheduleEngine";
import {
  getDesktopPermission,
  isNotifSoundEnabled,
  playDiscordLikeChime,
  requestDesktopPermission,
  scheduleUnthrottledTimeout,
  setNotifSoundEnabled,
  showDesktopPopup,
  type DesktopPermissionState,
} from "@/lib/desktopNotifications";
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
  const [deskPerm, setDeskPerm] = useState<DesktopPermissionState>("default");
  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [testingDelay, setTestingDelay] = useState<boolean>(false);
  const [testFeedback, setTestFeedback] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const storageKey = `hp_seen_reminders_${username.toLowerCase()}`;
  const todayIso = useMemo(() => getTodayIso(), []);
  const tomorrowIso = useMemo(() => addDays(todayIso, 1), [todayIso]);

  useEffect(() => {
    setDeskPerm(getDesktopPermission());
    setSoundOn(isNotifSoundEnabled());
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
      setDeskPerm(getDesktopPermission());
      setSoundOn(isNotifSoundEnabled());
      document.addEventListener("mousedown", onOutside);
    }
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  const handleEnableDesktop = async () => {
    const perm = await requestDesktopPermission();
    setDeskPerm(perm);
    if (perm === "granted") {
      playDiscordLikeChime();
      const res = await showDesktopPopup({
        title: "🦉 Mapa do Maroto Ops — Notificações Ativas!",
        body: "Igual ao WhatsApp Web: pop-ups ativos mesmo trabalhando em outras abas.",
        targetTab: "chat",
      });
      setTestFeedback(
        res.ok
          ? `✅ Permissão concedida e banner enviado (${res.via}).`
          : `⚠️ ${res.detail || "Não foi possível exibir o banner."}`
      );
    } else if (perm === "denied") {
      setTestFeedback(
        "❌ Permissão bloqueada no navegador. Clique no ícone de cadeado/ajustes ao lado da URL e mude Notificações para Permitir."
      );
    }
  };

  const handleTestNow = async () => {
    playDiscordLikeChime();
    const res = await showDesktopPopup({
      title: "🦉 Teste Imediato — Corujal",
      body: "Se este banner subiu no canto do Windows, está 100% funcionando igual ao WhatsApp Web!",
      targetTab: "chat",
    });
    setTestFeedback(
      res.ok
        ? `✅ Banner entregue (${res.via}${res.detail ? ` · ${res.detail}` : ""})! Agora clique em "Testar em 5s" e mude de aba.`
        : `⚠️ ${res.detail || "Falha ao exibir notificação."}`
    );
  };

  const handleTestOtherTab = () => {
    setTestingDelay(true);
    setTestFeedback("Mude para outra aba AGORA — o pop-up sobe em 5s...");
    scheduleUnthrottledTimeout(5000, () => {
      void (async () => {
        playDiscordLikeChime();
        const res = await showDesktopPopup({
          title: "🦉 Teste em Outra Aba — Corujal!",
          body: "Funcionou igual ao WhatsApp Web! Clique aqui para voltar ao site.",
          targetTab: "chat",
        });
        setTestingDelay(false);
        setTestFeedback(
          res.ok
            ? `✅ Entregue (${res.via}${res.detail ? ` · ${res.detail}` : ""})! Se não apareceu no canto, verifique o ícone de cadeado da URL ou se está em aba anônima.`
            : `⚠️ ${res.detail || "O navegador bloqueou o pop-up."}`
        );
      })();
    });
  };

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setNotifSoundEnabled(next);
    if (next) playDiscordLikeChime();
  };

  const reminders = useMemo<ReminderItem[]>(() => {
    const items: ReminderItem[] = [];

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

    for (const ann of announcements) {
      if (ann.expiresAt && ann.expiresAt < todayIso) continue;
      items.push({
        id: `ann-${ann.id}`,
        kind: "announcement",
        title: ann.title,
        subtitle:
          ann.content.slice(0, 95) + (ann.content.length > 95 ? "..." : ""),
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
        {unreadRemindersCount > 0 ? (
          <BellRing className="h-4 w-4 text-[#740001]" />
        ) : (
          <Bell className="h-4 w-4" />
        )}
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

          {/* Barra de Pop-up Desktop (Windows/Mac estilo Discord) + Som */}
          <div className="space-y-1.5 border-b border-amber-200/80 bg-[#fbf6ea] px-4 py-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              {deskPerm === "granted" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Ativo
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleTestNow()}
                    className="rounded-md border border-stone-300 bg-white px-2 py-0.5 text-[10px] font-bold text-stone-700 hover:bg-amber-50"
                  >
                    Testar agora
                  </button>
                  <button
                    type="button"
                    disabled={testingDelay}
                    onClick={handleTestOtherTab}
                    className="rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-[#740001] hover:bg-amber-50 disabled:opacity-60"
                    title="Clique aqui e mude para outra aba para ver o pop-up aparecer em 5 segundos!"
                  >
                    {testingDelay ? "Mude de aba (5s)..." : "Testar em 5s"}
                  </button>
                </div>
              ) : deskPerm === "denied" ? (
                <span className="text-rose-700">
                  Bloqueado no navegador (libere no cadeado da URL)
                </span>
              ) : deskPerm === "unsupported" ? (
                <span className="text-stone-500">
                  Pop-up nativo indisponível neste navegador
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleEnableDesktop()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#740001] to-[#b8860b] px-2.5 py-1 text-[11px] font-bold text-amber-50 shadow-sm hover:brightness-110"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  Ativar Pop-up no PC (outras abas)
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleSound}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold transition ${
                  soundOn
                    ? "border-amber-300 bg-white text-stone-700 hover:bg-amber-50"
                    : "border-stone-200 bg-stone-100 text-stone-400"
                }`}
                title={soundOn ? "Silenciar som" : "Ativar som de notificação"}
              >
                {soundOn ? (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-amber-700" />
                    Som
                  </>
                ) : (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    Mudo
                  </>
                )}
              </button>
            </div>
            {deskPerm === "granted" && (
              <p className="text-[10px] text-stone-500">
                {testFeedback ||
                  "Mantenha esta aba aberta (mesmo em segundo plano). No Windows, ative Chrome/Edge em Configurações → Sistema → Notificações."}
              </p>
            )}
          </div>

          {/* Lista de lembretes */}
          <div className="max-h-[60vh] divide-y divide-amber-100 overflow-y-auto">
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
