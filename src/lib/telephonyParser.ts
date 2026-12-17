import zlib from "zlib";
import ExcelJS from "exceljs";
import type {
  TelephonyAgentCategory,
  TelephonyCallRow,
  TelephonyCallType,
  TelephonyFileType,
} from "@/types/telephony";

const CC_AGENT_MAP: Array<[string, string]> = [
  ["MARIA FERNANDA", "Maria Fernanda"],
  ["MARIA F", "Maria Fernanda"],
  ["MAICON", "Maicon Felipe"],
  ["TONY", "Tony"],
  ["FABRICIA", "Fabricia"],
  ["EMANUEL", "Emanuel"],
  ["HENRIQUE", "Henrique"],
  ["GUILHERME", "Guilherme"],
  ["LEO", "Leo"],
  ["NANDA", "Nanda"],
  ["CAVALCANTE", "Cavalcante"],
  ["SANTOS", "Santos"],
  ["FABIO", "Fabio"],
  ["JONAS", "Jonas"],
  ["MARLISSON", "Marlisson"],
  ["DINIZ", "Diniz"],
];

export function normalizeTelephonyAgent(raw: string): {
  agentName: string;
  agentCategory: TelephonyAgentCategory;
} {
  const cleaned = (raw || "").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned === "*") {
    return { agentName: "*", agentCategory: "queue" };
  }
  const upper = cleaned.toUpperCase();
  if (upper.includes(" PL") || upper.endsWith("PL") || upper.includes("FRANCISCO/OSIEL")) {
    return { agentName: cleaned, agentCategory: "plantao" };
  }
  for (const [key, canonical] of CC_AGENT_MAP) {
    if (upper.includes(key)) {
      return { agentName: canonical, agentCategory: "cc_team" };
    }
  }
  return { agentName: cleaned, agentCategory: "other" };
}

function parseDurationToSec(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) {
    // Excel time fraction (0..1) -> seconds in a day
    if (val >= 0 && val < 1) {
      return Math.round(val * 86400);
    }
    return Math.max(0, Math.round(val));
  }
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.getUTCHours() * 3600 + val.getUTCMinutes() * 60 + val.getUTCSeconds();
  }
  const s = String(val ?? "").trim();
  const match = s.match(/^(\d+):(\d{1,2}):(\d{1,2})$/);
  if (match) {
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }
  const mmss = s.match(/^(\d{1,2}):(\d{2})$/);
  if (mmss) {
    return Number(mmss[1]) * 60 + Number(mmss[2]);
  }
  const num = Number(s);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
}

function parseBrDateTime(
  val: unknown
): {
  callAt: string;
  callDate: string;
  callHour: number;
  weekday: number;
} | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = val.getMonth() + 1;
    const d = val.getDate();
    const h = val.getHours();
    const min = val.getMinutes();
    const sec = val.getSeconds();
    const callDate = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const callAt = `${callDate}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}-03:00`;
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return { callAt, callDate, callHour: h, weekday };
  }

  const s = String(val ?? "").trim();
  // DD/MM/YYYY HH:MM:SS
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (br) {
    const d = Number(br[1]);
    const m = Number(br[2]);
    const y = Number(br[3]);
    const h = Number(br[4]);
    const min = Number(br[5]);
    const sec = Number(br[6]);
    const callDate = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const callAt = `${callDate}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}-03:00`;
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return { callAt, callDate, callHour: h, weekday };
  }

  // YYYY-MM-DD HH:MM:SS or ISO
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2}):(\d{2})/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    const h = Number(iso[4]);
    const min = Number(iso[5]);
    const sec = Number(iso[6]);
    const callDate = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const callAt = `${callDate}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}-03:00`;
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return { callAt, callDate, callHour: h, weekday };
  }
  return null;
}

// ============================================================================
// Parser PDF nativo (JasperReports / Sistema Call Center — sem dependências extras)
// ============================================================================

