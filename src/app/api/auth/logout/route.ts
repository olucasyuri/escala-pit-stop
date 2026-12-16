import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/authSession";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const response = NextResponse.json(
    { ok: true, message: "Malfeito Feito! Sessão encerrada." },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
