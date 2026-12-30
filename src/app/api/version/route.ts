import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const APP_VERSION = (
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.VERCEL_DEPLOYMENT_ID ||
  "dev"
).slice(0, 12);

const DEPLOY_NOTE =
  (process.env.VERCEL_GIT_COMMIT_MESSAGE || "")
    .split("\n")[0]
    .trim()
    .slice(0, 90) || null;

export async function GET() {
  noStore();
  const user = getServerSessionUser();
  return NextResponse.json(
    {
      version: APP_VERSION,
      note: user ? DEPLOY_NOTE : null,
      checkedAt: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}