function unescapePdfString(raw: Buffer): Buffer {
  const out: number[] = [];
  let i = 0;
  const n = raw.length;
  while (i < n) {
    const b = raw[i];
    if (b === 92) {
      i++;
      if (i >= n) break;
      const nb = raw[i];
      if (nb === 110) out.push(10); // \n
      else if (nb === 114) out.push(13); // \r
      else if (nb === 116) out.push(9); // \t
      else if (nb === 98) out.push(8); // \b
      else if (nb === 102) out.push(12); // \f
      else if (nb === 40 || nb === 41 || nb === 92) out.push(nb);
      else if (nb >= 48 && nb <= 55) {
        let oct = String.fromCharCode(nb);
        for (let k = 0; k < 2; k++) {
          if (i + 1 < n && raw[i + 1] >= 48 && raw[i + 1] <= 55) {
            i++;
            oct += String.fromCharCode(raw[i]);
          } else {
            break;
          }
        }
        out.push(parseInt(oct, 8) & 0xff);
      } else {
        out.push(nb);
      }
    } else {
      out.push(b);
    }
    i++;
  }
  return Buffer.from(out);
}

function extractStreamsFromPdf(pdfBuf: Buffer): Buffer[] {
  const streams: Buffer[] = [];
  const startMarker = Buffer.from("stream");
  const endMarker = Buffer.from("endstream");
  let pos = 0;

  while (pos < pdfBuf.length) {
    const sIdx = pdfBuf.indexOf(startMarker, pos);
    if (sIdx === -1) break;
    // Skip "stream\r\n" or "stream\n"
    let dataStart = sIdx + startMarker.length;
    if (pdfBuf[dataStart] === 13 && pdfBuf[dataStart + 1] === 10) {
      dataStart += 2;
    } else if (pdfBuf[dataStart] === 10) {
      dataStart += 1;
    } else {
      pos = dataStart;
      continue;
    }
    const eIdx = pdfBuf.indexOf(endMarker, dataStart);
    if (eIdx === -1) break;
    let dataEnd = eIdx;
    if (dataEnd > dataStart && pdfBuf[dataEnd - 1] === 10) dataEnd--;
    if (dataEnd > dataStart && pdfBuf[dataEnd - 1] === 13) dataEnd--;
    streams.push(Buffer.from(pdfBuf.subarray(dataStart, dataEnd)));
    pos = eIdx + endMarker.length;
  }
  return streams;
}

function decodeCMapToken(raw: Buffer, cmap: Map<number, string>): string {
  const b = unescapePdfString(raw);
  let res = "";
  for (let i = 0; i + 1 < b.length; i += 2) {
    const cid = (b[i] << 8) | b[i + 1];
    res += cmap.get(cid) ?? "";
  }
  return res;
}

export interface ParsedTelephonyFileResult {
  fileType: TelephonyFileType;
  detectedCallType: "answered" | "abandoned" | "mixed";
  rows: TelephonyCallRow[];
}

