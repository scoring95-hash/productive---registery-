import { callMcpTool, McpServerEntry, McpToolDef } from './mcpClient';

export const BYOK_GEMINI_KEY = 'pr_byok_gemini_v1';

export type ByokGeminiModel = 'gemini-2.5-flash' | 'gemini-2.5-pro' | 'gemini-2.0-flash';

export interface ByokGeminiConfig {
  apiKey: string;
  model: ByokGeminiModel;
}

export const DEFAULT_BYOK_GEMINI: ByokGeminiConfig = {
  apiKey: '',
  model: 'gemini-2.5-flash',
};

export function loadByokGeminiConfig(): ByokGeminiConfig {
  if (typeof window === 'undefined') return DEFAULT_BYOK_GEMINI;
  try {
    const raw = window.localStorage.getItem(BYOK_GEMINI_KEY);
    if (!raw) return DEFAULT_BYOK_GEMINI;
    const parsed = JSON.parse(raw) as Partial<ByokGeminiConfig>;
    const model: ByokGeminiModel =
      parsed.model === 'gemini-2.5-pro' || parsed.model === 'gemini-2.0-flash'
        ? parsed.model
        : 'gemini-2.5-flash';
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model,
    };
  } catch {
    return DEFAULT_BYOK_GEMINI;
  }
}

export function saveByokGeminiConfig(config: ByokGeminiConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      BYOK_GEMINI_KEY,
      JSON.stringify({
        apiKey: config.apiKey.trim(),
        model: config.model,
      })
    );
    window.dispatchEvent(new Event('pr-byok-gemini-updated'));
  } catch {
    // Ignore storage errors
  }
}

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: { result: string } };
}

interface GeminiContent {
  role: 'user' | 'model' | 'function';
  parts: GeminiPart[];
}

function buildGeminiFunctionDecls(servers: McpServerEntry[]): {
  declarations: Array<{ name: string; description: string; parameters?: Record<string, unknown> }>;
  toolToServer: Map<string, string>;
} {
  const declarations: Array<{
    name: string;
    description: string;
    parameters?: Record<string, unknown>;
  }> = [];
  const toolToServer = new Map<string, string>();

  for (const srv of servers) {
    if (!srv.enabled) continue;
    for (const tool of srv.tools) {
      if (!tool.name || toolToServer.has(tool.name)) continue;
      toolToServer.set(tool.name, srv.url);
      declarations.push({
        name: tool.name,
        description: tool.description || tool.title || tool.name,
        parameters: sanitizeSchemaForGemini(tool.inputSchema),
      });
    }
  }
  return { declarations, toolToServer };
}

function sanitizeSchemaForGemini(
  schema?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== 'object') return undefined;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'additionalProperties' || k === '$schema') continue;
    if (k === 'properties' && v && typeof v === 'object') {
      const nextProps: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        if (pv && typeof pv === 'object') {
          nextProps[pk] = sanitizeSchemaForGemini(pv as Record<string, unknown>);
        }
      }
      copy.properties = nextProps;
    } else if (k === 'items' && v && typeof v === 'object') {
      copy.items = sanitizeSchemaForGemini(v as Record<string, unknown>);
    } else {
      copy[k] = v;
    }
  }
  return copy;
}

export async function testByokGeminiKey(
  apiKey: string,
  model: ByokGeminiModel = 'gemini-2.5-flash'
): Promise<{ ok: boolean; error?: string }> {
  const key = apiKey.trim();
  if (!key) return { ok: false, error: 'Enter your Gemini API key first.' };
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
          generationConfig: { maxOutputTokens: 8 },
        }),
      }
    );
    if (!resp.ok) {
      const errJson = (await resp.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return {
        ok: false,
        error: errJson?.error?.message || `HTTP ${resp.status} — invalid or restricted key.`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error testing Gemini key.',
    };
  }
}

export async function sendByokGeminiChat(params: {
  apiKey: string;
  model: ByokGeminiModel;
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  prompt: string;
  mcpServers?: McpServerEntry[];
  signal?: AbortSignal;
}): Promise<{ reply: string; toolsUsed: string[] }> {
  const { apiKey, model, systemPrompt, history, prompt, mcpServers = [], signal } = params;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const { declarations, toolToServer } = buildGeminiFunctionDecls(mcpServers);
  const toolsUsed: string[] = [];

  const contents: GeminiContent[] = [
    ...history.slice(-8).map((m) => ({
      role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: prompt }] },
  ];

  // Up to 3 tool-calling rounds
  for (let round = 0; round < 3; round++) {
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
    };
    if (declarations.length > 0) {
      body.tools = [{ functionDeclarations: declarations }];
    }

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify(body),
    });

    const data = (await resp.json().catch(() => null)) as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
    } | null;

    if (!resp.ok || !data) {
      throw new Error(data?.error?.message || `Gemini API error (${resp.status}).`);
    }

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const fnCalls = parts.filter((p) => p.functionCall);

    if (fnCalls.length === 0) {
      const text = parts
        .map((p) => p.text || '')
        .join('')
        .trim();
      return { reply: text || 'Done.', toolsUsed };
    }

    contents.push({ role: 'model', parts });

    const fnResponses: GeminiPart[] = [];
    for (const call of fnCalls) {
      const fc = call.functionCall!;
      const srvUrl = toolToServer.get(fc.name);
      toolsUsed.push(fc.name);
      if (!srvUrl) {
        fnResponses.push({
          functionResponse: {
            name: fc.name,
            response: { result: `Tool ${fc.name} is not connected.` },
          },
        });
        continue;
      }
      const toolOut = await callMcpTool(srvUrl, fc.name, fc.args ?? {}, signal);
      fnResponses.push({
        functionResponse: {
          name: fc.name,
          response: { result: toolOut.text },
        },
      });
    }

    contents.push({ role: 'function', parts: fnResponses });
  }

  return { reply: 'Completed tool calls.', toolsUsed };
}
