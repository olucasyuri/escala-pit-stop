export type DesktopPermissionState =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

const SOUND_STORAGE_KEY = "hp_notif_sound_enabled";

export function getDesktopPermission(): DesktopPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return window.Notification.permission;
}

export async function requestDesktopPermission(): Promise<DesktopPermissionState> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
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

// Som suave estilo Discord (dois tons curtos via Web Audio API, sem arquivos externos)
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

    const playNote = (freq: number, start: number, dur: number, peak: number) => {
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

export function showDesktopPopup(opts: {
  title: string;
  body: string;
  tag?: string;
  onClick?: () => void;
}): boolean {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return false;
  }
  if (window.Notification.permission !== "granted") {
    return false;
  }

  try {
    const notif = new window.Notification(opts.title, {
      body: opts.body,
      tag: opts.tag,
      silent: false,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
      opts.onClick?.();
    };
    setTimeout(() => notif.close(), 8000);
    return true;
  } catch {
    return false;
  }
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
