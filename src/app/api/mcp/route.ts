import { NextRequest, NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";
import { createNoStoreSupabaseClient } from "@/lib/supabase";
import {
  MUSE_ENDPOINT_URL,
  MUSE_TOOLS,
  executeMuseTool,
  recordMuseUsage,
  verifyMuseApiKey,
} from "@/lib/museMcpServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const preferredRegion = "gru1";
export const maxDuration = 30;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, X-API-Key, Mcp-Session-Id",
  "Cache-Control": "no-store",
};

function extractApiKey(request: NextRequest): string | null {
  const authHeader = request.headers.get("authorization")?.trim() || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  const xApiKey = request.headers.get("x-api-key")?.trim();
  if (xApiKey) return xApiKey;
  const queryKey = request.nextUrl.searchParams.get("api_key")?.trim();
  if (queryKey) return queryKey;
  return null;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  noStore();
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase não configurado." },
      { status: 500, headers: CORS_HEADERS }
    );
  }

  const auth = await verifyMuseApiKey(supabase, extractApiKey(request));
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error || "Não autorizado." },
      { status: auth.status, headers: CORS_HEADERS }
    );
  }

  const toolName = request.nextUrl.searchParams.get("tool")?.trim() || "";
  if (toolName) {
    try {
      const args: Record<string, unknown> = {};
      request.nextUrl.searchParams.forEach((value, key) => {
        if (key !== "tool" && key !== "api_key") args[key] = value;
      });
      const result = await executeMuseTool(supabase, toolName, args);
      void recordMuseUsage(supabase);
      return NextResponse.json(
        { ok: true, tool: toolName, data: result },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: err instanceof Error ? err.message : "Erro ao executar ferramenta.",
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }
  }

  void recordMuseUsage(supabase);
  return NextResponse.json(
    {
      name: "mapa-do-maroto-ops",
      version: "1.0.0",
      mode: "read-only",
      description:
        "Conector somente leitura da operação Call Center & PITSTOP (Mapa do Maroto Ops) para Meta Muse (WhatsApp).",
      endpoint: MUSE_ENDPOINT_URL,
      transports: ["mcp-jsonrpc-http-post", "rest-json-get"],
      tools: MUSE_TOOLS,
    },
    { status: 200, headers: CORS_HEADERS }
  );
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export async function POST(request: NextRequest) {
  noStore();
  const supabase = createNoStoreSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Supabase não configurado." },
      },
      { status: 500, headers: CORS_HEADERS }
    );
  }

  const auth = await verifyMuseApiKey(supabase, extractApiKey(request));
  if (!auth.ok) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: auth.error || "Não autorizado." },
      },
      { status: auth.status, headers: CORS_HEADERS }
    );
  }

  let body: JsonRpcRequest = {};
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "JSON inválido." },
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const id = body.id !== undefined ? body.id : null;
  const method = String(body.method || "").trim();

  if (method === "notifications/initialized") {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }

  if (method === "ping") {
    return NextResponse.json(
      { jsonrpc: "2.0", id, result: {} },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  if (method === "initialize") {
    void recordMuseUsage(supabase);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: "mapa-do-maroto-ops",
            version: "1.0.0",
          },
        },
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  if (method === "tools/list") {
    void recordMuseUsage(supabase);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        result: {
          tools: MUSE_TOOLS,
        },
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  if (method === "tools/call") {
    const params = body.params || {};
    const toolName = String(params.name || "").trim();
    const args =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};

    try {
      const result = await executeMuseTool(supabase, toolName, args);
      void recordMuseUsage(supabase);
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(result, null, 2),
              },
            ],
            isError: false,
          },
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text:
                  err instanceof Error
                    ? err.message
                    : "Erro ao executar ferramenta.",
              },
            ],
            isError: true,
          },
        },
        { status: 200, headers: CORS_HEADERS }
      );
    }
  }

  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32601,
        message: `Método MCP não suportado: ${method || "(vazio)"}`,
      },
    },
    { status: 200, headers: CORS_HEADERS }
  );
}
