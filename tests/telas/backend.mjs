import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fullDatabaseFixture } from '../full-database-fixture.mjs';
import { edgeFunction } from './funcoes.mjs';

// Imita, só nesta máquina, a parte do Supabase que as telas usam: login, tabelas e funções.
// Os dados passam pelas migrações, permissões e gatilhos reais. Não há arquivos nem
// tempo real por WebSocket; as telas caem na releitura periódica. Os e-mails usam os modelos reais e
// ficam em `sent`, sem sair desta máquina.
export const password = 'senha-ficticia';
const serviceKey = 'chave-de-servico-ficticia', publicKey = 'sb_publishable_teste';
const quote = name => `"${name.replaceAll('"', '""')}"`;
const operators = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };

function condition(column, expression, params) {
  const [, negated, operator, raw] = expression.match(/^(not\.)?([a-z]+)\.([\s\S]*)$/) ?? [];
  const value = raw?.replace(/^"([\s\S]*)"$/, '$1');
  let sql;
  if (operator === 'is' && ['null', 'true', 'false'].includes(value)) sql = `${quote(column)} is ${value}`;
  else if (operator === 'in') {
    const list = raw.slice(1, -1).match(/"(?:[^"\\]|\\.)*"|[^,]+/g) ?? [];
    sql = `${quote(column)}::text = any($${params.push(list.map(item => item.replace(/^"([\s\S]*)"$/, '$1')))}::text[])`;
  } else if (operators[operator]) sql = `${quote(column)} ${operators[operator]} $${params.push(value)}`;
  else throw new Error(`Filtro não suportado no ambiente de teste: ${expression}`);
  return negated ? `not (${sql})` : sql;
}

function split(text) {
  const parts = []; let depth = 0, quoted = false, start = 0;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === '(') depth++;
    else if (!quoted && char === ')') depth--;
    if (i === text.length || !quoted && !depth && char === ',') { parts.push(text.slice(start, i)); start = i + 1; }
  }
  return parts;
}
function group(kind, text, params) {
  return '(' + split(text.slice(1, -1)).map(part => {
    const nested = part.match(/^(and|or)(\([\s\S]*\))$/);
    if (nested) return group(nested[1], nested[2], params);
    const dot = part.indexOf('.');
    return condition(part.slice(0, dot), part.slice(dot + 1), params);
  }).join(` ${kind} `) + ')';
}

