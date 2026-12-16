import crypto from "crypto";
import { cookies } from "next/headers";
import type { AuthUser, HogwartsHouse } from "@/lib/hogwartsTheme";

export const SESSION_COOKIE_NAME = "hp_escala_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 dias

interface SessionPayload extends AuthUser {
  exp: number;
}

function getSessionSecret(): string {
  const envSecret =
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    "hogwarts-escala-pitstop-fallback-secret-2026";
  return crypto
    .createHash("sha256")
    .update(`hp-escala-v1:${envSecret}`)
    .digest("hex");
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const full = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  return Buffer.from(full, "base64").toString("utf8");
}

function signPart(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(encodedPayload)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function createSessionToken(user: AuthUser): string {
  const payload: SessionPayload = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = signPart(encoded);
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): AuthUser | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expectedSig = signPart(encoded);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as SessionPayload;
    if (!parsed.username || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;

    const validHouses: HogwartsHouse[] = [
      "gryffindor",
      "slytherin",
      "ravenclaw",
      "hufflepuff",
    ];
    const house: HogwartsHouse = validHouses.includes(parsed.house)
      ? parsed.house
      : "gryffindor";

    return {
      id: String(parsed.id),
      username: String(parsed.username),
      displayName: String(parsed.displayName),
      house,
      roleTitle: String(parsed.roleTitle || "Gestor de Operações"),
      isAdmin: Boolean(parsed.isAdmin),
      mustChangePassword: Boolean(parsed.mustChangePassword),
    };
  } catch {
    return null;
  }
}

export function getServerSessionUser(): AuthUser | null {
  const store = cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function getSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
