// No browser credentials: Meta authenticates POSTs with HMAC over the exact bytes.
const MAX_BYTES = 1024 * 1024;
const encoder = new TextEncoder();
type Dependencies = {
  env: (name: string) => string | undefined;
  persist: (digest: string, payload: Record<string, unknown>) => Promise<void>;
};
function reply(status: number, text: string) {
  return new Response(text, {status, headers: {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store'}});
}
async function equalSecret(a: string, b: string) {
  const digest = (value: string) => crypto.subtle.digest('SHA-256', encoder.encode(value));
  const [left, right] = await Promise.all([digest(a), digest(b)]);
  const x = new Uint8Array(left), y = new Uint8Array(right);
  let difference = 0;
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ y[i];
  return difference === 0;
}
async function readBytes(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}
export function createHandler({env, persist}: Dependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'GET') {
      const expected = env('WHATSAPP_VERIFY_TOKEN');
      if (!expected) return reply(503, 'Webhook not configured');
      const params = new URL(request.url).searchParams;
      const token = params.get('hub.verify_token') ?? '';
      const challenge = params.get('hub.challenge');
      if (params.get('hub.mode') !== 'subscribe' || !challenge || challenge.length > 1024 || token.length > 1024 || !(await equalSecret(token, expected))) return reply(403, 'Forbidden');
      return reply(200, challenge);
    }
    if (request.method !== 'POST') return reply(405, 'Method not allowed');
    const secret = env('META_APP_SECRET');
    if (!secret) return reply(503, 'Webhook not configured');
    const signature = request.headers.get('x-hub-signature-256') ?? '';
    if (!/^sha256=[a-fA-F0-9]{64}$/.test(signature)) return reply(401, 'Invalid signature');
    let bytes: Uint8Array<ArrayBuffer> | null;
    try { bytes = await readBytes(request); } catch { return reply(400, 'Invalid body'); }
    if (!bytes) return reply(413, 'Payload too large');
    const supplied = Uint8Array.from(signature.slice(7).match(/../g)!, x => parseInt(x, 16));
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['verify']);
    if (!(await crypto.subtle.verify('HMAC', key, supplied, bytes))) return reply(401, 'Invalid signature');
    let payload: Record<string, unknown>;
    try { payload = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)); }
    catch { return reply(400, 'Invalid JSON'); }
    if (!payload || payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry) || !payload.entry.length) return reply(400, 'Invalid event');
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), x => x.toString(16).padStart(2, '0')).join('');
    try { await persist(digest, payload); }
    catch { return reply(503, 'Persistence unavailable'); }
    // Acknowledge only after durable storage. No secrets, phone numbers or bodies in logs.
    return reply(200, 'EVENT_RECEIVED');
  };
}