export function parseJasperCallCenterPdf(
  pdfBuf: Buffer,
  overrideCallType?: TelephonyCallType | "auto"
): ParsedTelephonyFileResult {
  const rawStreams = extractStreamsFromPdf(pdfBuf);
  const contentStreams: Buffer[] = [];
  const cmap = new Map<number, string>();

  for (const st of rawStreams) {
    let dec: Buffer;
    try {
      dec = zlib.inflateSync(st);
    } catch {
      continue;
    }
    if (dec.includes("begincmap")) {
      const text = dec.toString("latin1");
      const re = /<([0-9a-fA-F]+)><([0-9a-fA-F]+)><([0-9a-fA-F]+)>/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const c1 = parseInt(m[1], 16);
        const c2 = parseInt(m[2], 16);
        const u = parseInt(m[3], 16);
        for (let k = c1; k <= c2; k++) {
          cmap.set(k, String.fromCharCode(u + (k - c1)));
        }
      }
    } else if (dec.includes("BT") && dec.includes("Tj")) {
      contentStreams.push(dec);
    }
  }

  if (contentStreams.length === 0) {
    throw new Error(
      "Não foi possível encontrar texto de relatório neste PDF. Envie o PDF gerado diretamente pelo Sistema Call Center ou uma planilha Excel (.xlsx) / CSV."
    );
  }

  // Parse all pages/content streams
  const rowsByPageY: Array<Map<number, Array<{ x: number; text: string }>>> = [];

  for (const streamBuf of contentStreams) {
    const str = streamBuf.toString("latin1");
    const rowsMap = new Map<number, Array<{ x: number; text: string }>>();
    const tokenRe = /1 0 0 1 ([0-9.\-]+) ([0-9.\-]+) Tm|\(((?:\\.|[^\\)])*)\)Tj/g;
    let cx = 0;
    let cy = 0;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(str)) !== null) {
      if (m[1] !== undefined) {
        cx = parseFloat(m[1]);
        cy = parseFloat(m[2]);
      } else if (m[3]) {
        const rawTok = Buffer.from(m[3], "latin1");
        const decoded = (
          cmap.size > 0 ? decodeCMapToken(rawTok, cmap) : unescapePdfString(rawTok).toString("latin1")
        ).trim();
        if (decoded) {
          const yKey = Math.round(cy);
          const list = rowsMap.get(yKey);
          if (list) list.push({ x: cx, text: decoded });
          else rowsMap.set(yKey, [{ x: cx, text: decoded }]);
        }
      }
    }
    rowsByPageY.push(rowsMap);
  }

  // Detect call type from PDF header
  let detectedType: TelephonyCallType =
    overrideCallType && overrideCallType !== "auto" ? overrideCallType : "answered";

  if (!overrideCallType || overrideCallType === "auto") {
    for (const rowsMap of rowsByPageY) {
      const ys = Array.from(rowsMap.keys()).sort((a, b) => b - a).slice(0, 12);
      for (const y of ys) {
        const line = (rowsMap.get(y) || []).map((i) => i.text).join(" ").toLowerCase();
        if (line.includes("desistente") || line.includes("abandonad") || line.includes("t. de espera")) {
          detectedType = "abandoned";
          break;
        }
        if (line.includes("atendida")) {
          detectedType = "answered";
          break;
        }
      }
    }
  }

  const parsedRows: TelephonyCallRow[] = [];
  const seen = new Set<string>();
  let currentAgent = "*";

  for (const rowsMap of rowsByPageY) {
    const sortedYs = Array.from(rowsMap.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const items = (rowsMap.get(y) || []).sort((a, b) => a.x - b.x);
      if (items.length === 0) continue;
      const first = items[0];
      if (
        first.text === "Sistema Call Center" ||
        first.text === "Atendente" ||
        first.text.startsWith("Chamadas ") ||
        first.text.startsWith("LINHA - FINAL TRANSBORD") ||
        first.text.startsWith("Total") ||
        items.some((it) => it.text.includes("Total de"))
      ) {
        continue;
      }

      // Single token in left column -> Agent group header
      if (items.length === 1 && first.x < 180) {
        currentAgent = first.text;
        continue;
      }

      let agentRaw = currentAgent;
      let queueName = "";
      let dtStr = "";
      let ramal = "";
      let phone = "";
      let durStr = "";
      let protocol = "";
      let disconnectBy = "";

      for (const it of items) {
        const t = it.text;
        if (/^\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2}$/.test(t)) {
          dtStr = t;
        } else if (/^\d{2}:\d{2}:\d{2}$/.test(t)) {
          durStr = t;
        } else if (t === "Tronco" || t === "Ramal") {
          disconnectBy = t;
        } else if (/^202\d{13}$/.test(t)) {
          protocol = t;
        } else if (/^\d{8,13}$/.test(t) && it.x >= 440) {
          phone = t;
        } else if (t === "*" || t === "DESAT" || (/^\d{4}$/.test(t) && it.x >= 380 && it.x <= 470)) {
          ramal = t;
        } else if (it.x < 178) {
          agentRaw = t;
          currentAgent = t;
        } else if (it.x < 316) {
          queueName = queueName ? `${queueName} ${t}` : t;
        } else if (!phone) {
          phone = t;
        }
      }

      if (!dtStr || !durStr) continue;
      const dt = parseBrDateTime(dtStr);
      if (!dt) continue;
      const durationSec = parseDurationToSec(durStr);
      const finalProt = protocol || `${dt.callDate.replace(/-/g, "")}_${dt.callHour}_${phone}_${durationSec}`;
      const dedupKey = `${detectedType}__${finalProt}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const { agentName, agentCategory } = normalizeTelephonyAgent(agentRaw);
      parsedRows.push({
        protocol: finalProt,
        callType: detectedType,
        callAt: dt.callAt,
        callDate: dt.callDate,
        callHour: dt.callHour,
        weekday: dt.weekday,
        queueName: queueName || "SEM FILA",
        agentRaw: agentRaw || "*",
        agentName,
        agentCategory,
        ramal,
        phone,
        durationSec,
        disconnectBy,
      });
    }
  }

  return {
    fileType: "pdf",
    detectedCallType: detectedType,
    rows: parsedRows,
  };
}

// ============================================================================
// Parser Excel (.xlsx) e CSV
// ============================================================================

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function mapSpreadsheetRows(
  headers: string[],
  rawRows: unknown[][],
  fileType: TelephonyFileType,
  overrideCallType?: TelephonyCallType | "auto"
): ParsedTelephonyFileResult {
  const normHeaders = headers.map(normalizeHeader);

  const findCol = (candidates: string[]) =>
    normHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idxAgent = findCol(["atendente", "operador", "agente", "colaborador"]);
  const idxQueue = findCol(["grupo", "fila", "queue", "campanha"]);
  const idxDate = findCol(["hora", "data_hora", "data", "inicio", "call_at"]);
  const idxRamal = findCol(["ramal", "extensao"]);
  const idxPhone = findCol(["identificacao", "telefone", "fone", "numero", "origem", "cliente"]);
  const idxDur = findCol(["duracao", "t_de_espera", "espera", "tempo", "duration"]);
  const idxProt = findCol(["protocolo", "id_chamada", "call_id", "uniqueid"]);
  const idxDisc = findCol(["desligamento", "desligou", "hangup"]);
  const idxType = findCol(["tipo", "status", "situacao", "call_type"]);

  // Auto-detect call type from headers if not specified
  let defaultType: TelephonyCallType =
    overrideCallType && overrideCallType !== "auto" ? overrideCallType : "answered";
  if (!overrideCallType || overrideCallType === "auto") {
    if (normHeaders.some((h) => h.includes("espera") || h.includes("desist") || h.includes("aband"))) {
      defaultType = "abandoned";
    }
  }

  const parsedRows: TelephonyCallRow[] = [];
  const seen = new Set<string>();
  let lastAgent = "*";
  let hasAnswered = false;
  let hasAbandoned = false;

  for (const r of rawRows) {
    if (!r || r.length === 0) continue;
    const rawAgentCell = idxAgent >= 0 ? String(r[idxAgent] ?? "").trim() : "";
    const dtVal = idxDate >= 0 ? r[idxDate] : null;
    const durVal = idxDur >= 0 ? r[idxDur] : null;

    // Support Jasper-exported Excel where agent name sits on a group header row
    if (rawAgentCell && !dtVal && !durVal) {
      lastAgent = rawAgentCell;
      continue;
    }

    const dt = parseBrDateTime(dtVal);
    if (!dt) continue;

    let callType: TelephonyCallType = defaultType;
    if (idxType >= 0 && (!overrideCallType || overrideCallType === "auto")) {
      const tVal = normalizeHeader(String(r[idxType] ?? ""));
      if (tVal.includes("desist") || tVal.includes("aband") || tVal.includes("perdid")) {
        callType = "abandoned";
      } else if (tVal.includes("atend") || tVal.includes("answer")) {
        callType = "answered";
      }
    }

    const durationSec = parseDurationToSec(durVal);
    const agentRaw = rawAgentCell || lastAgent || "*";
    const queueName = idxQueue >= 0 ? String(r[idxQueue] ?? "").trim() || "SEM FILA" : "SEM FILA";
    const ramal = idxRamal >= 0 ? String(r[idxRamal] ?? "").trim() : "";
    const phone = idxPhone >= 0 ? String(r[idxPhone] ?? "").replace(/\D/g, "") : "";
    const protRaw = idxProt >= 0 ? String(r[idxProt] ?? "").trim() : "";
    const disconnectBy = idxDisc >= 0 ? String(r[idxDisc] ?? "").trim() : "";

    const finalProt = protRaw || `${dt.callDate.replace(/-/g, "")}_${dt.callHour}_${phone}_${durationSec}`;
    const dedupKey = `${callType}__${finalProt}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    if (callType === "answered") hasAnswered = true;
    else hasAbandoned = true;

    const { agentName, agentCategory } = normalizeTelephonyAgent(agentRaw);
    parsedRows.push({
      protocol: finalProt,
      callType,
      callAt: dt.callAt,
      callDate: dt.callDate,
      callHour: dt.callHour,
      weekday: dt.weekday,
      queueName,
      agentRaw,
      agentName,
      agentCategory,
      ramal,
      phone,
      durationSec,
      disconnectBy,
    });
  }

  return {
    fileType,
    detectedCallType: hasAnswered && hasAbandoned ? "mixed" : hasAbandoned ? "abandoned" : "answered",
    rows: parsedRows,
  };
}

