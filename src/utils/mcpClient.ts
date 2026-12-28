export interface McpToolDef {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpServerEntry {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  tools: McpToolDef[];
  lastConnectedAt?: string;
  lastError?: string;
}

export const MCP_SERVERS_KEY = 'pr_mcp_servers_v1';
export const DEFAULT_PR_MCP_URL = 'https://productive-registry.cloud.run/mcp';

const DEFAULT_SERVERS: McpServerEntry[] = [
  {
    id: 'productive-registry',
    name: 'Productive Registry',
    url: DEFAULT_PR_MCP_URL,
    enabled: true,
    tools: [],
  },
];

export function loadMcpServers(): McpServerEntry[] {
  if (typeof window === 'undefined') return DEFAULT_SERVERS;
  try {
    const raw = window.localStorage.getItem(MCP_SERVERS_KEY);
    if (!raw) return DEFAULT_SERVERS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_SERVERS;
    return parsed.filter(
      (s): s is McpServerEntry =>
        Boolean(s && typeof s.id === 'string' && typeof s.url === 'string')
    );
  } catch {
    return DEFAULT_SERVERS;
  }
}

export function saveMcpServers(servers: McpServerEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MCP_SERVERS_KEY, JSON.stringify(servers));
    window.dispatchEvent(new Event('pr-mcp-servers-updated'));
  } catch {
    // Ignore storage quota errors
  }
}

async function postJsonRpc(
  url: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const resp = await fetch(url, {
    method: 'POST',
    mode: 'cors',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    signal,
    body: JSON.stringify(payload),
  });

  if (resp.status === 202 || resp.status === 204) {
    return { status: resp.status, json: null };
  }

  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}: ${text.slice(0, 180) || resp.statusText}`);
  }

  try {
    return { status: resp.status, json: JSON.parse(text) as Record<string, unknown> };
  } catch {
    throw new Error('MCP server returned non-JSON response.');
  }
}

export async function connectMcpServer(
  url: string,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  serverName?: string;
  tools: McpToolDef[];
  error?: string;
}> {
  const cleanUrl = url.trim();
  if (!cleanUrl) {
    return { ok: false, tools: [], error: 'Enter a valid MCP server URL.' };
  }

  try {
    const initRes = await postJsonRpc(
      cleanUrl,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          clientInfo: { name: 'productive-registry-web', version: '1.0.0' },
          capabilities: {},
        },
      },
      signal
    );

    const result = initRes.json?.result as
      | { serverInfo?: { title?: string; name?: string } }
      | undefined;
    const serverName =
      result?.serverInfo?.title || result?.serverInfo?.name || new URL(cleanUrl).hostname;

    // Best-effort initialized notification
    await postJsonRpc(
      cleanUrl,
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      signal
    ).catch(() => undefined);

    const listRes = await postJsonRpc(
      cleanUrl,
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      signal
    );

    const toolsRaw = (listRes.json?.result as { tools?: McpToolDef[] } | undefined)?.tools;
    const tools = Array.isArray(toolsRaw) ? toolsRaw : [];
    return { ok: true, serverName, tools };
  } catch (err) {
    return {
      ok: false,
      tools: [],
      error: err instanceof Error ? err.message : 'Could not connect to MCP server.',
    };
  }
}

export async function callMcpTool(
  url: string,
  toolName: string,
  args: Record<string, unknown> = {},
  signal?: AbortSignal
): Promise<{ ok: boolean; text: string; isError?: boolean }> {
  try {
    const res = await postJsonRpc(
      url,
      {
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      },
      signal
    );

    if (res.json?.error) {
      const errObj = res.json.error as { message?: string };
      return { ok: false, text: errObj.message || 'MCP tool error', isError: true };
    }

    const result = res.json?.result as
      | {
          isError?: boolean;
          content?: Array<{ type?: string; text?: string }>;
          structuredContent?: unknown;
        }
      | undefined;

    const textParts = (result?.content ?? [])
      .map((c) => c.text || '')
      .filter(Boolean)
      .join('\n\n');

    const fallback =
      result?.structuredContent !== undefined
        ? JSON.stringify(result.structuredContent, null, 2)
        : 'Done.';

    return {
      ok: !result?.isError,
      text: textParts || fallback,
      isError: Boolean(result?.isError),
    };
  } catch (err) {
    return {
      ok: false,
      text: err instanceof Error ? err.message : 'Failed to call MCP tool.',
      isError: true,
    };
  }
}