export async function startBackend({ port = 0, plan } = {}) {
  const f = await fullDatabaseFixture({ plan });
  await f.db.exec('reset role;reset request.jwt.claim.sub;');
  const routines = (await f.db.query(`select p.oid,p.proname,p.proretset,p.pronargdefaults::int defaults,coalesce(p.proargnames[1:p.pronargs],'{}') names,
    array(select format_type(t,null) from unnest(p.proargtypes) t) types,p.prorettype='void'::regtype as empty,p.proretset or t.typtype='c' as rowset
    from pg_proc p join pg_type t on t.oid=p.prorettype where p.pronamespace='public'::regnamespace`)).rows;
  const calls = [];

  const callRoutine = (tx, name, args) => {
    const keys = Object.keys(args);
    const routine = routines.find(item => item.proname === name && keys.every(key => item.names.includes(key))
      && item.names.slice(0, item.names.length - item.defaults).every(key => keys.includes(key)));
    if (!routine) throw Object.assign(new Error(`Função ${name}(${keys}) não encontrada`), { code: 'PGRST202' });
    const params = [];
    const list = keys.map(key => {
      const type = routine.types[routine.names.indexOf(key)], value = args[key];
      if (value === null) params.push(null);
      else if (/^jsonb?$/.test(type)) return `${quote(key)}=>$${params.push(JSON.stringify(value))}::text::${type}`;
      else params.push(value);
      return `${quote(key)}=>$${params.length}::${type}`;
    }).join(',');
    const call = `public.${quote(name)}(${list})`;
    return tx.query(routine.proretset ? `select coalesce(json_agg(r),'[]') as body from ${call} r` : `select to_jsonb(${call}) as body`, params)
      .then(result => routine.empty ? null : result.rows[0].body);
  };

  const table = async (tx, method, name, query, body, single) => {
    const params = [], where = [];
    let order = '', limit = '', select = '*';
    for (const [key, value] of query) {
      if (key === 'select') select = value;
      else if (key === 'order') order = ' order by ' + value.split(',').map(item => { const [column, direction] = item.split('.'); return quote(column) + (direction === 'desc' ? ' desc' : ''); }).join(',');
      else if (key === 'limit' || key === 'offset') limit += ` ${key} ${Number(value)}`;
      else if (key === 'columns' || key === 'on_conflict') continue;
      else if (key === 'or') where.push(group('or', value, params));
      else where.push(condition(key, value, params));
    }
    const columns = split(select.replace(/\s/g, '')).map(item => {
      const nested = item.match(/^(\w+)\(([\w,]+)\)$/);
      if (!nested) return item === '*' ? 't.*' : 't.' + quote(item);
      if (nested[1] !== 'businesses') throw new Error(`Relação não suportada no ambiente de teste: ${item}`);
      return `(select json_build_object(${nested[2].split(',').map(column => `'${column}',b.${quote(column)}`).join(',')}) from public.businesses b where b.id=t.business_id) as businesses`;
    }).join(',');
    const filter = where.length ? ' where ' + where.join(' and ') : '';
    const target = `public.${quote(name)}`;
    let rows;
    if (method === 'GET') ({ rows } = await tx.query(`select row_to_json(x) as row from (select ${columns} from ${target} t${filter}${order}${limit}) x`, params));
    else if (method === 'DELETE') ({ rows } = await tx.query(`with t as (delete from ${target}${filter} returning *) select row_to_json(x) as row from (select ${columns} from t) x`, params));
    else {
      const items = Array.isArray(body) ? body : [body], fields = Object.keys(items[0]).map(quote).join(',');
      const source = `json_populate_recordset(null::${target},$${params.push(JSON.stringify(items))}::text::json)`;
      const change = method === 'POST' ? `insert into ${target}(${fields}) select ${fields} from ${source} returning *`
        : `update ${target} set (${fields})=(select ${fields} from ${source})${filter} returning *`;
      ({ rows } = await tx.query(`with t as (${change}) select row_to_json(x) as row from (select ${columns} from t) x`, params));
    }
    const result = rows.map(item => item.row);
    if (!single) return result;
    if (result.length !== 1) throw Object.assign(new Error('Cannot coerce the result to a single JSON object'), { code: 'PGRST116', status: 406 });
    return result[0];
  };

  const session = (row, sessionId) => {
    const now = Math.floor(Date.now() / 1000);
    const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: row.id, email: row.email, role: 'authenticated', aud: 'authenticated', session_id: sessionId, iat: now, exp: now + 36000 })}.${part('teste')}`;
    return { access_token: token, token_type: 'bearer', expires_in: 36000, expires_at: now + 36000, refresh_token: sessionId, user: user(row) };
  };
  const user = row => ({ id: row.id, aud: 'authenticated', role: 'authenticated', email: row.email, new_email: row.new_email, email_confirmed_at: row.email_confirmed_at, app_metadata: {}, user_metadata: row.raw_user_meta_data ?? {}, identities: [{ id: row.id, provider: 'email' }], created_at: '2026-01-01T00:00:00Z' });
  const find = async (column, value) => (await f.db.query(`select id,email,raw_user_meta_data,email_confirmed_at from auth.users where ${column}::text=lower($1)`, [value ?? ''])).rows[0];
  const passwords = new Map(), links = new Map(), sent = [];
  const newSession = async (row, id = randomUUID()) => {
    await f.db.query("insert into auth.sessions(id,user_id,updated_at,user_agent) values($1,$2,now(),'teste')", [id, row.id]);
    return session(row, id);
  };
  const templates = { invite: 'invite', signup: 'confirmation', recovery: 'recovery', email_change: 'email_change', magiclink: 'magic_link' };
  const mail = (type, row, redirect, to = row.email, change) => {
    const token = randomUUID();
    links.set(token, { type, id: row.id, change, to });
    const link = `${endpoint()}/auth/v1/verify?token=${token}&type=${type}&redirect_to=${encodeURIComponent(redirect ?? '')}`;
    const html = readFileSync(new URL(`../../supabase/templates/${templates[type]}.html`, import.meta.url), 'utf8').replaceAll('{{ .ConfirmationURL }}', link);
    if (html.includes('{{')) throw new Error('Campo sem valor no modelo de e-mail');
    sent.push({ type, to, link, html });
  };
  // Mesma ordem do serviço real: o link vale uma vez, confirma o e-mail e abre uma sessão.
  const auth = async (request, url, path, body, claims, service) => {
    const redirect = url.searchParams.get('redirect_to');
    const fail = (status, code) => { throw Object.assign(new Error(code), { status, code }); };
    if (path === 'token') {
      const { rows: [open] } = await f.db.query('select id,user_id from auth.sessions where id::text=$1', [body.refresh_token ?? '']);
      const row = body.refresh_token ? open && await find('id', open.user_id) : await find('email', body.email);
      if (!row || !body.refresh_token && body.password !== (passwords.get(row.id) ?? password)) fail(400, 'invalid_credentials');
      if (!row.email_confirmed_at) fail(400, 'email_not_confirmed');
      return open ? session(row, open.id) : newSession(row);
    }
    if (path === 'user' && !claims.sub) fail(401, 'no_authorization');
    if (path === 'user' && request.method === 'PUT') {
      const row = await find('id', claims.sub), current = passwords.get(row.id) ?? password;
      if (body.password) {
        if (body.current_password !== undefined && body.current_password !== current) fail(400, 'current_password_mismatch');
        if (passwords.has(row.id) && body.password === current) fail(422, 'same_password');
        passwords.set(row.id, body.password);
        await f.db.query("update auth.users set encrypted_password='teste' where id=$1", [row.id]);
      }
      if (body.email) {
        if (await find('email', body.email)) fail(422, 'email_exists');
        const change = { email: body.email, pending: new Set([row.email, body.email]) };
        for (const to of change.pending) mail('email_change', row, redirect, to, change);
        return user({ ...row, new_email: body.email });
      }
      if (body.data) {
        await f.db.query("update auth.users set raw_user_meta_data=coalesce(raw_user_meta_data,'{}')||$2::jsonb where id=$1", [row.id, body.data]);
        return user(await find('id', row.id));
      }
      return user(row);
    }
    if (path === 'user') return user(await find('id', claims.sub));
    if (path === 'signup') {
      const existing = await find('email', body.email);
      if (existing?.email_confirmed_at) return { ...user(existing), id: randomUUID(), identities: [] };
      const row = existing ?? { id: randomUUID(), email: body.email.toLowerCase(), raw_user_meta_data: body.data };
      if (!existing) await f.db.query("insert into auth.users(id,email,encrypted_password,raw_user_meta_data) values($1,$2,'teste',$3)", [row.id, row.email, body.data ?? {}]);
      passwords.set(row.id, body.password);
      mail('signup', row, redirect);
      return user(row);
    }
    if (path === 'recover') { const row = await find('email', body.email); if (row) mail('recovery', row, redirect); return {}; }
    if (path === 'otp') { const row = await find('email', body.email); if (!row) fail(422, 'otp_disabled'); mail('magiclink', row, redirect); return {}; }
    if (path.startsWith('admin/users/') && request.method === 'DELETE') {
      if (!service || !body?.should_soft_delete) fail(403, 'not_admin');
      const id = path.slice('admin/users/'.length);
      await f.db.query("update auth.users set email=md5(email),encrypted_password='',raw_user_meta_data='{}',deleted_at=now() where id=$1", [id]);
      await f.db.query('delete from auth.sessions where user_id=$1', [id]);
      return {};
    }
    if (path === 'invite') {
      if (!service) fail(403, 'not_admin');
      const existing = await find('email', body.email);
      if (existing?.email_confirmed_at) fail(422, 'email_exists');
      const row = existing ?? { id: randomUUID(), email: body.email, raw_user_meta_data: body.data };
      if (!existing) await f.db.query("insert into auth.users(id,email,encrypted_password,raw_user_meta_data,invited_at) values($1,$2,'',$3,now())", [row.id, row.email, body.data ?? {}]);
      mail('invite', row, redirect);
      return user(row);
    }
    if (path === 'logout') { if (claims.session_id) await f.db.query('delete from auth.sessions where id=$1', [claims.session_id]); return {}; }
    fail(503, 'servico_ausente');
  };
  // Google, Microsoft e Apple: `providers` diz quais estão ligados e com qual conta a pessoa volta (null = cancelou).
  const providers = {};
  const authorize = async url => {
    const id = url.searchParams.get('provider'), target = url.searchParams.get('redirect_to'), account = providers[id];
    if (account === undefined) throw Object.assign(new Error('Unsupported provider: provider is not enabled'), { status: 400, code: 'validation_failed' });
    if (!account) return `${target}?error=access_denied&error_description=cancelado#error=access_denied&error_description=cancelado`;
    const data = { full_name: account.name, email: account.email };
    await f.db.query(`insert into auth.users(id,email,encrypted_password,raw_user_meta_data) select $1,$2,'',$3 where not exists(select from auth.users where email=$2)`, [randomUUID(), account.email, data]);
    await f.db.query('update auth.users set email_confirmed_at=coalesce(email_confirmed_at,now()),raw_user_meta_data=coalesce(raw_user_meta_data,\'{}\')||$2::jsonb where email=$1', [account.email, data]);
    const row = await find('email', account.email);
    await f.db.query('insert into auth.identities values($1,$2) on conflict do nothing', [row.id, id]);
    const opened = await newSession(row);
    return `${target}#access_token=${opened.access_token}&expires_at=${opened.expires_at}&expires_in=36000&provider_token=ficticio&refresh_token=${opened.refresh_token}&token_type=bearer`;
  };
  const verify = async url => {
    const target = url.searchParams.get('redirect_to'), link = links.get(url.searchParams.get('token'));
    links.delete(url.searchParams.get('token'));
    if (!link) return `${target}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`;
    if (link.change) {
      link.change.pending.delete(link.to);
      if (link.change.pending.size) return `${target}#message=Confirmation+link+accepted.+Please+proceed+to+confirm+link+sent+to+the+other+email`;
      await f.db.query('update auth.users set email=$2 where id=$1', [link.id, link.change.email]);
    }
    await f.db.query('update auth.users set email_confirmed_at=coalesce(email_confirmed_at,now()) where id=$1', [link.id]);
    const opened = await newSession(await find('id', link.id));
    return `${target}#access_token=${opened.access_token}&expires_at=${opened.expires_at}&expires_in=36000&refresh_token=${opened.refresh_token}&token_type=bearer&type=${link.type}`;
  };

  const files = new Map();
  const asPerson = (claims, service, action) => f.db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [claims.sub ?? '', JSON.stringify(claims)]);
    await tx.exec(`set local role ${service ? 'service_role' : claims.sub ? 'authenticated' : 'anon'}`);
    return action(tx);
  });
  const server = http.createServer(async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' });
      response.end(body === undefined ? '' : JSON.stringify(body));
    };
    if (request.method === 'OPTIONS') return send(200);
    const url = new URL(request.url, 'http://127.0.0.1');
    let body;
    try {
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      const file = url.pathname.startsWith('/storage/v1/object/app-files/');
      body = !chunks.length ? undefined : file ? Buffer.concat(chunks) : JSON.parse(Buffer.concat(chunks).toString());
      const bearer = (request.headers.authorization ?? '').replace('Bearer ', ''), service = bearer === serviceKey;
      const claims = service ? {} : JSON.parse(Buffer.from(bearer.split('.')[1] ?? '', 'base64url').toString() || '{}');
      if (url.pathname === '/auth/v1/verify') { response.writeHead(303, { location: await verify(url) }); return response.end(); }
      if (url.pathname === '/auth/v1/authorize') { response.writeHead(302, { location: await authorize(url) }); return response.end(); }
      if (url.pathname === '/auth/v1/settings') return send(200, { external: { email: true, ...Object.fromEntries(['google', 'azure', 'apple'].map(id => [id, id in providers])) } });
      if (url.pathname.startsWith('/auth/v1/')) {
        const result = await auth(request, url, url.pathname.slice(9), body, claims, service);
        return send(200, result);
      }
      const edge = { '/functions/v1/invite-member': functions.invite, '/functions/v1/privacy-request': functions.privacy, '/functions/v1/weekly-digest': functions.digest }[url.pathname];
      if (edge) {
        const reply = await edge(new Request(url, { method: 'POST', headers: { authorization: request.headers.authorization ?? '', origin: request.headers.origin ?? '', 'content-type': 'application/json' }, body: JSON.stringify(body) }));
        const text = await reply.text();
        return send(reply.status, text ? JSON.parse(text) : undefined);
      }
      if (file) {
        const path = decodeURIComponent(url.pathname.slice('/storage/v1/object/app-files/'.length));
        const rows = await asPerson(claims, service, tx => request.method === 'POST'
          ? tx.query("insert into storage.objects(bucket_id,name,metadata) values('app-files',$1,$2)", [path, { size: body.length }]).then(() => [path])
          : tx.query("select name from storage.objects where bucket_id='app-files' and name=$1", [path]).then(result => result.rows));
        if (!rows.length) return send(404, { statusCode: '404', error: 'not_found', message: 'Object not found' });
        if (request.method === 'POST') { files.set(path, { body, type: request.headers['content-type'] }); return send(200, { Key: `app-files/${path}`, Id: path }); }
        response.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': files.get(path).type });
        return response.end(request.method === 'HEAD' ? undefined : files.get(path).body);
      }
      const [, kind, name] = url.pathname.match(/^\/rest\/v1\/(rpc\/)?(\w+)$/) ?? [];
      if (!name) return send(503, { message: 'Serviço ausente no ambiente de teste' });
      const result = await asPerson(claims, service, tx => {
        return kind ? callRoutine(tx, name, body ?? {}) : table(tx, request.method, name, url.searchParams, body, /vnd\.pgrst\.object/.test(request.headers.accept ?? ''));
      });
      if (request.method !== 'GET') calls.push({ name, user: claims.email, ok: true });
      send(200, result);
    } catch (error) {
      if (error.code === '23505' && url.pathname.startsWith('/storage/')) return send(400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
      calls.push({ name: url.pathname, user: request.headers.authorization ? 'autenticado' : 'anônimo', ok: false, message: error.message, code: error.code });
      send(error.status ?? (error.code === '42501' ? 403 : 400), { code: error.code ?? 'TESTE', error_code: error.code, message: error.message, details: null, hint: null });
    }
  });
  // Sem tempo real: recusar o WebSocket ativa a releitura periódica das telas.
  server.on('upgrade', (_, socket) => socket.destroy());
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));

  const endpoint = () => `http://127.0.0.1:${server.address().port}`;
  const env = { SUPABASE_URL: endpoint(), SUPABASE_ANON_KEY: publicKey, SUPABASE_SERVICE_ROLE_KEY: serviceKey, RESEND_API_KEY: 'chave-ficticia' };
  const service = (name, args) => f.db.transaction(async tx => { await tx.exec('set local role service_role'); return callRoutine(tx, name, args); });
  const functions = { env, service, invite: await edgeFunction('invite-member', env), ...Object.fromEntries(await Promise.all([['digest', 'weekly-digest'], ['pilot', 'pilot-invite'], ['privacy', 'privacy-request']].map(async ([type, name]) => [type, await edgeFunction(name, env, async (url, options) => {
    if (url !== 'https://api.resend.com/emails') throw new Error('Destino inesperado');
    const message = JSON.parse(options.body);
    sent.push({ type, to: message.to[0], subject: message.subject, html: message.html, headers: message.headers, replyTo: message.reply_to, key: options.headers['Idempotency-Key'] });
    return Response.json({ id: 'ficticio' }, { status: functions.resendStatus ?? 200 });
  })]))) };

  // O teste e as telas dividem a mesma conexão; cada consulta administrativa roda isolada.
  const admin = (sql, params) => f.db.query(sql, params).then(result => result.rows);
  const stored = async key => (await admin('select value::jsonb as value from public.business_state where business_id=$1 and state_key=$2', [f.business, key]))[0]?.value ?? null;
  const as = (id, sql, params) => f.db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
    await tx.exec('set local role authenticated');
    return (await tx.query(sql, params)).rows;
  });
  const seed = async values => { for (const [key, value] of Object.entries(values)) await as(f.users.owner, 'select public.write_business_state($1,$2,$3,coalesce((select version from public.business_state where business_id=$1 and state_key=$2),0))', [f.business, key, JSON.stringify(value)]); };
  return { providers,
    url: endpoint(), sent, functions, business: f.business, users: f.users, calls, admin, stored, as, seed,
    emails: { owner: 'clinica@example.invalid', admin: 'admin@example.invalid', dentist: 'employee@example.invalid', reception: 'reception@example.invalid' },
    close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await f.db.close(); },
  };
}
