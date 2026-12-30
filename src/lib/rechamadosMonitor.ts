import type { SupabaseClient } from "@supabase/supabase-js";
import { getSaoPauloTodayIso, shiftIsoDate } from "@/lib/rhidClient";
import { loadSofthubsConfig, querySofthubs } from "@/lib/softhubsClient";
import {
  fetchWorkdeskChatRequesters,
  fetchWorkdeskLiveSnapshot,
} from "@/lib/workdeskTv";
import { checkSameDayReturnsFromReport } from "@/lib/rechamadoReturnWatcher";
import {
  EXCLUDED_SOFTHUBS_SECTORS_SQL,
  isAiAgentOwner,
  isExcludedTechnicalRechamadoOc,
  isFinancialOrCommercialOc,
  isInternalSoftcomClient,
} from "@/lib/rechamadoFilter";
import type { WorkdeskRequester } from "@/types/workdesk";
import type {
  RechamadoChannel,
  RechamadoEntryItem,
  RechamadoLiveOperator,
  RechamadoScope,
  RechamadosMonitorResponse,
  SameDayRechamadoClient,
} from "@/types/rechamados";

interface RawOcRow {
  id?: string | number | null;
  oc_id?: number | string | null;
  cliente?: string | null;
  uf?: string | null;
  cidade?: string | null;
  abertura_data?: string | null;
  abertura_hora?: string | null;
  data_cadastro?: string | null;
  assunto?: string | null;
  inicio?: string | null;
  termino?: string | null;
  abriu?: string | null;
  fechou?: string | null;
  fechou_setor?: string | null;
  fechou_subsetor?: string | null;
  tipo_atendimento?: string | null;
  motivo?: string | null;
  solucao?: string | null;
  comoUrgente?: string | null;
}

function normalizeClientNameKey(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function extractCleanReason(rawMotivo: string): string {
  const lines = String(rawMotivo || "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return "Motivo não informado";

  let first = lines[0]
    .replace(/\[[^\]]*>[^\]]*\]/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!first || first.length < 4) {
    first = lines.slice(0, 2).join(" · ").replace(/\s+/g, " ").trim();
  }
  if (first.length > 130) {
    return `${first.slice(0, 127).trim()}...`;
  }
  return first;
}

