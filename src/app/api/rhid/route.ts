import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { getServerSessionUser } from "@/lib/authSession";
import {
  buildEmployeeSummary,
  fetchRhidActivePersons,
  fetchRhidApuracaoRange,
  getSaoPauloTodayIso,
  isRhidConfigured,
  shiftIsoDate,
  type RawRhidPerson,
} from "@/lib/rhidClient";
import type {
  RhidDetailResponse,
  RhidEmployeeSummary,
  RhidOverviewResponse,
} from "@/types/rhid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 30;

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function runNext() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runNext()
  );
  await Promise.all(runners);
  return results;
}

export async function GET(request: NextRequest) {
  noStore();
  const user = getServerSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sessão expirada. Faça login novamente." },
      { status: 401 }
    );
  }

  if (!isRhidConfigured()) {
    return NextResponse.json(
      {
        error:
          "Integração RHiD não configurada nas variáveis de ambiente da Vercel.",
      },
      { status: 503 }
    );
  }

  const todayIso = getSaoPauloTodayIso();
  const mode = request.nextUrl.searchParams.get("mode") || "overview";

  try {
    if (mode === "detail") {
      const personId = Number(request.nextUrl.searchParams.get("personId"));
      const personName =
        request.nextUrl.searchParams.get("personName") || `ID ${personId}`;
      if (!personId || Number.isNaN(personId)) {
        return NextResponse.json(
          { error: "Informe o personId do colaborador." },
          { status: 400 }
        );
      }

      const endParam = request.nextUrl.searchParams.get("endDate");
      const startParam = request.nextUrl.searchParams.get("startDate");

      const endDate =
        endParam && /^\d{4}-\d{2}-\d{2}$/.test(endParam) ? endParam : todayIso;
      const startDate =
        startParam && /^\d{4}-\d{2}-\d{2}$/.test(startParam)
          ? startParam
          : shiftIsoDate(endDate, -14);

      const days = await fetchRhidApuracaoRange(personId, startDate, endDate);
      const closed = days.filter((d) => d.date < todayIso);
      const latestConsolidated =
        closed[closed.length - 1] || days[days.length - 1];

      const detail: RhidDetailResponse = {
        personId,
        personName,
        startDate,
        endDate,
        syncedAt: new Date().toISOString(),
        latestConsolidatedBhMinutes: latestConsolidated?.bhBalanceMinutes || 0,
        totalWorkedMinutes: days.reduce((acc, d) => acc + d.workedMinutes, 0),
        totalExtraMinutes: days.reduce((acc, d) => acc + d.extraMinutes, 0),
        totalDelayMinutes: days.reduce(
          (acc, d) => acc + d.absenceDelayMinutes,
          0
        ),
        days: [...days].reverse(), // mais recente primeiro no espelho
      };

      return NextResponse.json(detail, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    }

    // Overview: todos os ativos na data selecionada (+ últimos 2 dias para saldo consolidado de BH)
    const dateParam = request.nextUrl.searchParams.get("date");
    const selectedDate =
      dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
        ? dateParam
        : todayIso;
    const rangeStart = shiftIsoDate(selectedDate, -2);

    const persons: RawRhidPerson[] = await fetchRhidActivePersons();

    const employees: RhidEmployeeSummary[] = await mapWithConcurrency(
      persons,
      8,
      async (person) => {
        try {
          const days = await fetchRhidApuracaoRange(
            person.id,
            rangeStart,
            selectedDate
          );
          return buildEmployeeSummary(person, days, selectedDate, todayIso);
        } catch {
          return buildEmployeeSummary(person, [], selectedDate, todayIso);
        }
      }
    );

    const overview: RhidOverviewResponse = {
      selectedDate,
      todayIso,
      syncedAt: new Date().toISOString(),
      totalActive: employees.length,
      punchedCount: employees.filter((e) => e.punchesCount > 0).length,
      positiveBhCount: employees.filter((e) => e.bhConsolidatedMinutes > 0)
        .length,
      negativeBhCount: employees.filter((e) => e.bhConsolidatedMinutes < 0)
        .length,
      pendingCount: employees.filter(
        (e) => e.hasPending || e.statusTag === "atraso" || e.statusTag === "falta"
      ).length,
      employees,
    };

    return NextResponse.json(overview, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Erro ao consultar a API do RHiD.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
