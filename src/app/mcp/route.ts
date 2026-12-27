import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getAuthUserFromRequest } from "@/lib/auth";
import { createTwiggyMcpServer } from "@/lib/mcp-server";

export const dynamic = "force-dynamic";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function unauthorizedResponse(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message:
          "Unauthorized. Provide a valid Bearer token from POST /api/eval/token or POST /api/auth/login.",
      },
      id: null,
    }),
    {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        ...CORS_HEADERS,
      },
    }
  );
}

async function handleMcpRequest(req: Request): Promise<Response> {
  const user = await getAuthUserFromRequest(req);
  if (!user) {
    return unauthorizedResponse();
  }

  // Stateless Streamable HTTP transport: works cleanly across serverless instances,
  // Claude Desktop, Cursor, MCP Inspector, and automated eval harnesses.
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  const server = createTwiggyMcpServer(user);
  await server.connect(transport);

  try {
    const response = await transport.handleRequest(req);
    return withCors(response);
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

export async function POST(req: Request) {
  return handleMcpRequest(req);
}

export async function GET(req: Request) {
  // Friendly discovery response when visited directly without MCP SSE headers
  const accept = req.headers.get("accept") || "";
  if (!accept.includes("text/event-stream") && !req.headers.get("authorization")) {
    return new Response(
      JSON.stringify({
        name: "Twiggy Genie MCP Server",
        endpoint: "/mcp",
        transport: "Streamable HTTP (stateless)",
        auth: "Bearer token required (POST /api/eval/token or POST /api/auth/login)",
        tools: [
          "search_restaurants",
          "get_menu",
          "add_to_cart",
          "update_cart_item",
          "clear_cart",
          "view_cart",
          "preview_order",
          "place_order",
          "track_order",
          "cancel_order",
          "get_order_history",
        ],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS },
      }
    );
  }
  return handleMcpRequest(req);
}

export async function DELETE(req: Request) {
  return handleMcpRequest(req);
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