function extractSolutionSnippet(rawSolucao: string): string {
  const text = String(rawSolucao || "").replace(/\r/g, "\n").trim();
  if (!text) return "";

  const diagMatch = text.match(
    /\[DIAGN[OÓ]STICO\]\s*([\s\S]*?)(?=\n\s*\[|$)/i
  );
  const actionMatch = text.match(
    /\[A[CÇ][AÃ]O REALIZADA\]\s*([\s\S]*?)(?=\n\s*\[|$)/i
  );

  const parts: string[] = [];
  if (diagMatch && diagMatch[1]) {
    const d = diagMatch[1].replace(/\s+/g, " ").trim();
    if (d && d.toLowerCase() !== "nao se aplica" && d.toLowerCase() !== "não se aplica") {
      parts.push(d);
    }
  }
  if (actionMatch && actionMatch[1]) {
    const a = actionMatch[1].replace(/\s+/g, " ").trim();
    if (a && a.toLowerCase() !== "nao se aplica" && a.toLowerCase() !== "não se aplica") {
      parts.push(a);
    }
  }

  let out = parts.length > 0 ? parts.join(" — ") : "";
  if (!out) {
    out = text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => Boolean(l) && !/^\[.*\]$/.test(l))
      .slice(0, 2)
      .join(" · ")
      .replace(/\s+/g, " ")
      .trim();
  }
  if (out.length > 180) {
    return `${out.slice(0, 177).trim()}...`;
  }
  return out;
}

function detectSignals(
  owner: string,
  motivo: string,
  solucao: string,
  isUrgent: boolean
): string[] {
  const out: string[] = [];
  if (isUrgent) out.push("Urgente");

  const norm = `${motivo} ${solucao}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const ownerNorm = owner
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (
    ownerNorm.includes("falta contato") ||
    norm.includes("falta de contato") ||
    norm.includes("sem contato") ||
    norm.includes("tentativa de contato sem sucesso")
  ) {
    out.push("Falta de contato");
  }
  if (norm.includes("aguardando")) out.push("Aguardando");
  if (norm.includes("escalado")) out.push("Escalado");
  if (/caso\s*\d{4,}/i.test(norm)) out.push("Caso aberto");
  if (norm.includes("paliativo")) out.push("Paliativo");
  if (norm.includes("rechamado") || norm.includes("retorno")) {
    out.push("Retorno");
  }
  return out;
}

function toChannel(setor: string): RechamadoChannel {
  const up = setor.trim().toUpperCase();
  if (up === "CHAT") return "CHAT";
  if (up === "ESPECIALISTA") return "ESPECIALISTA";
  if (up === "PITSTOP" || up === "TELEMARKETING") return "PITSTOP";
  return "OUTRO_SETOR";
}

function channelLabelPt(ch: RechamadoChannel): string {
  if (ch === "CHAT") return "Chat";
  if (ch === "ESPECIALISTA") return "Especialista";
  if (ch === "TV_LIVE") return "Telefone ao Vivo";
  if (ch === "OUTRO_SETOR") return "Outros Setores";
  return "PITSTOP";
}

function buildProblemSummary(params: {
  primaryReason: string;
  entriesCount: number;
  channels: RechamadoChannel[];
  latestSolution: string;
  signals: string[];
  openOcsCount: number;
}): string {
  const chLabels = params.channels.map(channelLabelPt).join(" + ");
  const pieces: string[] = [];

  if (params.primaryReason && params.primaryReason !== "Motivo não informado") {
    pieces.push(`Problema principal: ${params.primaryReason}`);
  } else {
    pieces.push(
      `Cliente entrou ${params.entriesCount}x hoje (${chLabels})`
    );
  }

  if (params.channels.length >= 2) {
    pieces.push(`Passou por ${chLabels} (${params.entriesCount}x hoje)`);
  } else {
    pieces.push(`${params.entriesCount} entradas hoje em ${chLabels}`);
  }

  if (params.latestSolution) {
    pieces.push(`Último andamento: ${params.latestSolution}`);
  } else if (params.openOcsCount > 0) {
    pieces.push(`Ainda possui ${params.openOcsCount} ocorrência(s) em aberto`);
  }

  if (params.signals.includes("Falta de contato")) {
    pieces.push("Alerta: houve tentativa sem contato");
  }

  return `${pieces.join(". ")}.`;
}

const REPORT_CACHE_TTL_MS = 15_000;
const REPORT_STALE_TTL_MS = 15 * 60_000;
const CROSS_CACHE_TTL_MS = 60_000;

const reportCache = new Map<
  string,
  { fetchedAt: number; data: RechamadosMonitorResponse }
>();

const inFlightReports = new Map<string, Promise<RechamadosMonitorResponse>>();

const crossCache = new Map<
  string,
  { fetchedAt: number; rows: RawOcRow[] }
>();

export async function buildSameDayRechamadosReport(
  supabase: SupabaseClient,
  options: {
    dateIso?: string;
    scope?: RechamadoScope;
    forceRefresh?: boolean;
    fastOnly?: boolean;
  } = {}
): Promise<RechamadosMonitorResponse> {
  const todayIso = getSaoPauloTodayIso();
  const dateIso =
    options.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.dateIso)
      ? options.dateIso
      : todayIso;
  const scope: RechamadoScope =
    options.scope === "all" ? "all" : "pitstop_involved";
  const fastOnly = Boolean(options.fastOnly) && dateIso === todayIso;
  const cacheKey = `${dateIso}:${scope}`;
  const cached = reportCache.get(cacheKey);
  const nowMs = Date.now();

  if (!options.forceRefresh && cached) {
    const age = nowMs - cached.fetchedAt;
    if (age < REPORT_CACHE_TTL_MS) {
      return cached.data;
    }
    // No modo rápido, devolve o cache para pintura imediata MAS marca enriched: false
    // para que o front-end sempre busque os dados ao vivo em background logo em seguida.
    if (fastOnly && age < REPORT_STALE_TTL_MS && cached.data.enriched !== false) {
      return {
        ...cached.data,
        enriched: false,
      };
    }
  }

  if (fastOnly) {
    return computeSameDayRechamadosReport(supabase, {
      dateIso,
      todayIso,
      scope,
      fastOnly: true,
      cacheKey,
      cached,
    });
  }

  if (!options.forceRefresh) {
    const existing = inFlightReports.get(cacheKey);
    if (existing) {
      return existing;
    }
  }

  const promise = computeSameDayRechamadosReport(supabase, {
    dateIso,
    todayIso,
    scope,
    fastOnly: false,
    cacheKey,
    cached,
  }).finally(() => {
    if (inFlightReports.get(cacheKey) === promise) {
      inFlightReports.delete(cacheKey);
    }
  });

  inFlightReports.set(cacheKey, promise);
  return promise;
}

async function computeSameDayRechamadosReport(
  supabase: SupabaseClient,
  params: {
    dateIso: string;
    todayIso: string;
    scope: RechamadoScope;
    fastOnly: boolean;
    cacheKey: string;
    cached: { fetchedAt: number; data: RechamadosMonitorResponse } | undefined;
  }
): Promise<RechamadosMonitorResponse> {
  const { dateIso, todayIso, scope, fastOnly, cacheKey, cached } = params;
  const nextIso = shiftIsoDate(dateIso, 1);

  let warning: string | null = null;
  let useStaleFallback = false;
  let rawOcs: RawOcRow[] = [];
  let liveVoiceRequesters: WorkdeskRequester[] = [];
  let liveChatRequesters: WorkdeskRequester[] = [];
  const enriched = !fastOnly;

  const softhubsPromise = (async () => {
    if (fastOnly) {
      return;
    }
    const cfg = await loadSofthubsConfig(supabase);
    if (!cfg.enabled || !cfg.username || !cfg.password) {
      warning = "Integração Softhubs desativada — exibindo apenas dados das TVs ao vivo.";
      return;
    }
    try {
      const dateRange = `abertura_data >= '${dateIso}T00:00:00' AND abertura_data < '${nextIso}T00:00:00'`;
      if (scope === "pitstop_involved") {
        // Passo 1 rápido: busca PITSTOP (Telefone) E CHAT (Suporte) do dia em paralelo
        const [pitstopRes, chatRes] = await Promise.allSettled([
          querySofthubs<RawOcRow>(cfg, {
            entity: "vw_innovation_incidentes_2",
            where: `${dateRange} AND fechou_setor = 'PITSTOP'`,
            perPage: 500,
            maxPages: 2,
            timeoutMs: 22000,
            maxRetries: 3,
          }),
          querySofthubs<RawOcRow>(cfg, {
            entity: "vw_innovation_incidentes_2",
            where: `${dateRange} AND fechou_setor = 'CHAT'`,
            perPage: 500,
            maxPages: 2,
            timeoutMs: 22000,
            maxRetries: 3,
          }),
        ]);

        if (pitstopRes.status === "rejected" && chatRes.status === "rejected") {
          throw pitstopRes.reason;
        }
        const primaryRows: RawOcRow[] = [];
        const failedPrimary: string[] = [];
        if (pitstopRes.status === "fulfilled") {
          primaryRows.push(...pitstopRes.value);
        } else {
          failedPrimary.push("PITSTOP");
        }
        if (chatRes.status === "fulfilled") {
          primaryRows.push(...chatRes.value);
        } else {
          failedPrimary.push("CHAT");
        }
        rawOcs.push(...primaryRows);
        if (failedPrimary.length > 0) {
          warning = `Setor(es) lentos no Softhubs neste momento: ${failedPrimary.join(", ")}. Os demais setores foram carregados normalmente.`;
        }

        // Passo 2 ultrarrápido (~0,7s): cruza setores técnicos (exclui Financeiro, Comercial, Cobrança, Upgrade, Desativado, etc.)
        const uniqueClientIds = Array.from(
          new Set(
            primaryRows
              .map((r) => String(r.id ?? "").trim())
              .filter((id) => /^\d+$/.test(id))
          )
        );
        if (uniqueClientIds.length > 0) {
          const chunks: string[][] = [];
          for (let i = 0; i < uniqueClientIds.length; i += 100) {
            chunks.push(uniqueClientIds.slice(i, i + 100));
          }

          const fetchCrossChunk = (chunk: string[]) => {
            const inList = chunk.join(",");
            return querySofthubs<RawOcRow>(cfg, {
              entity: "vw_innovation_incidentes_2",
              where: `id IN (${inList}) AND ${dateRange} AND fechou_setor NOT IN (${EXCLUDED_SOFTHUBS_SECTORS_SQL})`,
              perPage: 500,
              maxPages: 2,
              timeoutMs: 16000,
              maxRetries: 3,
            });
          };

          const crossResults = await Promise.allSettled(
            chunks.map((chunk) => fetchCrossChunk(chunk))
          );

          const collectedCross: RawOcRow[] = [];
          const failedChunks: string[][] = [];
          crossResults.forEach((cr, idx) => {
            if (cr.status === "fulfilled") {
              collectedCross.push(...cr.value);
            } else {
              failedChunks.push(chunks[idx]);
            }
          });

          // Retry pontual apenas nos chunks que falharam (sem derrubar o resto)
          let unresolvedFailures = 0;
          if (failedChunks.length > 0) {
            const retryRes = await Promise.allSettled(
              failedChunks.map((chunk) => fetchCrossChunk(chunk))
            );
            for (const rr of retryRes) {
              if (rr.status === "fulfilled") {
                collectedCross.push(...rr.value);
              } else {
                unresolvedFailures += 1;
              }
            }
          }

          if (unresolvedFailures === 0) {
            rawOcs.push(...collectedCross);
            crossCache.set(dateIso, {
              fetchedAt: Date.now(),
              rows: collectedCross,
            });
          } else {
            const cachedCross = crossCache.get(dateIso);
            if (
              cachedCross &&
              Date.now() - cachedCross.fetchedAt < CROSS_CACHE_TTL_MS
            ) {
              rawOcs.push(...collectedCross, ...cachedCross.rows);
            } else {
              rawOcs.push(...collectedCross);
              warning =
                "Cruzamento com Chat/Especialista oscilou neste instante. Tente atualizar em alguns segundos.";
            }
          }
        }
      } else {
        // Escopo "all": consulta os 3 setores em paralelo
        const sectors: Array<"PITSTOP" | "ESPECIALISTA" | "CHAT"> = [
          "PITSTOP",
          "ESPECIALISTA",
          "CHAT",
        ];
        const settled = await Promise.allSettled(
          sectors.map((sec) =>
            querySofthubs<RawOcRow>(cfg, {
              entity: "vw_innovation_incidentes_2",
              where: `${dateRange} AND fechou_setor = '${sec}'`,
              perPage: 500,
              maxPages: 1,
              timeoutMs: 26000,
              maxRetries: 2,
            })
          )
        );
        const failedSectors: string[] = [];
        settled.forEach((res, idx) => {
          if (res.status === "fulfilled") {
            rawOcs.push(...res.value);
          } else {
            failedSectors.push(sectors[idx]);
          }
        });
        if (failedSectors.length > 0) {
          warning = `Setor(es) lentos no Softhubs neste momento: ${failedSectors.join(", ")}. Os demais setores foram carregados normalmente.`;
        }
      }
    } catch (err) {
      if (
        cached &&
        cached.data.enriched !== false &&
        Date.now() - cached.fetchedAt < REPORT_STALE_TTL_MS
      ) {
        useStaleFallback = true;
        return;
      }
      warning =
        err instanceof Error
          ? `Softhubs: ${err.message}`
          : "Erro ao consultar ocorrências no Softhubs.";
    }
  })();

  const tvPromise = (async () => {
    if (dateIso !== todayIso) return;
    const [voiceRes, chatRes] = await Promise.allSettled([
      fetchWorkdeskLiveSnapshot(),
      fetchWorkdeskChatRequesters(),
    ]);
    if (voiceRes.status === "fulfilled") {
      liveVoiceRequesters = Array.isArray(voiceRes.value.requestersList)
        ? voiceRes.value.requestersList
        : [];
    }
    if (chatRes.status === "fulfilled") {
      liveChatRequesters = Array.isArray(chatRes.value) ? chatRes.value : [];
    }
  })();

  await Promise.all([softhubsPromise, tvPromise]);

  if (useStaleFallback && cached) {
    return {
      ...cached.data,
      warning: "Softhubs oscilou momentaneamente — exibindo os últimos dados completos carregados.",
    };
  }

  // Agrupamento principal por clientId (ou nome normalizado se faltar id)
  interface ClientBucket {
    clientKey: string;
    clientId: string | null;
    clientName: string;
    nameKey: string;
    cityUf: string;
    entries: RechamadoEntryItem[];
    tvCallsToday: number;
    tvTicketsToday: number;
    chatTvCount: number;
    liveOperators: RechamadoLiveOperator[];
  }

  const mergeLiveOperator = (
    bucket: ClientBucket,
    op: RechamadoLiveOperator
  ) => {
    if (isAiAgentOwner(op.name)) return;
    const opKey = normalizeClientNameKey(op.name);
    const prev = bucket.liveOperators.find(
      (x) => normalizeClientNameKey(x.name) === opKey
    );
    if (prev) {
      prev.inCall = prev.inCall || op.inCall;
      prev.inChat = prev.inChat || op.inChat;
      if (op.liveTalkSeconds !== null && op.liveTalkSeconds !== undefined) {
        prev.liveTalkSeconds = op.liveTalkSeconds;
      }
      return;
    }
    bucket.liveOperators.push({ ...op });
  };

  const buckets = new Map<string, ClientBucket>();
  const keyByNameKey = new Map<string, string>();
  const seenOcIds = new Set<number>();
  const excludedFinComCountByName = new Map<string, number>();

  const getExcludedFinComCount = (nameKey: string): number => {
    if (!nameKey) return 0;
    const exact = excludedFinComCountByName.get(nameKey);
    if (exact !== undefined) return exact;
    if (nameKey.length >= 6) {
      for (const [nk, cnt] of Array.from(excludedFinComCountByName.entries())) {
        if (nk.length >= 6 && (nk.includes(nameKey) || nameKey.includes(nk))) {
          return cnt;
        }
      }
    }
    return 0;
  };

  for (const raw of rawOcs) {
    const ocId = Number(raw.oc_id ?? 0);
    if (ocId && seenOcIds.has(ocId)) continue;
    if (ocId) seenOcIds.add(ocId);

    if (isFinancialOrCommercialOc(raw)) {
      const exKey = normalizeClientNameKey(String(raw.cliente || ""));
      if (exKey) {
        excludedFinComCountByName.set(
          exKey,
          (excludedFinComCountByName.get(exKey) || 0) + 1
        );
      }
      continue;
    }
    if (isExcludedTechnicalRechamadoOc(raw)) continue;

    const cid = String(raw.id ?? "").trim();
    const cname = String(raw.cliente || "Cliente não informado").trim();
    const nKey = normalizeClientNameKey(cname);
    const cKey = cid ? `id:${cid}` : nKey ? `nm:${nKey}` : `oc:${ocId}`;

    let bucket = buckets.get(cKey);
    if (!bucket) {
      const cityUf = [String(raw.cidade || "").trim(), String(raw.uf || "").trim()]
        .filter(Boolean)
        .join("/");
      bucket = {
        clientKey: cKey,
        clientId: cid || null,
        clientName: cname,
        nameKey: nKey,
        cityUf,
        entries: [],
        tvCallsToday: 0,
        tvTicketsToday: 0,
        chatTvCount: 0,
        liveOperators: [],
      };
      buckets.set(cKey, bucket);
      if (nKey) keyByNameKey.set(nKey, cKey);
    }

    const owner = String(raw.fechou || "Sem responsável").trim();
    const motivoFull = String(raw.motivo || "").trim();
    const solucaoFull = String(raw.solucao || "").trim();
    const termino = String(raw.termino || "").trim();
    const isUrgent =
      String(raw.comoUrgente || "").trim().toUpperCase() === "SIM";
    const timeRaw = String(raw.abertura_hora || "").trim();
    const timeHHMM = /^\d{2}:\d{2}/.test(timeRaw) ? timeRaw.slice(0, 5) : "--:--";

    const rawSector = String(raw.fechou_setor || "PITSTOP").trim().toUpperCase();
    bucket.entries.push({
      ocId: ocId || null,
      channel: toChannel(rawSector),
      sectorName: rawSector,
      timeHHMM,
      isOpen: !termino,
      owner,
      openedBy: String(raw.abriu || "").trim(),
      reasonTitle: extractCleanReason(motivoFull),
      reasonFull: motivoFull,
      solutionSummary: extractSolutionSnippet(solucaoFull),
      solutionFull: solucaoFull,
      isUrgent,
      signals: detectSignals(owner, motivoFull, solucaoFull, isUrgent),
    });
  }

  // Cruza com solicitantes ao vivo / reincidentes da TV Voz (Workdesk)
  for (const req of liveVoiceRequesters) {
    const reqName = String(req.name || "").trim();
    if (isInternalSoftcomClient(reqName)) continue;
    const reqNorm = normalizeClientNameKey(reqName);
    if (!reqNorm) continue;

    let targetKey = keyByNameKey.get(reqNorm) || null;
    if (!targetKey && reqNorm.length >= 6) {
      for (const [nk, ck] of Array.from(keyByNameKey.entries())) {
        if (nk.length >= 6 && (nk.includes(reqNorm) || reqNorm.includes(nk))) {
          targetKey = ck;
          break;
        }
      }
    }

    let bucket = targetKey ? buckets.get(targetKey) : undefined;
    const tvPhoneCalls = Math.max(0, Number(req.callsToday ?? 0));
    const tvTotalCount = Math.max(0, Number(req.count ?? 0));
    const activeTicketCount = Math.max(0, Number(req.activeTicketCount ?? 0));
    const tvTickets =
      tvTotalCount > tvPhoneCalls
        ? tvTotalCount - tvPhoneCalls
        : activeTicketCount;
    const tvCalls = Math.max(tvPhoneCalls, tvTotalCount);
    const humanOps = Array.isArray(req.activeOperators)
      ? req.activeOperators.filter((op) => !isAiAgentOwner(op.name))
      : [];
    const hasLiveOps = humanOps.length > 0;
    const excludedCount = getExcludedFinComCount(reqNorm);
    const adjustedTvTotal = Math.max(
      0,
      Math.max(tvTotalCount, tvPhoneCalls + tvTickets) - excludedCount
    );
    const qualifiesTvRepeat =
      adjustedTvTotal >= 2 &&
      (tvCalls >= 2 || (tvPhoneCalls >= 1 && tvTotalCount >= 1 && tvPhoneCalls + tvTickets >= 2));

    if (!bucket && (qualifiesTvRepeat || (hasLiveOps && adjustedTvTotal >= 2))) {
      const ck = `tv:${reqNorm}`;
      bucket = {
        clientKey: ck,
        clientId: null,
        clientName: reqName,
        nameKey: reqNorm,
        cityUf: "",
        entries: [],
        tvCallsToday: tvPhoneCalls,
        tvTicketsToday: tvTickets,
        chatTvCount: 0,
        liveOperators: [],
      };
      buckets.set(ck, bucket);
      keyByNameKey.set(reqNorm, ck);
    }

    if (bucket) {
      bucket.tvCallsToday = Math.max(bucket.tvCallsToday, tvPhoneCalls);
      bucket.tvTicketsToday = Math.max(bucket.tvTicketsToday, tvTickets);
      if (hasLiveOps) {
        for (const op of humanOps) {
          mergeLiveOperator(bucket, {
            name: op.name,
            inCall: Boolean(op.inCall),
            inChat: Boolean(op.inChat),
            liveTalkSeconds: op.liveTalkSeconds ?? null,
          });
        }
      }
      if (bucket.entries.length === 0 && qualifiesTvRepeat) {
        const liveHandler = bucket.liveOperators[0]?.name || "Em fila / TV";
        const breakdownText =
          tvPhoneCalls > 0 && tvTickets > 0
            ? `${tvPhoneCalls} ligação(ões) + ${tvTickets} chamado(s)/chat`
            : tvPhoneCalls > 0
              ? `${tvPhoneCalls} ligação(ões) na TV`
              : `${tvCalls} chamado(s)/contatos na TV`;
        bucket.entries.push({
          ocId: null,
          channel: "TV_LIVE",
          timeHHMM: "agora",
          isOpen: true,
          owner: liveHandler,
          openedBy: "Central TV",
          reasonTitle: fastOnly
            ? `${breakdownText} hoje (buscando OCs no Softhubs...)`
            : "Cliente reincidente detectado na TV (sem OC aberta ainda)",
          reasonFull: `A TV Workdesk detectou ${tvCalls} contato(s) deste cliente hoje (${breakdownText}).`,
          solutionSummary: "",
          solutionFull: "",
          isUrgent: bucket.liveOperators.some((o) => o.inCall),
          signals: ["Reincidente na TV"],
        });
      }
    }
  }

  // Cruza com solicitantes ao vivo / reincidentes da TV Chat
  for (const req of liveChatRequesters) {
    const reqName = String(req.name || "").trim();
    if (isInternalSoftcomClient(reqName)) continue;
    const reqNorm = normalizeClientNameKey(reqName);
    if (!reqNorm) continue;

    let targetKey = keyByNameKey.get(reqNorm) || null;
    if (!targetKey && reqNorm.length >= 6) {
      for (const [nk, ck] of Array.from(keyByNameKey.entries())) {
        if (nk.length >= 6 && (nk.includes(reqNorm) || reqNorm.includes(nk))) {
          targetKey = ck;
          break;
        }
      }
    }

    let bucket = targetKey ? buckets.get(targetKey) : undefined;
    const chatCount = Math.max(
      0,
      Number(req.count ?? 0),
      Number(req.activeTicketCount ?? 0)
    );
    const humanChatOps = Array.isArray(req.activeOperators)
      ? req.activeOperators.filter((op) => !isAiAgentOwner(op.name))
      : [];
    const hasLiveOps = humanChatOps.length > 0;
    const adjustedChatCount = Math.max(
      0,
      chatCount - getExcludedFinComCount(reqNorm)
    );

    if (!bucket && adjustedChatCount >= 2) {
      const ck = `tv:${reqNorm}`;
      bucket = {
        clientKey: ck,
        clientId: null,
        clientName: reqName,
        nameKey: reqNorm,
        cityUf: "",
        entries: [],
        tvCallsToday: 0,
        tvTicketsToday: chatCount,
        chatTvCount: chatCount,
        liveOperators: [],
      };
      buckets.set(ck, bucket);
      keyByNameKey.set(reqNorm, ck);
    }

    if (bucket) {
      bucket.chatTvCount = Math.max(bucket.chatTvCount, chatCount);
      bucket.tvTicketsToday = Math.max(bucket.tvTicketsToday, chatCount);
      if (hasLiveOps) {
        for (const op of humanChatOps) {
          mergeLiveOperator(bucket, {
            name: op.name,
            inCall: false,
            inChat: true,
            liveTalkSeconds: null,
          });
        }
      }
      if (bucket.entries.length === 0 && adjustedChatCount >= 2) {
        const liveHandler = bucket.liveOperators[0]?.name || "Em fila / Chat";
        bucket.entries.push({
          ocId: null,
          channel: "CHAT",
          timeHHMM: "agora",
          isOpen: true,
          owner: liveHandler,
          openedBy: "TV Chat",
          reasonTitle: fastOnly
            ? `${chatCount} chat(s) hoje (buscando OCs no Softhubs...)`
            : "Cliente reincidente detectado na TV Chat (sem OC aberta ainda)",
          reasonFull: `A TV Chat detectou ${chatCount} atendimento(s) deste cliente hoje.`,
          solutionSummary: "",
          solutionFull: "",
          isUrgent: false,
          signals: ["Reincidente na TV Chat"],
        });
      }
    }
  }

  const clients: SameDayRechamadoClient[] = [];
  for (const bucket of Array.from(buckets.values())) {
    const excludedCount = getExcludedFinComCount(bucket.nameKey);
    const adjustedTvTotal = Math.max(
      0,
      bucket.tvCallsToday + bucket.tvTicketsToday - excludedCount
    );
    const entriesCount = Math.max(bucket.entries.length, adjustedTvTotal);
    if (entriesCount < 2) continue;

    const channels = Array.from(
      new Set<RechamadoChannel>(bucket.entries.map((e) => e.channel))
    );
    if (
      (bucket.chatTvCount > 0 || bucket.liveOperators.some((o) => o.inChat)) &&
      !channels.includes("CHAT")
    ) {
      channels.push("CHAT");
    }
    if (
      (bucket.tvCallsToday > 0 || bucket.liveOperators.some((o) => o.inCall)) &&
      !channels.includes("TV_LIVE") &&
      !channels.includes("PITSTOP")
    ) {
      channels.push("TV_LIVE");
    }

    const involvesMinhaOperacao =
      channels.includes("PITSTOP") ||
      channels.includes("CHAT") ||
      channels.includes("TV_LIVE") ||
      bucket.liveOperators.length > 0;
    if (scope === "pitstop_involved" && !involvesMinhaOperacao) continue;

    // Ordena cronologicamente
    const sortedEntries = [...bucket.entries].sort((a, b) => {
      if (a.timeHHMM === "agora") return 1;
      if (b.timeHHMM === "agora") return -1;
      return a.timeHHMM.localeCompare(b.timeHHMM);
    });

    const openEntries = sortedEntries.filter((e) => e.isOpen);
    const openOcsCount = openEntries.length;
    const inLiveCallNow = bucket.liveOperators.some((o) => o.inCall);
    const inLiveChatNow = bucket.liveOperators.some((o) => o.inChat);

    const currentHandler =
      bucket.liveOperators[0]?.name ||
      openEntries[openEntries.length - 1]?.owner ||
      sortedEntries[sortedEntries.length - 1]?.owner ||
      "—";

    const allHandlers = Array.from(
      new Set(
        [
          ...bucket.liveOperators.map((o) => o.name),
          ...sortedEntries.map((e) => e.owner),
        ].filter(Boolean)
      )
    );

    const hasPhoneSide =
      channels.includes("PITSTOP") ||
      channels.includes("TV_LIVE") ||
      bucket.tvCallsToday > 0;
    const hasChatSide = channels.includes("CHAT") || bucket.chatTvCount > 0;
    const crossedChatAndPhone = hasPhoneSide && hasChatSide;
    const hasUrgent = sortedEntries.some((e) => e.isUrgent);

    const primaryReasonEntry =
      [...sortedEntries]
        .reverse()
        .find(
          (e) =>
            e.ocId !== null &&
            e.reasonTitle &&
            e.reasonTitle !== "Motivo não informado"
        ) ||
      [...sortedEntries]
        .reverse()
        .find(
          (e) =>
            e.reasonTitle &&
            e.reasonTitle !== "Motivo não informado" &&
            e.channel !== "TV_LIVE"
        ) ||
      sortedEntries[sortedEntries.length - 1];
    const primaryReason = primaryReasonEntry?.reasonTitle || "Motivo não informado";

    const latestSolutionEntry = [...sortedEntries]
      .reverse()
      .find((e) => Boolean(e.solutionSummary));
    const signals = Array.from(
      new Set(
        sortedEntries.reduce<string[]>((acc, e) => acc.concat(e.signals), [])
      )
    );

    const severity: SameDayRechamadoClient["severity"] =
      inLiveCallNow || inLiveChatNow
        ? "live_now"
        : entriesCount >= 3 || crossedChatAndPhone || hasUrgent
          ? "critical"
          : "warning";

    const problemSummary = buildProblemSummary({
      primaryReason,
      entriesCount,
      channels,
      latestSolution: latestSolutionEntry?.solutionSummary || "",
      signals,
      openOcsCount,
    });

    const firstTime = sortedEntries[0]?.timeHHMM || "--:--";
    const lastTime = sortedEntries[sortedEntries.length - 1]?.timeHHMM || "--:--";

    clients.push({
      clientKey: bucket.clientKey,
      clientId: bucket.clientId,
      clientName: bucket.clientName,
      cityUf: bucket.cityUf,
      entriesCount,
      tvCallsToday: bucket.tvCallsToday,
      tvTicketsToday: bucket.tvTicketsToday,
      openOcsCount,
      inLiveCallNow,
      inLiveChatNow,
      liveOperators: bucket.liveOperators,
      currentHandler,
      allHandlers,
      channels,
      crossedChatAndPhone,
      hasUrgent,
      severity,
      primaryReason,
      problemSummary,
      signals,
      firstTime,
      lastTime,
      entries: sortedEntries,
    });
  }

  // Priorização: ao vivo agora > cruzou chat+tel / 3+ vezes > mais recente
  clients.sort((a, b) => {
    const aLive = a.inLiveCallNow || a.inLiveChatNow ? 1 : 0;
    const bLive = b.inLiveCallNow || b.inLiveChatNow ? 1 : 0;
    if (aLive !== bLive) return bLive - aLive;

    const aOpen = a.openOcsCount > 0 ? 1 : 0;
    const bOpen = b.openOcsCount > 0 ? 1 : 0;
    if (aOpen !== bOpen) return bOpen - aOpen;

    if (a.crossedChatAndPhone !== b.crossedChatAndPhone) {
      return a.crossedChatAndPhone ? -1 : 1;
    }
    if (b.entriesCount !== a.entriesCount) {
      return b.entriesCount - a.entriesCount;
    }
    return b.lastTime.localeCompare(a.lastTime);
  });

  const kpis = {
    totalRepeatClients: clients.length,
    liveNowCount: clients.filter(
      (c) => c.inLiveCallNow || c.inLiveChatNow
    ).length,
    crossedChatPhoneCount: clients.filter((c) => c.crossedChatAndPhone).length,
    critical3PlusCount: clients.filter((c) => c.entriesCount >= 3).length,
    openOcsTotal: clients.reduce((acc, c) => acc + c.openOcsCount, 0),
    totalRepeatEntries: clients.reduce((acc, c) => acc + c.entriesCount, 0),
  };

  const response: RechamadosMonitorResponse = {
    dateIso,
    todayIso,
    scope,
    syncedAt: new Date().toISOString(),
    kpis,
    clients,
    enriched,
    warning,
  };

  if (enriched && dateIso === todayIso && clients.length > 0) {
    void checkSameDayReturnsFromReport(supabase, dateIso, clients).catch(
      () => {}
    );
  }

  if (enriched && !warning) {
    reportCache.set(cacheKey, {
      fetchedAt: Date.now(),
      data: response,
    });
  }

  return response;
}
