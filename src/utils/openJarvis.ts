import {
  isStrictOfflineEnabled,
  quotePosixShellArg,
  vaultGetItem,
  vaultSetItem,
} from './privacyCrypto';

export type AiProviderId = 'gemini' | 'local-coach' | 'browser-edge' | 'openjarvis';
export type LnaSpace = 'loopback' | 'local' | 'public';
export type LnaPermissionName = 'loopback-network' | 'local-network';
export type LnaPermissionState = 'granted' | 'prompt' | 'denied';

export interface OpenJarvisConfig {
  baseUrl: string;
  model: string;
  provider: AiProviderId;
}

export interface OpenJarvisProbeResult {
  ok: boolean;
  service: string;
  models: string[];
  latencyMs: number;
  space: LnaSpace;
  permissionState: LnaPermissionState;
  error?: string;
}

export const OPENJARVIS_CONFIG_KEY = 'productive_registry_openjarvis_v1';
export const DEFAULT_OPENJARVIS_URL = 'http://127.0.0.1:8000';
export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
export const DEFAULT_LITERT_LM_URL = 'http://127.0.0.1:9379';

export function loadOpenJarvisConfig(): OpenJarvisConfig {
  try {
    const raw = vaultGetItem(OPENJARVIS_CONFIG_KEY);
    if (!raw) {
      return { baseUrl: DEFAULT_OPENJARVIS_URL, model: '', provider: 'gemini' };
    }
    const parsed = JSON.parse(raw) as Partial<OpenJarvisConfig>;
    const provider: AiProviderId =
      parsed.provider === 'gemini' ||
      parsed.provider === 'local-coach' ||
      parsed.provider === 'browser-edge' ||
      parsed.provider === 'openjarvis'
        ? parsed.provider
        : 'gemini';
    return {
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? normalizeBaseUrl(parsed.baseUrl)
          : DEFAULT_OPENJARVIS_URL,
      model: typeof parsed.model === 'string' ? parsed.model.trim() : '',
      provider,
    };
  } catch {
    return { baseUrl: DEFAULT_OPENJARVIS_URL, model: '', provider: 'gemini' };
  }
}

