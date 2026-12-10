type Dependencies = {
  env: (name: string) => string | undefined;
  authenticate: (request: Request) => Promise<boolean>;
  transport: typeof fetch;
};

// Fixed diagnostic template: never accepts an arbitrary recipient or content from a browser.
export function createEmailTestHandler({env, authenticate, transport}: Dependencies) {
  return async (request: Request): Promise<Response> => {
    const reply = (value: Record<string, unknown>, status = 200) => Response.json(value, {status, headers: {'Cache-Control': 'no-store'}});
    if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
    if (!(await authenticate(request))) return reply({error: 'unauthorized'}, 401);
    const apiKey = env('RESEND_API_KEY');
    const recipient = env('RESEND_TEST_TO')?.trim().toLowerCase();
    if (!apiKey || !recipient) return reply({error: 'email_test_not_configured'}, 503);
    if (recipient.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient)) return reply({error: 'invalid_test_recipient'}, 503);
    try {
      const response = await transport('https://api.resend.com/emails', {
        method: 'POST',
        headers: {Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': 'docclin/resend-connection-test-v1'},
        body: JSON.stringify({
          from: 'DOCCLIN Testes <onboarding@resend.dev>',
          to: [recipient],
          subject: 'DOCCLIN — teste de integração de e-mail',
          text: 'Este é um teste solicitado pela equipe Noro Code. A integração do servidor DOCCLIN com o Resend foi acionada. Este e-mail não confirma o funcionamento de cadastro, recuperação de senha ou automações: esses fluxos serão validados separadamente. Nenhum dado de paciente foi incluído.',
          html: '<h1>DOCCLIN — teste de e-mail</h1><p>Este é um teste solicitado pela equipe <strong>Noro Code</strong>.</p><p>A integração do servidor DOCCLIN com o Resend foi acionada.</p><p>Cadastro, recuperação de senha e automações serão validados separadamente. Nenhum dado de paciente foi incluído.</p>',
        }),
        signal: AbortSignal.timeout(15000),
      });
      // Do not return provider messages: they can contain recipient addresses and request data.
      if (!response.ok) {
        await response.body?.cancel();
        return reply({error: 'provider_rejected', provider_status: response.status}, 502);
      }
      const data = await response.json();
      if (typeof data?.id !== 'string' || !data.id) return reply({error: 'invalid_provider_response'}, 502);
      return reply({accepted: true, email_id: data.id});
    } catch { return reply({error: 'provider_unavailable'}, 503); }
  };
}

export async function bearerMatches(request: Request, expected: string | undefined) {
  const header = request.headers.get('authorization') ?? '';
  if (!expected || !header.startsWith('Bearer ') || header.length > 4096) return false;
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([digest(header.slice(7)), digest(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}
