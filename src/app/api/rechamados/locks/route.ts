import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import { getSaoPauloTodayIso } from "@/lib/rhidClient";
import type { RechamadoEditLock } from "@/types/rechamados";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 20;

const LOCK_TTL_MS = 120_000; // 2 minutos (renovado por heartbeat a cada 30s)

interface RawLockRow {
  snapshot_date: string;
  client_key: string;
  client_name: string | null;
  locked_by_user_id: string;
  locked_by_name: string;
  locked_at: string;
  expires_at: string;
}

function normalizeClientMatchKey(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function mapLock(row: RawLockRow): RechamadoEditLock {
  return {
    snapshotDate: String(row.snapshot_date).slice(0, 10),
    clientKey: row.client_key,
    clientName: row.client_name,
    lockedByUserId: row.locked_by_user_id,
    lockedByName: row.locked_by_name,
    lockedAt: row.locked_at,
    expiresAt: row.expires_at,
  };
}

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    const rawDate = request.nextUrl.searchParams.get("date");
    const dateIso =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : getSaoPauloTodayIso();
    const nowIso = new Date().toISOString();

    const res = await supabase
      .from("rechamado_locks")
      .select("*")
      .eq("snapshot_date", dateIso)
      .gt("expires_at", nowIso);

    if (res.error) {
      return NextResponse.json({ error: res.error.message }, { status: 500 });
    }

    return NextResponse.json(
      {
        dateIso,
        locks: ((res.data || []) as RawLockRow[]).map(mapLock),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao buscar bloqueios." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase não configurado." }, { status: 500 });
  }

  try {
    // Suporta tanto application/json quanto text/plain vindo de navigator.sendBeacon
    const rawText = await request.text();
    const body = (rawText ? JSON.parse(rawText) : {}) as {
      action?: "acquire" | "heartbeat" | "release";
      snapshotDate?: string;
      clientKey?: string;
      clientName?: string | null;
      force?: boolean;
    };

    const action = body.action || "acquire";
    const snapshotDate =
      body.snapshotDate && /^\d{4}-\d{2}-\d{2}$/.test(body.snapshotDate)
        ? body.snapshotDate
        : getSaoPauloTodayIso();
    const clientKey = String(body.clientKey || "").trim();

    if (!clientKey) {
      return NextResponse.json(
        { error: "clientKey não informado." },
        { status: 400 }
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + LOCK_TTL_MS).toISOString();

    if (action === "release") {
      const targetNameKey = normalizeClientMatchKey(body.clientName);
      if (targetNameKey) {
        const dayLocksRes = await supabase
          .from("rechamado_locks")
          .select("*")
          .eq("snapshot_date", snapshotDate);
        const rows = (dayLocksRes.data || []) as RawLockRow[];
        const keysToDelete = rows
          .filter((r) => {
            const ownerOk = user.isAdmin || r.locked_by_user_id === user.id;
            if (!ownerOk) return false;
            return (
              r.client_key === clientKey ||
              (r.client_name &&
                normalizeClientMatchKey(r.client_name) === targetNameKey)
            );
          })
          .map((r) => r.client_key);
        if (keysToDelete.length > 0) {
          await supabase
            .from("rechamado_locks")
            .delete()
            .eq("snapshot_date", snapshotDate)
            .in("client_key", keysToDelete);
        }
      } else {
        const delQuery = supabase
          .from("rechamado_locks")
          .delete()
          .eq("snapshot_date", snapshotDate)
          .eq("client_key", clientKey);

        const finalQuery = user.isAdmin
          ? delQuery
          : delQuery.eq("locked_by_user_id", user.id);

        await finalQuery;
      }
      return NextResponse.json({ ok: true, released: true });
    }

    if (action === "heartbeat") {
      const upd = await supabase
        .from("rechamado_locks")
        .update({ expires_at: expiresIso })
        .eq("snapshot_date", snapshotDate)
        .eq("client_key", clientKey)
        .eq("locked_by_user_id", user.id)
        .select("*")
        .maybeSingle();

      if (upd.data) {
        return NextResponse.json({
          ok: true,
          renewed: true,
          lock: mapLock(upd.data as RawLockRow),
        });
      }
      // Se expirou, tenta readquirir somente se estiver livre
      const checkRes = await supabase
        .from("rechamado_locks")
        .select("*")
        .eq("snapshot_date", snapshotDate)
        .eq("client_key", clientKey)
        .maybeSingle();
      const existing = checkRes.data as RawLockRow | null;
      if (
        existing &&
        Date.parse(existing.expires_at) > nowMs &&
        existing.locked_by_user_id !== user.id
      ) {
        return NextResponse.json({
          ok: true,
          renewed: false,
          conflict: true,
          lock: mapLock(existing),
        });
      }
      const upRes = await supabase
        .from("rechamado_locks")
        .upsert(
          {
            snapshot_date: snapshotDate,
            client_key: clientKey,
            client_name: body.clientName ? String(body.clientName).trim() : null,
            locked_by_user_id: user.id,
            locked_by_name: user.displayName,
            locked_at: nowIso,
            expires_at: expiresIso,
          },
          { onConflict: "snapshot_date,client_key" }
        )
        .select("*")
        .single();
      return NextResponse.json({
        ok: true,
        renewed: true,
        conflict: false,
        lock: upRes.data ? mapLock(upRes.data as RawLockRow) : null,
      });
    }

    // action === "acquire"
    const targetNameKey = normalizeClientMatchKey(body.clientName);
    const dayLocksRes = await supabase
      .from("rechamado_locks")
      .select("*")
      .eq("snapshot_date", snapshotDate);

    const dayLocks = (dayLocksRes.data || []) as RawLockRow[];
    const existing =
      dayLocks.find((r) => r.client_key === clientKey) ||
      (targetNameKey
        ? dayLocks.find(
            (r) =>
              r.client_name &&
              normalizeClientMatchKey(r.client_name) === targetNameKey &&
              Date.parse(r.expires_at) > nowMs
          )
        : undefined) ||
      null;

    if (
      existing &&
      !body.force &&
      Date.parse(existing.expires_at) > nowMs &&
      existing.locked_by_user_id !== user.id
    ) {
      return NextResponse.json({
        ok: true,
        acquired: false,
        conflict: true,
        lock: mapLock(existing),
      });
    }

    // Remove eventual lock antigo com chave diferente para o mesmo nome (tv:... vs id:...)
    if (existing && existing.client_key !== clientKey) {
      await supabase
        .from("rechamado_locks")
        .delete()
        .eq("snapshot_date", snapshotDate)
        .eq("client_key", existing.client_key);
    }

    const upRes = await supabase
      .from("rechamado_locks")
      .upsert(
        {
          snapshot_date: snapshotDate,
          client_key: clientKey,
          client_name: body.clientName ? String(body.clientName).trim() : null,
          locked_by_user_id: user.id,
          locked_by_name: user.displayName,
          locked_at: nowIso,
          expires_at: expiresIso,
        },
        { onConflict: "snapshot_date,client_key" }
      )
      .select("*")
      .single();

    if (upRes.error || !upRes.data) {
      return NextResponse.json(
        { error: upRes.error?.message || "Erro ao reservar cliente para edição." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      acquired: true,
      conflict: false,
      lock: mapLock(upRes.data as RawLockRow),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao processar bloqueio." },
      { status: 500 }
    );
  }
}
