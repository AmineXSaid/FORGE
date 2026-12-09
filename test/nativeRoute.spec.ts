/**
 * Phase 4: which profiles `kodact` reaches by itself (`native.ts`), the
 * environment that sends it there, and the reasons the rest keep the relay.
 */
import { describe, expect, it } from 'vitest';
import { endpointUrlOf, nativeRoute } from '../src/services/endpoints/native';
import { parseProfile } from '../src/services/endpoints/profile';

const vision = { capabilities: { vision: true } };
const profile = (doc: Record<string, unknown>) =>
  parseProfile({ name: 'p', model: 'm', ...vision, ...doc }, 'test');
const secrets = (k: string) => ({ GW: 'sk-gw-123' } as Record<string, string>)[k];

function native(doc: Record<string, unknown>, env: Record<string, string> = {}) {
  const r = nativeRoute(profile(doc), secrets, env);
  if (!r.native) throw new Error(`expected native, got: ${r.reasons.join('; ')}`);
  return r.env;
}
function reasons(doc: Record<string, unknown>, env: Record<string, string> = {}) {
  const r = nativeRoute(profile(doc), secrets, env);
  if (r.native) throw new Error('expected the relay');
  return r.reasons.join('; ');
}

describe('an OpenAI-compatible profile', () => {
  it('goes to kodact directly, with the key, the model and every other endpoint variable blanked', () => {
    const env = native({ wire: 'openai', baseUrl: 'https://gw.example.com/v1/', auth: { kind: 'bearer', value: '${secret:GW}' } });
    expect(env).toMatchObject({
      KODACT_OPENAI_BASE_URL: 'https://gw.example.com/v1',
      KODACT_OPENAI_API_KEY: 'sk-gw-123',
      KODACT_OPENAI_AUTH_HEADER: '',
      KODACT_BASE_URL: '',
      KODACT_API_KEY: '',
      KODACT_AUTH_TOKEN: '',
      KODACT_GEMINI_BASE_URL: '',
      KODACT_MODEL: 'm',
      // The relay caps every OpenAI-wire reply at the profile's limit, the default 4096 included.
      KODACT_MAX_OUTPUT_TOKENS: '4096',
    });
    expect(endpointUrlOf(env)).toBe('https://gw.example.com/v1');
  });

  it('sends a key in the header the gateway reads, and the extra headers', () => {
    const env = native({
      wire: 'openai', baseUrl: 'https://az.example.com/openai',
      auth: { kind: 'header', header: 'api-key', value: 'k1' },
      headers: { 'X-Team': 'core', 'X-Key': '${secret:GW}' },
      capabilities: { vision: true, contextWindow: 65536, maxOutputTokens: 8192 },
    });
    expect(env.KODACT_OPENAI_AUTH_HEADER).toBe('api-key');
    expect(env.KODACT_OPENAI_API_KEY).toBe('k1');
    expect(env.KODACT_CUSTOM_HEADERS).toBe('X-Team: core\nX-Key: sk-gw-123');
    expect(env.KODACT_CONTEXT_WINDOW).toBe('65536');
    expect(env.KODACT_MAX_OUTPUT_TOKENS).toBe('8192');
  });

  it('needs no key', () => {
    expect(native({ wire: 'openai', baseUrl: 'http://127.0.0.1:8000/v1' }).KODACT_OPENAI_API_KEY).toBe('');
  });

  it('accepts the default chat path and OCR turned off in place of vision', () => {
    native({ wire: 'openai', baseUrl: 'http://h/v1', chatPath: '/chat/completions', capabilities: {}, ocr: { engine: 'off' } });
  });
});

