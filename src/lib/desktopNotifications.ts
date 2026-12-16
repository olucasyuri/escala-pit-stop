export type DesktopPermissionState =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

export interface DesktopPopupResult {
  ok: boolean;
  via: "window_notification" | "window_no_icon" | "service_worker" | "blocked" | "error";
  detail?: string;
}

const SOUND_STORAGE_KEY = "hp_notif_sound_enabled";
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null =
  null;

// Mantém referência ativa às notificações (evita coleta de lixo prematura no Chrome — mesmo padrão do WhatsApp Web)
const activeNotifications = new Set<Notification>();

export function getDesktopPermission(): DesktopPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return window.Notification.permission;
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(async (reg) => {
        try {
          await navigator.serviceWorker.ready;
        } catch {
          // ok
        }
        return reg;
      })
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export async function requestDesktopPermission(): Promise<DesktopPermissionState> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  void registerNotificationServiceWorker();
  if (window.Notification.permission === "granted") return "granted";
  try {
    const res = await window.Notification.requestPermission();
    return res;
  } catch {
    return window.Notification.permission;
  }
}

export function isNotifSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === null) return true;
    return raw === "1";
  } catch {
    return true;
  }
}

export function setNotifSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // silencioso
  }
}

// Som suave estilo Discord/WhatsApp (dois tons curtos via Web Audio API)
export function playDiscordLikeChime(): void {
  if (typeof window === "undefined" || !isNotifSoundEnabled()) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playNote = (
      freq: number,
      start: number,
      dur: number,
      peak: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };

    playNote(880, now, 0.12, 0.08);
    playNote(1174.66, now + 0.09, 0.16, 0.075);

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 450);
  } catch {
    // autoplay bloqueado antes da primeira interação
  }
}

function tryWindowNotification(opts: {
  title: string;
  body: string;
  icon?: string;
  onClick?: () => void;
}): Promise<"onshow" | "timeout" | "error"> {
  return new Promise((resolve) => {
    let settled = false;
    let cancelTimer: (() => void) | null = null;
    const finish = (status: "onshow" | "timeout" | "error") => {
      if (settled) return;
      settled = true;
      cancelTimer?.();
      resolve(status);
    };

    try {
      const notifOptions: NotificationOptions = {
        body: opts.body,
      };
      if (opts.icon) {
        notifOptions.icon = opts.icon;
      }

      const notif = new window.Notification(opts.title, notifOptions);
      activeNotifications.add(notif);

      notif.onshow = () => {
        finish("onshow");
      };
      notif.onerror = () => {
        activeNotifications.delete(notif);
        finish("error");
      };
      notif.onclose = () => {
        activeNotifications.delete(notif);
      };
      notif.onclick = () => {
        window.focus();
        notif.close();
        activeNotifications.delete(notif);
        opts.onClick?.();
      };

      // Alguns navegadores não disparam onshow rapidamente em segundo plano; considera entregue após 1.5s se não deu onerror
      cancelTimer = scheduleUnthrottledTimeout(1500, () => finish("timeout"));
    } catch {
      finish("error");
    }
  });
}

