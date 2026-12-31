import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { fullDatabaseFixture } from '../full-database-fixture.mjs';

// Imita, só nesta máquina, a parte do Supabase que as telas usam: login, tabelas e funções.
// Os dados passam pelas migrações, permissões e gatilhos reais. Não há arquivos, tempo real
// por WebSocket nem funções de borda; as telas caem na releitura periódica.
export const password = 'senha-ficticia';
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

  const session = (id, email, sessionId) => {
    const now = Math.floor(Date.now() / 1000);
    const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: id, email, role: 'authenticated', aud: 'authenticated', session_id: sessionId, iat: now, exp: now + 36000 })}.${part('teste')}`;
    return { access_token: token, token_type: 'bearer', expires_in: 36000, expires_at: now + 36000, refresh_token: sessionId, user: user(id, email) };
  };
  const user = (id, email) => ({ id, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}, identities: [], created_at: '2026-01-01T00:00:00Z' });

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
      body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
      const claims = JSON.parse(Buffer.from((request.headers.authorization ?? '').split('.')[1] ?? '', 'base64url').toString() || '{}');
      if (url.pathname === '/auth/v1/token') {
        const { rows: [found] } = body.refresh_token
          ? await f.db.query('select u.id,u.email,s.id as session from auth.sessions s join auth.users u on u.id=s.user_id where s.id::text=$1', [body.refresh_token])
          : await f.db.query('select id,email from auth.users where email=$1', [body.email]);
        if (!found || !body.refresh_token && body.password !== password) return send(400, { code: 'invalid_credentials', message: 'Invalid login credentials' });
        if (!found.session) {
          found.session = randomUUID();
          await f.db.query("insert into auth.sessions(id,user_id,updated_at,user_agent) values($1,$2,now(),'teste')", [found.session, found.id]);
        }
        return send(200, session(found.id, found.email, found.session));
      }
      if (url.pathname === '/auth/v1/user') return claims.sub ? send(200, user(claims.sub, claims.email)) : send(401, { code: 'no_authorization', message: 'Sem sessão' });
      if (url.pathname === '/auth/v1/logout') return send(204);
      const [, kind, name] = url.pathname.match(/^\/rest\/v1\/(rpc\/)?(\w+)$/) ?? [];
      if (!name) return send(503, { message: 'Serviço ausente no ambiente de teste' });
      const result = await f.db.transaction(async tx => {
        await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [claims.sub ?? '', JSON.stringify(claims)]);
        await tx.exec(`set local role ${claims.sub ? 'authenticated' : 'anon'}`);
        return kind ? callRoutine(tx, name, body ?? {}) : table(tx, request.method, name, url.searchParams, body, /vnd\.pgrst\.object/.test(request.headers.accept ?? ''));
      });
      if (request.method !== 'GET') calls.push({ name, user: claims.email, ok: true });
      send(200, result);
    } catch (error) {
      calls.push({ name: url.pathname, user: request.headers.authorization ? 'autenticado' : 'anônimo', ok: false, message: error.message, code: error.code });
      send(error.status ?? (error.code === '42501' ? 403 : 400), { code: error.code ?? 'TESTE', message: error.message, details: null, hint: null });
    }
  });
  // Sem tempo real: recusar o WebSocket ativa a releitura periódica das telas.
  server.on('upgrade', (_, socket) => socket.destroy());
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));

  // O teste e as telas dividem a mesma conexão; cada consulta administrativa roda isolada.
  const admin = (sql, params) => f.db.query(sql, params).then(result => result.rows);
  const stored = async key => (await admin('select value::jsonb as value from public.business_state where business_id=$1 and state_key=$2', [f.business, key]))[0]?.value ?? null;
  const as = (id, sql, params) => f.db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
    await tx.exec('set local role authenticated');
    return (await tx.query(sql, params)).rows;
  });
  const seed = async values => { for (const [key, value] of Object.entries(values)) await as(f.users.owner, 'select public.write_business_state($1,$2,$3,coalesce((select version from public.business_state where business_id=$1 and state_key=$2),0))', [f.business, key, JSON.stringify(value)]); };
  return {
    url: `http://127.0.0.1:${server.address().port}`, business: f.business, users: f.users, calls, admin, stored, as, seed,
    emails: { owner: 'clinica@example.invalid', admin: 'admin@example.invalid', dentist: 'employee@example.invalid', reception: 'reception@example.invalid' },
    close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await f.db.close(); },
  };
}
