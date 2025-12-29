import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { Hono } from "hono";
import { cors } from "hono/cors";

interface Env {
  REVOLUT_API_URL: string;
  REVOLUT_API_KEY: string;
}

interface Session {
  server: McpServer;
  transport: {
    onmessage?: (message: any) => Promise<void>;
    start: () => Promise<void>;
    send: (message: any) => Promise<void>;
    close: () => Promise<void>;
  };
  writer: WritableStreamDefaultWriter;
}

// Global session store (Best-effort on Workers Free Tier)
const sessions = new Map<string, Session>();

const app = new Hono<{ Bindings: Env }>();

app.use("*", cors({
  origin: "*",
  allowMethods: ["GET", "POST", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization"],
}));

function setupTools(server: McpServer, env: Env) {
  server.tool(
    "get_accounts",
    "List all accounts",
    {},
    async () => {
      return await fetchRevolut(env, "/accounts");
    }
  );

  server.tool(
    "get_account_details",
    "Get details of a specific account",
    { id: z.string() },
    async ({ id }) => {
      return await fetchRevolut(env, `/accounts/${id}`);
    }
  );

  server.tool(
    "get_transactions",
    "List transactions",
    {
      from: z.string().optional().describe("Date from (YYYY-MM-DD)"),
      to: z.string().optional().describe("Date to (YYYY-MM-DD)"),
      count: z.number().optional().default(100),
    },
    async ({ from, to, count }) => {
      const params = new URLSearchParams();
      if (from) params.append("from", from);
      if (to) params.append("to", to);
      if (count) params.append("count", count.toString());
      
      return await fetchRevolut(env, `/transactions?${params.toString()}`);
    }
  );
}

async function fetchRevolut(env: Env, path: string) {
  if (!env.REVOLUT_API_KEY) {
    return {
      content: [{ type: "text" as const, text: "Error: REVOLUT_API_KEY not configured." }],
      isError: true,
    };
  }

  try {
    const response = await fetch(`${env.REVOLUT_API_URL}${path}`, {
      headers: {
        Authorization: `Bearer ${env.REVOLUT_API_KEY}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      const text = await response.text();
      return {
        content: [{ type: "text" as const, text: `Revolut API Error: ${response.status} ${text}` }],
        isError: true,
      };
    }

    const data = await response.json();
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  } catch (error: any) {
    return {
      content: [{ type: "text" as const, text: `Network Error: ${error.message}` }],
      isError: true,
    };
  }
}

app.get("/sse", async (c) => {
  const sessionId = crypto.randomUUID();
  const {readable, writable} = new TransformStream();
  const writer = writable.getWriter();
  
  const server = new McpServer({
    name: "Revolut MCP Server",
    version: "1.0.0",
  });
  
  setupTools(server, c.env);
  
  const transport = {
    onmessage: undefined as ((message: any) => Promise<void>) | undefined,
    start: async () => {}, 
    send: async (message: any) => {
      try {
        const event = `event: message\ndata: ${JSON.stringify(message)}\n\n`;
        await writer.write(new TextEncoder().encode(event));
      } catch (e) {
        sessions.delete(sessionId);
      }
    },
    close: async () => {
      try {
        await writer.close();
      } catch (e) {}
      sessions.delete(sessionId);
    },
  };

  const session: Session = { server, transport, writer };
  sessions.set(sessionId, session);

  // Connect server to transport
  await server.connect(transport as any);

  // Send the endpoint event immediately
  const endpoint = `/messages?sessionId=${sessionId}`;
  const endpointEvent = `event: endpoint\ndata: ${endpoint}\n\n`;
  await writer.write(new TextEncoder().encode(endpointEvent));

  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "Access-Control-Allow-Origin": "*",
    },
  });
});

app.post("/messages", async (c) => {
  const sessionId = c.req.query("sessionId");
  if (!sessionId || !sessions.has(sessionId)) {
    return c.text("Session not found or expired (Workers Free tier limitation)", 404);
  }

  const session = sessions.get(sessionId)!;
  try {
    const body = await c.req.json();
    if (session.transport.onmessage) {
      await session.transport.onmessage(body);
    }
    return c.text("Accepted", 202);
  } catch (e: any) {
    return c.text(e.message, 400);
  }
});

app.get("/", (c) => {
  return c.text("Revolut MCP Server (Free Tier) is running.\n\nConnect to /sse");
});

export default app;