export async function parseExcelTelephony(
  buf: Buffer,
  overrideCallType?: TelephonyCallType | "auto"
): Promise<ParsedTelephonyFileResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const ws = wb.worksheets[0];
  if (!ws) {
    throw new Error("A planilha Excel está vazia.");
  }

  let headerRowIdx = -1;
  let headers: string[] = [];

  ws.eachRow((row, rowNumber) => {
    if (headerRowIdx !== -1) return;
    const rawVals = Array.isArray(row.values) ? row.values.slice(1) : [];
    const vals = rawVals.map((v) => String(v ?? "").trim());
    const joined = normalizeHeader(vals.join(" "));
    if (
      (joined.includes("hora") || joined.includes("data")) &&
      (joined.includes("duracao") || joined.includes("espera") || joined.includes("protocolo") || joined.includes("grupo"))
    ) {
      headerRowIdx = rowNumber;
      headers = vals;
    }
  });

  if (headerRowIdx === -1) {
    throw new Error(
      "Não encontrei o cabeçalho padrão na planilha (colunas como Atendente, Grupo, Hora, Duração/T. de espera, Protocolo)."
    );
  }

  const rawRows: unknown[][] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRowIdx) return;
    const rawVals = Array.isArray(row.values) ? row.values.slice(1) : [];
    const vals = rawVals.map((cell) => {
      if (cell && typeof cell === "object" && "result" in (cell as Record<string, unknown>)) {
        return (cell as { result: unknown }).result;
      }
      if (cell && typeof cell === "object" && "text" in (cell as Record<string, unknown>)) {
        return (cell as { text: unknown }).text;
      }
      return cell;
    });
    rawRows.push(vals);
  });

  return mapSpreadsheetRows(headers, rawRows, "xlsx", overrideCallType);
}

