/**
 * Phase 4 of the backend plan: endpoints `kodact` reaches by itself.
 *
 * The relay (`relay.ts`) was built for a CLI that could only speak to an
 * Anthropic endpoint with an Anthropic key. `kodact` speaks the OpenAI wire and
 * the Messages API itself, sends a key in the header a gateway asks for, adds
 * extra headers, reads the OS certificate store and the usual proxy variables.
 * A profile that needs nothing more goes straight to `kodact`: one process and
 * one hop fewer, and `kodact`'s own wire handling (tool-call repair, cut-off
 * calls, reasoning fields, effort) instead of the relay's translation.
 *
 * Everything else stays on the relay, and `nativeRoute` says why, one reason
 * per feature the relay has and `kodact` hasn't:
 *   - a `raw` wire or a transform module; a token exchange or a helper command;
 *   - TLS settings (a CA bundle, a client certificate), a proxy of its own;
 *   - a query string, a non-standard path, `extraBody`, a model map, HTTP/2;
 *   - forced tool use; Anthropic-style caching on the OpenAI wire;
 *   - pictures for a model that can't see them (the relay reads them out with
 *     OCR; `kodact` would send the picture), unless the profile says the model
 *     has vision or turns OCR off;
 *   - an Anthropic endpoint with no key (`kodact` refuses to start).
 * `route: relay` in a profile keeps it on the relay whatever it uses.
 *
 * Kept free of `vscode` so the specs can import it.
 */
import { interpolate, type EndpointProfile } from './profile';

/** The endpoint a launch environment points the CLI at, whichever wire: the relay's, or the endpoint's own. */
export function endpointUrlOf(env: Record<string, string | undefined>): string | undefined {
  return env.KODACT_OPENAI_BASE_URL || env.KODACT_BASE_URL || undefined;
}

export type NativeRoute =
  | { native: true; env: Record<string, string>; report: string[] }
  | { native: false; reasons: string[] };

/** The variables `kodact` reads for an endpoint. All of them are set, unused ones empty, so a shell's own can't take over. */
const ENDPOINT_VARS = [
  'KODACT_BASE_URL',
  'KODACT_API_KEY',
  'KODACT_AUTH_TOKEN',
  'KODACT_OPENAI_BASE_URL',
  'KODACT_OPENAI_API_KEY',
  'KODACT_OPENAI_AUTH_HEADER',
  'KODACT_GEMINI_BASE_URL',
  'KODACT_GEMINI_API_KEY',
  'KODACT_CUSTOM_HEADERS',
  'KODACT_EFFORT_LEVELS',
] as const;

const PROXY_VARS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'];

const HEADER_NAME = /^[A-Za-z0-9_-]+$/;
const VERSION_SEGMENT = /\/v(\d+)[a-z]*$/i;

const nonEmpty = (o: object | undefined) => !!o && Object.keys(o).length > 0;

/**
 * Whether `kodact` can reach this profile's endpoint by itself, and the
 * environment that points it there; else every reason it can't.
 *
 * `secrets` resolves `${secret:…}`; `env` is the environment the CLI launches
 * with (for the proxy check and `${env:…}`).
 */
