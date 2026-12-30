export interface FilterableOcFields {
  abriu?: string | null;
  fechou?: string | null;
  fechou_setor?: string | null;
  fechou_subsetor?: string | null;
  tipo_atendimento?: string | null;
  assunto?: string | null;
  cliente?: string | null;
  data_cadastro?: string | null;
  abertura_data?: string | null;
  motivo?: string | null;
  solucao?: string | null;
}

export const EXCLUDED_SOFTHUBS_SECTORS_SQL =
  "'PITSTOP','TELEMARKETING','DESATIVADO','ADMINISTRATIVO','COMERCIAL','FRANQUIA COMERCIAL','FINANCEIRO','UPGRADE','COBRANCA','COBRANÇA','VENDAS','FATURAMENTO','CONTRATOS','RENOVACAO','RENOVAÇÃO','GENTE CULTURA','PARAMETRIZACAO','PARAMETRIZAÇÃO','Assistentes','ASSISTENTES'";

const EXCLUDED_SECTORS_EXACT = new Set([
  "ADMINISTRATIVO",
  "COMERCIAL",
  "FRANQUIA COMERCIAL",
  "FINANCEIRO",
  "UPGRADE",
  "TELEMARKETING",
  "COBRANCA",
  "VENDAS",
  "FATURAMENTO",
  "CONTRATOS",
  "RENOVACAO",
  "GENTE CULTURA",
  "PARAMETRIZACAO",
]);

const EXCLUDED_SECTOR_SUBSTRINGS = [
  "FINANCEIR",
  "COMERCIAL",
  "COBRANC",
  "FATURAMENT",
  "UPGRADE",
];

const EXCLUDED_SUBSECTOR_SUBSTRINGS = [
  "FINANCEIR",
  "COMERCIAL",
  "COBRANC",
  "VENDAS",
  "FATURAMENT",
  "CONTRAT",
  "RENOVAC",
];

const EXCLUDED_TIPO_EXACT = new Set([
  "ADMINISTRATIVO",
  "COMERCIAL",
  "FINANCEIRO",
  "UPGRADE",
  "TELEMARKETING",
  "COBRANCA",
  "RENOVACAO",
  "VENDAS",
  "FATURAMENTO",
  "PARAMETRIZACAO",
]);

const EXCLUDED_OWNERS_EXACT = new Set([
  "UPGRADE",
  "PARTNER",
  "PARAMETRIZADOR",
  "COMERCIAL",
  "FINANCEIRO",
  "COBRANCA",
  "ADMINISTRATIVO",
]);

const EXCLUDED_ASSUNTOS_EXACT = new Set([
  "CLIENTE NOVO",
  "OPORTUNIDADE",
  "BAIXAR PAGAMENTO",
  "FINANCEIRO",
  "COMERCIAL",
  "COBRANCA",
  "UPGRADE",
  "RENOVACAO",
  "IMPLANTACAO",
]);

const EXCLUDED_MOTIVO_PATTERNS = [
  "atendimento financeiro]",
  "atendimento comercial]",
  "atendimento setor financeiro",
  "atendimento setor comercial",
  "[processo > cliente > atendimento financeiro",
  "[processo > cliente > atendimento comercial",
  "[processo > cliente > cobranca",
  "conforme contrato.",
  "reativou contrato",
  "pagou reativacao",
  "gerar boletos mensal",
  "oportunidade n:",
  "gravar somente a venda",
  "cliente fechou ",
  "cliente fechou o pix meu banco",
  "cliente fechou tef",
  "cliente fechou meu carrinho",
  "cliente fechou //",
  "cliente fechou -",
  "fechou migracao",
  "parametrizar sistema",
  "agendar instalacao",
  "pos instalacao",
  "pos-instalacao",
  "endereco liberado",
  "lancar programadas",
  "conforme descriminado em contato",
  "conforme discriminado em contato",
  "aquisicao bonificada",
  "aquisicao bonficada",
  "baixar pagamento",
  "anexado pagamento realizado",
];

const ONBOARDING_KEYWORDS = [
  "instalacao",
  "parametriz",
  "chave",
  "venda",
  "upgrade",
  "mensal",
  "contrato",
  "bonificad",
  "bonficad",
];

const AI_AGENT_NAMES_EXACT = new Set([
  "claudio",
  "luisa",
  "sheyla patricia",
  "laura beatriz",
  "manuela cristina",
  "cesar augusto",
  "alice vitoria",
  "beto",
  "renata",
  "marcia brandao",
  "heitor",
]);