export async function showDesktopPopup(opts: {
  title: string;
  body: string;
  tag?: string;
  targetTab?: string;
  channelKey?: string;
  onClick?: () => void;
}): Promise<DesktopPopupResult> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      ok: false,
      via: "blocked",
      detail: "Navegador não suporta Notification API.",
    };
  }
  if (window.Notification.permission !== "granted") {
    return {
      ok: false,
      via: "blocked",
      detail: `Permissão atual: "${window.Notification.permission}". Clique em Ativar Pop-ups e permita no navegador.`,
    };
  }

  const iconUrl = `${window.location.origin}/owl-icon.png`;

  // 1. Padrão exato do WhatsApp Web: new Notification(title, { body, icon }) sem tag/silent restritivos
  const resWithIcon = await tryWindowNotification({
    title: opts.title,
    body: opts.body,
    icon: iconUrl,
    onClick: opts.onClick,
  });
  if (resWithIcon === "onshow" || resWithIcon === "timeout") {
    return {
      ok: true,
      via: "window_notification",
      detail:
        resWithIcon === "onshow"
          ? "onshow confirmado pelo navegador"
          : "enviado sem erro",
    };
  }

  // 2. Fallback sem ícone caso o Windows/Chrome rejeite o bitmap
  const resNoIcon = await tryWindowNotification({
    title: opts.title,
    body: opts.body,
    onClick: opts.onClick,
  });
  if (resNoIcon === "onshow" || resNoIcon === "timeout") {
    return {
      ok: true,
      via: "window_no_icon",
      detail:
        resNoIcon === "onshow"
          ? "onshow confirmado sem ícone"
          : "enviado sem ícone",
    };
  }

  // 3. Fallback via Service Worker (ex.: Chrome Android / PWA)
  try {
    const reg = await registerNotificationServiceWorker();
    if (reg && "showNotification" in reg) {
      await reg.showNotification(opts.title, {
        body: opts.body,
        icon: iconUrl,
        data: {
          targetTab: opts.targetTab || "chat",
          channelKey: opts.channelKey || null,
        },
      });
      return { ok: true, via: "service_worker" };
    }
  } catch (err) {
    return {
      ok: false,
      via: "error",
      detail: err instanceof Error ? err.message : "Erro ao exibir notificação.",
    };
  }

  return {
    ok: false,
    via: "error",
    detail: "O navegador recusou exibir a notificação (onerror).",
  };
}

// Timer em Web Worker: NÃO sofre throttling do Chrome/Edge quando o usuário muda para outra aba!
export function createUnthrottledPoller(
  intervalMs: number,
  onTick: () => void
): () => void {
  if (typeof window === "undefined") return () => {};

  if (typeof Worker !== "undefined" && typeof Blob !== "undefined") {
    try {
      const workerCode = `setInterval(function(){ postMessage("tick"); }, ${Math.max(
        1000,
        intervalMs
      )});`;
      const blob = new Blob([workerCode], { type: "application/javascript" });
      const blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(blobUrl);
      worker.onmessage = () => {
        onTick();
      };
      return () => {
        worker.terminate();
        URL.revokeObjectURL(blobUrl);
      };
    } catch {
      // fallback abaixo
    }
  }

  const id = window.setInterval(onTick, intervalMs);
  return () => window.clearInterval(id);
}

// Timeout único em Web Worker (para o teste de 5s disparar exato mesmo em outra aba)
export function scheduleUnthrottledTimeout(
  delayMs: number,
  onDone: () => void
): () => void {
  if (typeof window === "undefined") return () => {};

  if (typeof Worker !== "undefined" && typeof Blob !== "undefined") {
    try {
      const workerCode = `setTimeout(function(){ postMessage("done"); }, ${Math.max(
        100,
        delayMs
      )});`;
      const blob = new Blob([workerCode], { type: "application/javascript" });
      const blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(blobUrl);
      worker.onmessage = () => {
        worker.terminate();
        URL.revokeObjectURL(blobUrl);
        onDone();
      };
      return () => {
        worker.terminate();
        URL.revokeObjectURL(blobUrl);
      };
    } catch {
      // fallback abaixo
    }
  }

  const id = window.setTimeout(onDone, delayMs);
  return () => window.clearTimeout(id);
}

// Redimensiona/comprime imagens grandes no navegador (mantendo GIFs intactos)
export async function prepareChatImageFile(file: File): Promise<File> {
  if (file.type === "image/gif" || file.size <= 350 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1440;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      const targetType =
        file.type === "image/png" ? "image/png" : "image/jpeg";
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const ext = targetType === "image/png" ? "png" : "jpg";
          const baseName = file.name.replace(/\.[^.]+$/, "") || "imagem";
          resolve(
            new File([blob], `${baseName}.${ext}`, { type: targetType })
          );
        },
        targetType,
        0.84
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}