export function nativeRoute(
  profile: EndpointProfile,
  secrets: (key: string) => string | undefined,
  env: Record<string, string | undefined> = process.env,
): NativeRoute {
  const reasons: string[] = [];
  const caps = profile.capabilities;
  const stated = new Set(profile.statedCapabilities ?? []);

  if (profile.route === 'relay') reasons.push('the profile asks for the relay (route: relay)');
  if (profile.wire === 'raw' || profile.transform) reasons.push('it uses a transform module');
  const auth = profile.auth ?? { kind: 'none' };
  if (auth.kind === 'exchange') reasons.push('its token comes from an exchange request');
  if (auth.kind === 'exec') reasons.push('its token comes from a helper command');
  if (nonEmpty(profile.tls)) reasons.push('it has TLS settings (a CA bundle or a client certificate)');
  const proxy = profile.proxy;
  if (proxy?.url || proxy?.auth || proxy?.noProxy?.length) reasons.push('it has a proxy of its own');
  if (proxy?.useEnvironment === false && PROXY_VARS.some((v) => env[v])) {
    reasons.push('it ignores the proxy variables, which are set here');
  }
  if (nonEmpty(profile.query)) reasons.push('it adds a query string');
  if (nonEmpty(profile.extraBody)) reasons.push('it adds fields to the request body (extraBody)');
  if (nonEmpty(profile.modelMap)) reasons.push('it renames models (modelMap)');
  if (profile.http2) reasons.push('it asks for HTTP/2');
  if (caps.forceToolUse) reasons.push('it forces tool use');
  if (profile.wire === 'openai' && caps.promptCaching === 'anthropic') {
    reasons.push('it asks for Anthropic-style caching on the OpenAI wire');
  }
  const ocrOff = profile.ocr?.engine === 'off';
  if (!(stated.has('vision') && caps.vision) && !ocrOff) {
    reasons.push('pictures are read out for it (no capabilities.vision: true, and ocr.engine is not off)');
  }

  let baseUrl = profile.baseUrl.replace(/\/+$/, '');
  if (profile.wire === 'openai') {
    if (profile.chatPath && profile.chatPath.replace(/\/+$/, '') !== '/chat/completions') {
      reasons.push(`its chat path is ${profile.chatPath}`);
    }
  } else if (profile.wire === 'anthropic') {
    if (profile.chatPath && profile.chatPath.replace(/\/+$/, '') !== '/v1/messages') {
      reasons.push(`its chat path is ${profile.chatPath}`);
    }
    // `kodact` adds `/v1/messages` itself; the relay takes a base ending in `/v1` too.
    let pathname = '';
    try {
      pathname = new URL(baseUrl).pathname.replace(/\/+$/, '');
    } catch {
      reasons.push(`its baseUrl is not a URL`);
    }
    const version = VERSION_SEGMENT.exec(pathname);
    if (version && version[1] !== '1') reasons.push(`its baseUrl ends in ${version[0]}`);
    else if (version) baseUrl = baseUrl.slice(0, -version[0].length);
  }

  // The key, where `kodact` takes it.
  const out: Record<string, string> = Object.fromEntries(ENDPOINT_VARS.map((v) => [v, '']));
  const value = (raw: string | undefined) => {
    try {
      return interpolate(raw ?? '', secrets).trim();
    } catch (e) {
      reasons.push(`its key could not be read: ${e instanceof Error ? e.message : String(e)}`);
      return '';
    }
  };
  if (auth.kind === 'bearer' || auth.kind === 'header') {
    const key = value(auth.value);
    const header = auth.kind === 'header' ? (auth.header ?? '').trim() : 'authorization';
    if (!key) reasons.push('its key resolved to nothing (is the variable or secret set?)');
    else if (!/^[\x21-\x7e]+$/.test(key)) reasons.push('its key is not one word of plain characters');
    if (profile.wire === 'openai') {
      out.KODACT_OPENAI_API_KEY = key;
      if (header.toLowerCase() !== 'authorization') {
        if (HEADER_NAME.test(header)) out.KODACT_OPENAI_AUTH_HEADER = header;
        else reasons.push(`its key header "${header}" is not a header name`);
      } else if (auth.kind === 'header') {
        reasons.push('its key goes in the authorization header verbatim');
      }
    } else if (profile.wire === 'anthropic') {
      if (auth.kind === 'bearer') out.KODACT_AUTH_TOKEN = key;
      else if (header.toLowerCase() === 'x-api-key') out.KODACT_API_KEY = key;
      else reasons.push(`its key goes in a "${header}" header, which the Messages API wire doesn't send`);
    }
  } else if (auth.kind === 'none' && profile.wire === 'anthropic') {
    reasons.push('it has no key, and kodact needs one for the Messages API');
  }

  // Extra headers, one "Name: value" per line.
  const lines: string[] = [];
  for (const [name, raw] of Object.entries(profile.headers ?? {})) {
    const v = value(raw);
    if (!HEADER_NAME.test(name) || /[\r\n]/.test(v)) reasons.push(`its header "${name}" can't be sent as written`);
    else lines.push(`${name}: ${v}`);
  }

  if (reasons.length) return { native: false, reasons };

  if (profile.wire === 'openai') out.KODACT_OPENAI_BASE_URL = baseUrl;
  else out.KODACT_BASE_URL = baseUrl;
  out.KODACT_CUSTOM_HEADERS = lines.join('\n');
  out.KODACT_MODEL = profile.model;
  if (stated.has('contextWindow') && caps.contextWindow > 0) out.KODACT_CONTEXT_WINDOW = String(Math.floor(caps.contextWindow));
  // A model kodact's table doesn't know gets `output_config.effort` on the
  // Messages wire only when its levels are stated (an OpenAI-compatible
  // endpoint gets `reasoning_effort` for any model).
  if (profile.wire === 'anthropic' && stated.has('effortLevels')) Object.assign(out, effortLevelsEnvironment(caps));
  // The relay caps every OpenAI-wire reply at the profile's limit (`toOpenAI.ts`), the
  // default included; on the Messages wire only a stated one.
  if ((profile.wire === 'openai' || stated.has('maxOutputTokens')) && caps.maxOutputTokens > 0) {
    out.KODACT_MAX_OUTPUT_TOKENS = String(Math.floor(caps.maxOutputTokens));
  }
  return {
    native: true,
    env: out,
    report: [`kodact reaches ${baseUrl} itself (${profile.wire} wire), with no relay.`],
  };
}

/**
 * `KODACT_EFFORT_LEVELS` from a profile's capabilities: the levels `kodact`
 * may send a model its own table doesn't know. Nothing when the profile says
 * the endpoint ignores effort.
 */
export function effortLevelsEnvironment(caps: { effort: boolean; effortLevels: string[] }): Record<string, string> {
  const levels = caps.effort ? caps.effortLevels.filter((l) => /^(low|medium|high|xhigh|max)$/.test(l)) : [];
  return levels.length ? { KODACT_EFFORT_LEVELS: levels.join(',') } : {};
}