describe('a Messages API profile', () => {
  it('states the effort levels the profile declares, so kodact sends effort to a model its table lacks', () => {
    const anth = { wire: 'anthropic', baseUrl: 'https://api.example.com', auth: { kind: 'header', header: 'x-api-key', value: 'ak' } };
    expect(native({ ...anth, capabilities: { vision: true, effort: true, effortLevels: ['low', 'high', 'turbo'] } }).KODACT_EFFORT_LEVELS).toBe('low,high');
    // Not declared: blanked, so an older value never lingers.
    expect(native(anth).KODACT_EFFORT_LEVELS).toBe('');
    expect(native({ ...anth, capabilities: { vision: true, effort: false, effortLevels: ['low'] } }).KODACT_EFFORT_LEVELS).toBe('');
  });

  it('takes an x-api-key key, and a base ending in /v1 loses it (kodact adds /v1/messages)', () => {
    const env = native({ wire: 'anthropic', baseUrl: 'https://api.example.com/v1', auth: { kind: 'header', header: 'x-api-key', value: 'ak' } });
    expect(env).toMatchObject({ KODACT_BASE_URL: 'https://api.example.com', KODACT_API_KEY: 'ak', KODACT_OPENAI_BASE_URL: '' });
    expect(env.KODACT_MAX_OUTPUT_TOKENS).toBeUndefined();
  });

  it('takes a bearer token as the auth token', () => {
    expect(native({ wire: 'anthropic', baseUrl: 'https://gw', auth: { kind: 'bearer', value: 't' } }).KODACT_AUTH_TOKEN).toBe('t');
  });

  it('keeps the relay without a key, with another key header, or another version', () => {
    expect(reasons({ wire: 'anthropic', baseUrl: 'https://gw' })).toMatch(/no key/);
    expect(reasons({ wire: 'anthropic', baseUrl: 'https://gw', auth: { kind: 'header', header: 'api-key', value: 'k' } })).toMatch(/"api-key" header/);
    expect(reasons({ wire: 'anthropic', baseUrl: 'https://gw/v2', auth: { kind: 'bearer', value: 't' } })).toMatch(/ends in \/v2/);
  });
});

describe('the relay stays for what only it does', () => {
  const base = { wire: 'openai', baseUrl: 'https://gw/v1' };
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ['route: relay', { route: 'relay' }, /asks for the relay/],
    ['a transform', { wire: 'raw', transform: './t.js' }, /transform/],
    ['a token exchange', { auth: { kind: 'exchange', exchange: { url: 'https://idp' } } }, /exchange/],
    ['a helper command', { auth: { kind: 'exec', exec: { command: 'tok' } } }, /helper command/],
    ['TLS settings', { tls: { caBundle: '/ca.pem' } }, /TLS/],
    ['a proxy of its own', { proxy: { url: 'http://proxy:8080' } }, /proxy of its own/],
    ['a query string', { query: { 'api-version': '1' } }, /query string/],
    ['extraBody', { extraBody: { top_k: 5 } }, /extraBody/],
    ['a model map', { modelMap: { a: 'b' } }, /modelMap/],
    ['HTTP/2', { http2: true }, /HTTP\/2/],
    ['another chat path', { chatPath: '/v2/chat' }, /chat path/],
    ['forced tool use', { capabilities: { vision: true, forceToolUse: true } }, /forces tool use/],
    ['Anthropic caching on the OpenAI wire', { capabilities: { vision: true, promptCaching: 'anthropic' } }, /caching/],
    ['pictures to read out', { capabilities: {} }, /pictures are read out/],
    ['a key that resolves to nothing', { auth: { kind: 'bearer', value: '${secret:MISSING}' } }, /resolved to nothing/],
    ['a header that would break the list', { headers: { 'X-A': 'one\ntwo' } }, /can't be sent/],
  ];
  for (const [what, doc, why] of cases) {
    it(`for ${what}`, () => expect(reasons({ ...base, ...doc })).toMatch(why));
  }

  it('when the profile ignores the proxy variables and they are set', () => {
    const doc = { ...base, proxy: { useEnvironment: false } };
    expect(reasons(doc, { HTTPS_PROXY: 'http://corp:3128' })).toMatch(/ignores the proxy variables/);
    native(doc, {});
  });

  it('names every reason at once', () => {
    expect(reasons({ ...base, tls: { cert: 'c' }, http2: true }).split('; ')).toHaveLength(2);
  });
});

describe('the route field', () => {
  it('takes auto or relay, and nothing else', () => {
    expect(() => profile({ wire: 'openai', baseUrl: 'https://gw', route: 'native' })).toThrow(/route must be auto or relay/);
    native({ wire: 'openai', baseUrl: 'https://gw', route: 'auto' });
  });
});