export function isAiAgentOwner(rawName: string | null | undefined): boolean {
  const cleaned = normText(rawName)
    .replace(/\bsoftcom\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Boolean(cleaned && AI_AGENT_NAMES_EXACT.has(cleaned));
}

export function isInternalSoftcomClient(rawName: string | null | undefined): boolean {
  const n = normText(rawName);
  return n.includes("softcom");
}

const TRANSFER_FIN_COM_REGEX =
  /\b(falar com(?: o)?|transferir para(?: o)?|transferid[oa] para(?: o)?|transferencia para(?: o)?|passar para(?: o)?|encaminhad[oa] para(?: o)?|contato com(?: o)?|setor)\s+(financeiro|comercial|cobranca|faturamento)\b/;

const TECHNICAL_SYSTEM_TERMS = [
  "softshop",
  "softcomshop",
  "pdv",
  "nfce",
  "nfc-e",
  "nfe",
  "nf-e",
  "mdfe",
  "sped",
  "certificado",
  "erro",
  "relatorio",
  "aba financeira",
  "tela financeira",
  "modulo financeiro",
  "instalacao",
  "impressora",
  "backup",
  "anydesk",
  "acesso remoto",
];

function normText(raw: string | null | undefined): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normUpper(raw: string | null | undefined): string {
  return String(raw || "")
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isFinancialOrCommercialOc(raw: FilterableOcFields): boolean {
  const abriu = normText(raw.abriu);
  if (abriu === "parametrizador") {
    return true;
  }

  const fechou = normUpper(raw.fechou);
  if (
    fechou &&
    (EXCLUDED_OWNERS_EXACT.has(fechou) || fechou.includes("PARAMETRIZADOR"))
  ) {
    return true;
  }

  const assunto = normUpper(raw.assunto);
  if (assunto && EXCLUDED_ASSUNTOS_EXACT.has(assunto)) {
    return true;
  }

  const setor = normUpper(raw.fechou_setor);
  if (setor) {
    if (EXCLUDED_SECTORS_EXACT.has(setor)) return true;
    if (EXCLUDED_SECTOR_SUBSTRINGS.some((sub) => setor.includes(sub))) {
      return true;
    }
  }

  const subsetor = normUpper(raw.fechou_subsetor);
  if (
    subsetor &&
    EXCLUDED_SUBSECTOR_SUBSTRINGS.some((sub) => subsetor.includes(sub))
  ) {
    return true;
  }

  const tipo = normUpper(raw.tipo_atendimento);
  if (tipo && EXCLUDED_TIPO_EXACT.has(tipo)) {
    return true;
  }

  const motivoNorm = normText(raw.motivo);
  if (
    motivoNorm &&
    EXCLUDED_MOTIVO_PATTERNS.some((pat) => motivoNorm.includes(pat))
  ) {
    return true;
  }

  // Programadas / onboarding abertos no mesmo dia de cadastro do cliente
  const cadDate = String(raw.data_cadastro || "").slice(0, 10);
  const openDate = String(raw.abertura_data || "").slice(0, 10);
  if (cadDate && openDate && cadDate === openDate) {
    if (
      setor === "EXTERNO" ||
      setor === "PARAMETRIZACAO" ||
      setor === "CLIENTE" ||
      ONBOARDING_KEYWORDS.some((kw) => motivoNorm.includes(kw))
    ) {
      return true;
    }
  }

  const solucaoNorm = normText(raw.solucao);
  const combined = `${motivoNorm} ${solucaoNorm}`.trim();
  if (combined && TRANSFER_FIN_COM_REGEX.test(combined)) {
    const hasTechnicalTerm = TECHNICAL_SYSTEM_TERMS.some((term) =>
      combined.includes(term)
    );
    if (!hasTechnicalTerm) {
      return true;
    }
  }

  return false;
}

export function isExcludedTechnicalRechamadoOc(
  raw: FilterableOcFields
): boolean {
  if (isInternalSoftcomClient(raw.cliente)) return true;

  const abriu = normText(raw.abriu);
  if (abriu === "pollyana") return true;

  const setor = normUpper(raw.fechou_setor);
  if (setor === "DESATIVADO" || setor === "ASSISTENTES") return true;

  if (isAiAgentOwner(raw.fechou)) return true;

  const motivoNorm = normText(raw.motivo);
  if (motivoNorm.includes("sucesso do cliente: realizar pos remota")) {
    return true;
  }

  if (isFinancialOrCommercialOc(raw)) {
    return true;
  }

  return false;
}