export function parseCsvTelephony(
  buf: Buffer,
  overrideCallType?: TelephonyCallType | "auto"
): ParsedTelephonyFileResult {
  const text = buf.toString("utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error("Arquivo CSV vazio ou sem registros.");
  }

  // Detect delimiter (; or ,)
  const sampleLine = lines.find((l) => l.includes(";") || l.includes(",")) || lines[0];
  const sep = (sampleLine.match(/;/g)?.length ?? 0) >= (sampleLine.match(/,/g)?.length ?? 0) ? ";" : ",";

  const splitLine = (line: string) =>
    line
      .split(sep)
      .map((cell) => cell.trim().replace(/^"|"$/g, ""));

  let headerIdx = 0;
  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const norm = normalizeHeader(lines[i]);
    if (norm.includes("hora") || norm.includes("protocolo") || norm.includes("atendente")) {
      headerIdx = i;
      break;
    }
  }

  const headers = splitLine(lines[headerIdx]);
  const rawRows = lines.slice(headerIdx + 1).map(splitLine);
  return mapSpreadsheetRows(headers, rawRows, "csv", overrideCallType);
}

export async function parseTelephonyUpload(
  fileName: string,
  buffer: Buffer,
  overrideCallType?: TelephonyCallType | "auto"
): Promise<ParsedTelephonyFileResult> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) {
    return parseJasperCallCenterPdf(buffer, overrideCallType);
  }
  if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) {
    return parseExcelTelephony(buffer, overrideCallType);
  }
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    return parseCsvTelephony(buffer, overrideCallType);
  }
  throw new Error("Formato não suportado. Envie arquivos .pdf (Sistema Call Center), .xlsx ou .csv.");
}
