# Revolut MCP Server

A Cloudflare Workers compatible Model Context Protocol (MCP) server for Revolut Bank. Optimized for the **Cloudflare Workers Free Tier**.

## Features
- **Cloudflare Workers**: Serverless deployment.
- **Free Tier Compatible**: No Durable Objects required.
- **Revolut API**: Exposes tools to fetch accounts and transactions.
- **Poke.com Compatible**: Works with MCP clients like Poke.

## Setup

1.  **Install Dependencies**:
    ```bash
    npm install
    ```

2.  **Configure API Keys**:
    You need a Revolut Business API Key (Sandbox or Production).
    
    Set the secret for production deployment:
    ```bash
    npx wrangler secret put REVOLUT_API_KEY
    ```

    For local development, create a `.dev.vars` file:
    ```
    REVOLUT_API_KEY=your_sandbox_key_here
    ```

3.  **Run Locally**:
    ```bash
    npx wrangler dev
    ```

4.  **Deploy**:
    ```bash
    npx wrangler deploy
    ```

## API Tools
- `get_accounts`: List all accounts.
- `get_account_details(id)`: Get details of a specific account.
- `get_transactions(from, to, count)`: List transactions.

## Connecting to Clients
The MCP server exposes an SSE endpoint at `/sse`.
Point your MCP client (e.g., Poke) to:
`https://<your-worker-domain>/sse`

### Note on Free Tier
On the Free Tier, Cloudflare uses "best-effort" for isolate persistence. This means that if the Worker isolate is recycled or if your POST request hits a different isolate than the initial SSE connection, the session may drop. For individual development and low-traffic use, this usually works fine.
# revolutmcp
