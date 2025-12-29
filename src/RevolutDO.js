import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
export class RevolutMcpDO {
    constructor(state, env) {
        this.state = state;
        this.env = env;
        this.sessions = new Map();
    }
    setupTools(server) {
        server.tool("get_accounts", "List all accounts", {}, async () => {
            return await this.fetchRevolut("/accounts");
        });
        server.tool("get_account_details", "Get details of a specific account", { id: z.string() }, async ({ id }) => {
            return await this.fetchRevolut(`/accounts/${id}`);
        });
        server.tool("get_transactions", "List transactions", {
            from: z.string().optional().describe("Date from (YYYY-MM-DD)"),
            to: z.string().optional().describe("Date to (YYYY-MM-DD)"),
            count: z.number().optional().default(100),
        }, async ({ from, to, count }) => {
            const params = new URLSearchParams();
            if (from)
                params.append("from", from);
            if (to)
                params.append("to", to);
            if (count)
                params.append("count", count.toString());
            return await this.fetchRevolut(`/transactions?${params.toString()}`);
        });
    }
    async fetchRevolut(path) {
        if (!this.env.REVOLUT_API_KEY) {
            return {
                content: [{ type: "text", text: "Error: REVOLUT_API_KEY not configured." }],
                isError: true,
            };
        }
        try {
            const response = await fetch(`${this.env.REVOLUT_API_URL}${path}`, {
                headers: {
                    Authorization: `Bearer ${this.env.REVOLUT_API_KEY}`,
                    Accept: "application/json",
                },
            });
            if (!response.ok) {
                const text = await response.text();
                return {
                    content: [{ type: "text", text: `Revolut API Error: ${response.status} ${text}` }],
                    isError: true,
                };
            }
            const data = await response.json();
            return {
                content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
            };
        }
        catch (error) {
            return {
                content: [{ type: "text", text: `Network Error: ${error.message}` }],
                isError: true,
            };
        }
    }
    async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/sse") {
            const sessionId = crypto.randomUUID();
            const { readable, writable } = new TransformStream();
            const writer = writable.getWriter();
            const server = new McpServer({
                name: "Revolut MCP Server",
                version: "1.0.0",
            });
            this.setupTools(server);
            const transport = {
                start: async () => { },
                send: async (message) => {
                    try {
                        const event = `event: message\ndata: ${JSON.stringify(message)}\n\n`;
                        await writer.write(new TextEncoder().encode(event));
                    }
                    catch (e) {
                        // Stream likely closed
                        console.error("Failed to write to stream", e);
                        this.sessions.delete(sessionId);
                    }
                },
                close: async () => {
                    await writer.close();
                    this.sessions.delete(sessionId);
                },
            };
            const session = { server, transport, writer };
            this.sessions.set(sessionId, session);
            // Connect server
            await server.connect(transport);
            // Send the endpoint event immediately
            // The endpoint URL must be absolute or relative to the client?
            // Usually relative to the SSE origin.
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
        }
        if (url.pathname === "/messages") {
            if (request.method !== "POST") {
                return new Response("Method not allowed", { status: 405 });
            }
            const sessionId = url.searchParams.get("sessionId");
            if (!sessionId || !this.sessions.has(sessionId)) {
                return new Response("Session not found", { status: 404 });
            }
            const session = this.sessions.get(sessionId);
            const body = await request.json();
            // Handle the message
            if (session.transport && session.transport.onmessage) {
                await session.transport.onmessage(body);
            }
            return new Response("Accepted", { status: 202, headers: { "Access-Control-Allow-Origin": "*" } });
        }
        return new Response("Not Found", { status: 404 });
    }
}
