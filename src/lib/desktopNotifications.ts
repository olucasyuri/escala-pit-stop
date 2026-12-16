export type DesktopPermissionState =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

const SOUND_STORAGE_KEY = "hp_notif_sound_enabled";
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null =
  null;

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

// Som suave estilo Discord (dois tons curtos via Web Audio API)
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

export async function showDesktopPopup(opts: {
  title: string;
  body: string;
  tag?: string;
  targetTab?: string;
  channelKey?: string;
  onClick?: () => void;
}): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return false;
  }
  if (window.Notification.permission !== "granted") {
    return false;
  }

  // Usa tag única por disparo para o Windows SEMPRE subir o banner novo (nunca substituir silenciosamente)
  const uniqueTag = opts.tag || `hp-notif-${Date.now()}`;

  // 1. Tenta via Service Worker (mais confiável em abas em segundo plano no Chrome/Edge Windows)
  try {
    const reg = await registerNotificationServiceWorker();
    if (reg && "showNotification" in reg) {
      await reg.showNotification(opts.title, {
        body: opts.body,
        icon: "/owl-icon.svg",
        badge: "/owl-icon.svg",
        tag: uniqueTag,
        silent: false,
        data: {
          targetTab: opts.targetTab || "chat",
          channelKey: opts.channelKey || null,
        },
      });
      return true;
    }
  } catch {
    // fallback para window.Notification
  }

  // 2. Fallback direto via Notification API
  try {
    const notif = new window.Notification(opts.title, {
      body: opts.body,
      icon: "/owl-icon.svg",
      tag: uniqueTag,
      silent: false,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
      opts.onClick?.();
    };
    setTimeout(() => notif.close(), 9000);
    return true;
  } catch {
    return false;
  }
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