export function saveOpenJarvisConfig(config: OpenJarvisConfig): void {
  try {
    vaultSetItem(
      OPENJARVIS_CONFIG_KEY,
      JSON.stringify({
        baseUrl: normalizeBaseUrl(config.baseUrl || DEFAULT_OPENJARVIS_URL),
        model: config.model.trim(),
        provider: config.provider,
      })
    );
    window.dispatchEvent(new Event('pr-openjarvis-config-updated'));
  } catch {
    // Non-fatal storage error
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_OPENJARVIS_URL;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

export function detectAddressSpace(urlString: string): LnaSpace {
  try {
    const u = new URL(normalizeBaseUrl(urlString));
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '::1' ||
      host === '[::1]' ||
      /^127\./.test(host)
    ) {
      return 'loopback';
    }
    if (
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return 'local';
    }
    return 'public';
  } catch {
    return 'public';
  }
}

/**
 * Safely checks granular Local Network Access permission without ever querying
 * the deprecated combined 'local-network-access' name.
 */
export async function queryLnaPermissionSafe(
  space: LnaSpace
): Promise<LnaPermissionState> {
  if (space === 'public') return 'granted';
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'prompt';
  }
  const permissionName: LnaPermissionName =
    space === 'loopback' ? 'loopback-network' : 'local-network';
  try {
    const status = await navigator.permissions.query({
      name: permissionName as PermissionName,
    });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

function buildTargetFetchInit(
  url: string,
  init: RequestInit
): RequestInit & { targetAddressSpace?: 'loopback' | 'local' } {
  const space = detectAddressSpace(url);
  const pageIsHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const targetIsHttp = url.toLowerCase().startsWith('http://');
  if (pageIsHttps && targetIsHttp && (space === 'loopback' || space === 'local')) {
    return { ...init, mode: 'cors', targetAddressSpace: space };
  }
  return { ...init, mode: 'cors' };
}

/**
 * Probes an OpenJarvis (`GET /health` + `GET /v1/models`) or Ollama (`GET /v1/models`) endpoint.
 * Must be triggered from an explicit user action when LNA permission is `'prompt'`.
 */
export async function probeOpenJarvis(rawBaseUrl: string): Promise<OpenJarvisProbeResult> {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const space = detectAddressSpace(baseUrl);
  if (isStrictOfflineEnabled()) {
    return {
      ok: false,
      service: 'Local Endpoint',
      models: [],
      latencyMs: 0,
      space,
      permissionState: 'prompt',
      error:
        'Strict Offline Shield is enabled. Turn it off in Privacy settings to connect to a local network AI server.',
    };
  }
  const permissionState = await queryLnaPermissionSafe(space);
  const started = performance.now();

  if (permissionState === 'denied') {
    return {
      ok: false,
      service: 'Local Endpoint',
      models: [],
      latencyMs: 0,
      space,
      permissionState,
      error:
        space === 'loopback'
          ? 'Browser permission for loopback access is blocked. Allow "Loopback network" (or Local network) in your browser site settings and retry.'
          : 'Browser permission for local network access is blocked. Allow "Local network" in your browser site settings and retry.',
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('Only http:// or https:// endpoints are supported.');
    }
  } catch {
    return {
      ok: false,
      service: 'Local Endpoint',
      models: [],
      latencyMs: 0,
      space,
      permissionState,
      error: 'Enter a valid URL such as http://127.0.0.1:8000 or http://127.0.0.1:11434.',
    };
  }

  if (space === 'public') {
    return {
      ok: false,
      service: 'Local Endpoint',
      models: [],
      latencyMs: 0,
      space,
      permissionState,
      error:
        'For your privacy, only local addresses (127.0.0.1, localhost, or your private LAN) are allowed.',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);

  try {
    let serviceName = baseUrl.includes(':11434')
      ? 'Ollama'
      : baseUrl.includes(':9379')
        ? 'Google AI Edge (LiteRT-LM)'
        : 'OpenJarvis';
    let healthOk = false;

    try {
      const healthUrl = `${baseUrl}/health`;
      const healthReq = new Request(
        healthUrl,
        buildTargetFetchInit(healthUrl, { method: 'GET', signal: controller.signal }) as RequestInit
      );
      const hResp = await fetch(healthReq);
      if (hResp.ok) {
        healthOk = true;
        const ct = hResp.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const hJson = (await hResp.json()) as { status?: string; service?: string };
          if (hJson?.service) serviceName = hJson.service;
        }
      }
    } catch {
      // Ollama uses `/` or `/v1/models` instead of `/health`; proceed to models check
    }

    const modelsUrl = `${baseUrl}/v1/models`;
    const modelsReq = new Request(
      modelsUrl,
      buildTargetFetchInit(modelsUrl, { method: 'GET', signal: controller.signal }) as RequestInit
    );
    const mResp = await fetch(modelsReq);

    if (!mResp.ok && !healthOk) {
      throw new Error(`Endpoint returned HTTP ${mResp.status}.`);
    }

    let models: string[] = [];
    if (mResp.ok) {
      const mJson = (await mResp.json()) as { data?: Array<{ id?: string }> };
      if (Array.isArray(mJson?.data)) {
        models = mJson.data
          .map((m) => (typeof m?.id === 'string' ? m.id : ''))
          .filter(Boolean);
      }
    }

    return {
      ok: true,
      service: serviceName,
      models,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
      space,
      permissionState: await queryLnaPermissionSafe(space),
    };
  } catch (err) {
    const isHttpsToHttp =
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      baseUrl.startsWith('http://');
    const hint = isHttpsToHttp
      ? 'Make sure OpenJarvis (`jarvis serve`) or Ollama is running with CORS enabled, and allow Loopback/Local access if your browser prompts.'
      : 'Start OpenJarvis (`jarvis serve` on port 8000) or Ollama (port 11434) with CORS enabled, then test again.';
    const rawMsg = err instanceof Error ? err.message : 'Connection failed.';
    return {
      ok: false,
      service: 'Local Endpoint',
      models: [],
      latencyMs: Math.round(performance.now() - started),
      space,
      permissionState: await queryLnaPermissionSafe(space),
      error: `${rawMsg === 'Failed to fetch' ? 'Could not reach local server.' : rawMsg} ${hint}`,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function sendOpenJarvisChat(params: {
  baseUrl: string;
  model: string;
  systemPrompt: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  signal?: AbortSignal;
}): Promise<{ reply: string; modelUsed: string }> {
  if (isStrictOfflineEnabled()) {
    throw new Error(
      'Strict Offline Shield is enabled. Turn it off in Privacy settings to chat with a local network AI server.'
    );
  }
  const baseUrl = normalizeBaseUrl(params.baseUrl);
  const space = detectAddressSpace(baseUrl);
  if (space === 'public') {
    throw new Error(
      'For your privacy, only local addresses (127.0.0.1, localhost, or your private LAN) are allowed.'
    );
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new Error('Enter a valid local URL such as http://127.0.0.1:8000.');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('Only http:// or https:// local endpoints are supported.');
  }
  const url = `${baseUrl}/v1/chat/completions`;
  const chosenModel = params.model.trim() || 'auto';

  const timeoutController = new AbortController();
  const timeoutTimer = window.setTimeout(() => timeoutController.abort(), 60000);
  const onExternalAbort = () => timeoutController.abort(params.signal?.reason);
  if (params.signal) {
    if (params.signal.aborted) {
      timeoutController.abort(params.signal.reason);
    } else {
      params.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const req = new Request(
    url,
    buildTargetFetchInit(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: timeoutController.signal,
      body: JSON.stringify({
        model: chosenModel,
        stream: false,
        messages: [
          { role: 'system', content: params.systemPrompt },
          ...params.messages.slice(-10),
        ],
      }),
    }) as RequestInit
  );

  let resp: Response;
  try {
    resp = await fetch(req);
  } finally {
    window.clearTimeout(timeoutTimer);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
  const rawText = await resp.text().catch(() => '');
  if (rawText.length > 1000000) {
    throw new Error('Local server response was too large.');
  }
  if (!resp.ok) {
    throw new Error(
      `Local OpenJarvis returned HTTP ${resp.status}${rawText ? `: ${rawText.slice(0, 180)}` : '.'}`
    );
  }

  let data: {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  try {
    data = JSON.parse(rawText) as typeof data;
  } catch {
    throw new Error('Local server returned invalid JSON.');
  }
  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    throw new Error('Local server responded without message text. Check that a model is loaded.');
  }

  return {
    reply,
    modelUsed: data.model || chosenModel,
  };
}

export function buildShellSafeJarvisAskCommand(prompt: string): string {
  const singleLine = prompt.replace(/\s+/g, ' ').trim().slice(0, 400);
  return `jarvis ask ${quotePosixShellArg(singleLine)}`;
}
