'use strict';
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { Pool, types } = require('pg');

types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v))); // numeric -> number
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10))); // bigint -> number

const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET || '';
const PINS = { operador: process.env.OPERADOR_PIN || '', gestao: process.env.GESTAO_PIN || '' };
const TZ = 'America/Sao_Paulo';
const RECICLAVEIS = ['papel', 'plastico', 'metal', 'outras'];
const CATEGORIAS = [...RECICLAVEIS, 'rejeito', 'perigoso'];
const TIPOS_RESIDUO = ['Misto', 'Reciclável', 'Com perigosos', 'Entulho / rejeito'];
const FUNCOES = ['triagem', 'acondicionamento', 'organizacao', 'conferencia'];
const EPIS = ['luvas', 'calcado', 'mascara', 'area'];

if (!SECRET || SECRET.length < 16) {
  console.error('Defina SESSION_SECRET (mínimo 16 caracteres).');
  process.exit(1);
}
if (!PINS.operador || !PINS.gestao) {
  console.error('Defina OPERADOR_PIN e GESTAO_PIN.');
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cacambas (
  id SERIAL PRIMARY KEY,
  numero TEXT NOT NULL UNIQUE,
  tipo TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  origem TEXT NOT NULL DEFAULT '',
  quantidade_kg NUMERIC(12,2) NOT NULL CHECK (quantidade_kg > 0),
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','em_triagem','triada')),
  como_triado TEXT NOT NULL DEFAULT '',
  perigoso_tipo TEXT[] NOT NULL DEFAULT '{}',
  criado_por TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  triada_em TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS triagem_itens (
  cacamba_id INT NOT NULL REFERENCES cacambas(id) ON DELETE CASCADE,
  categoria TEXT NOT NULL,
  quantidade_kg NUMERIC(12,2) NOT NULL CHECK (quantidade_kg >= 0),
  PRIMARY KEY (cacamba_id, categoria)
);
CREATE TABLE IF NOT EXISTS saidas (
  id SERIAL PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('reciclavel','rejeito','perigoso')),
  material TEXT,
  destino TEXT NOT NULL,
  placa TEXT NOT NULL DEFAULT '',
  quantidade_kg NUMERIC(12,2) NOT NULL CHECK (quantidade_kg > 0),
  criado_por TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ocorrencias (
  id SERIAL PRIMARY KEY,
  descricao TEXT NOT NULL,
  cacamba_numero TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','resolvida')),
  criado_por TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolvida_em TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS turnos (
  data DATE PRIMARY KEY,
  presentes INT NOT NULL DEFAULT 0,
  funcoes JSONB NOT NULL DEFAULT '{}',
  epi JSONB NOT NULL DEFAULT '{}',
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cacambas_criado ON cacambas (criado_em);
CREATE INDEX IF NOT EXISTS idx_saidas_criado ON saidas (criado_em);
`;

/* ---------- auth (PIN -> token assinado) ---------- */
const b64 = (b) => Buffer.from(b).toString('base64url');
function sign(payload) {
  const body = b64(JSON.stringify(payload));
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function verify(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const exp = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(exp);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}
const safeEq = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

const tentativas = new Map(); // ip -> {n, ate}
function limitaLogin(req, res, next) {
  const ip = req.ip;
  const t = tentativas.get(ip);
  if (t && t.n >= 8 && t.ate > Date.now()) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde alguns minutos.' });
  next();
}

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const p = verify(h.startsWith('Bearer ') ? h.slice(7) : '');
  if (!p) return res.status(401).json({ erro: 'Sessão expirada. Entre novamente.' });
  req.user = p;
  next();
}
const soGestao = (req, res, next) =>
  req.user.role === 'gestao' ? next() : res.status(403).json({ erro: 'Apenas a gestão pode fazer isso.' });

/* ---------- helpers ---------- */
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  if (e.status) return res.status(e.status).json({ erro: e.message });
  if (e.code === '23505') return res.status(409).json({ erro: 'Já existe um registro com esse número.' });
  console.error(e);
  res.status(500).json({ erro: 'Erro interno.' });
});
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const txt = (v, max = 200) => String(v == null ? '' : v).trim().slice(0, max);
function kg(v, { allowZero = false } = {}) {
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 1e8 || (!allowZero && n <= 0)) throw bad('Quantidade inválida.');
  return Math.round(n * 100) / 100;
}
const DIA = `(c.criado_em AT TIME ZONE '${TZ}')::date`;

function periodo(p) {
  const hoje = `(now() AT TIME ZONE '${TZ}')::date`;
  if (p === 'semana') return `>= ${hoje} - 6`;
  if (p === 'mes') return `>= date_trunc('month', now() AT TIME ZONE '${TZ}')::date`;
  return `= ${hoje}`;
}

const SEL_CACAMBA = `
  SELECT c.*, COALESCE(t.triado,0)::float8 AS triado_kg,
         GREATEST(c.quantidade_kg - COALESCE(t.triado,0),0)::float8 AS falta_kg
  FROM cacambas c
  LEFT JOIN (SELECT cacamba_id, SUM(quantidade_kg) triado FROM triagem_itens GROUP BY cacamba_id) t ON t.cacamba_id = c.id`;

/* ---------- app ---------- */
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.post('/api/login', limitaLogin, (req, res) => {
  const pin = txt(req.body.pin, 64);
  const nome = txt(req.body.nome, 60);
  const role = safeEq(pin, PINS.gestao) ? 'gestao' : safeEq(pin, PINS.operador) ? 'operador' : null;
  if (!role) {
    const t = tentativas.get(req.ip) || { n: 0, ate: 0 };
    t.n += 1;
    t.ate = Date.now() + 5 * 60 * 1000;
    tentativas.set(req.ip, t);
    return res.status(401).json({ erro: 'PIN incorreto.' });
  }
  tentativas.delete(req.ip);
  const token = sign({ role, nome, exp: Date.now() + 12 * 3600 * 1000 });
  res.json({ token, role, nome });
});

app.use('/api', auth);

/* caçambas */
app.get('/api/cacambas', wrap(async (req, res) => {
  const w = [];
  const v = [];
  if (req.query.status === 'pendentes') w.push(`c.status <> 'triada'`);
  else if (['aberta', 'em_triagem', 'triada'].includes(req.query.status)) { v.push(req.query.status); w.push(`c.status = $${v.length}`); }
  if (req.query.q) { v.push(`%${txt(req.query.q, 40)}%`); w.push(`(c.numero ILIKE $${v.length} OR c.origem ILIKE $${v.length} OR c.descricao ILIKE $${v.length})`); }
  if (req.query.periodo) w.push(`${DIA} ${periodo(req.query.periodo)}`);
  const sql = `${SEL_CACAMBA} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY c.criado_em DESC LIMIT 300`;
  res.json((await pool.query(sql, v)).rows);
}));

app.post('/api/cacambas', wrap(async (req, res) => {
  const numero = txt(req.body.numero, 30).toUpperCase();
  if (!numero) throw bad('Informe o número da caçamba.');
  const tipo = TIPOS_RESIDUO.includes(req.body.tipo) ? req.body.tipo : null;
  if (!tipo) throw bad('Escolha o tipo de resíduo.');
  const q = kg(req.body.quantidade_kg);
  const r = await pool.query(
    `INSERT INTO cacambas (numero,tipo,descricao,origem,quantidade_kg,criado_por) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [numero, tipo, txt(req.body.descricao, 300), txt(req.body.origem, 120), q, req.user.nome || req.user.role]
  );
  res.status(201).json({ id: r.rows[0].id });
}));

app.get('/api/cacambas/:id', wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const c = (await pool.query(`${SEL_CACAMBA} WHERE c.id = $1`, [id])).rows[0];
  if (!c) return res.status(404).json({ erro: 'Caçamba não encontrada.' });
  const itens = (await pool.query('SELECT categoria, quantidade_kg FROM triagem_itens WHERE cacamba_id = $1', [id])).rows;
  c.itens = Object.fromEntries(itens.map((i) => [i.categoria, i.quantidade_kg]));
  res.json(c);
}));

app.put('/api/cacambas/:id', wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const tipo = TIPOS_RESIDUO.includes(req.body.tipo) ? req.body.tipo : null;
  if (!tipo) throw bad('Escolha o tipo de resíduo.');
  const q = kg(req.body.quantidade_kg);
  const triado = (await pool.query('SELECT COALESCE(SUM(quantidade_kg),0) s FROM triagem_itens WHERE cacamba_id=$1', [id])).rows[0].s;
  if (q < triado) throw bad(`A quantidade não pode ser menor que o já triado (${triado} kg).`);
  const r = await pool.query(
    `UPDATE cacambas SET tipo=$2, descricao=$3, origem=$4, quantidade_kg=$5 WHERE id=$1`,
    [id, tipo, txt(req.body.descricao, 300), txt(req.body.origem, 120), q]
  );
  if (!r.rowCount) return res.status(404).json({ erro: 'Caçamba não encontrada.' });
  res.json({ ok: true });
}));

app.delete('/api/cacambas/:id', soGestao, wrap(async (req, res) => {
  await pool.query('DELETE FROM cacambas WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
}));

app.put('/api/cacambas/:id/triagem', wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const itensIn = req.body.itens || {};
  const itens = {};
  let soma = 0;
  for (const cat of CATEGORIAS) {
    const val = itensIn[cat] === '' || itensIn[cat] == null ? 0 : kg(itensIn[cat], { allowZero: true });
    itens[cat] = val;
    soma += val;
  }
  soma = Math.round(soma * 100) / 100;
  const perigosoTipos = (Array.isArray(req.body.perigoso_tipo) ? req.body.perigoso_tipo : []).map((t) => txt(t, 60)).slice(0, 6);
  const concluir = !!req.body.concluir;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const c = (await client.query('SELECT quantidade_kg FROM cacambas WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!c) { await client.query('ROLLBACK'); return res.status(404).json({ erro: 'Caçamba não encontrada.' }); }
    if (soma > c.quantidade_kg + 0.001) throw bad(`A soma triada (${soma} kg) passa da quantidade registrada (${c.quantidade_kg} kg).`);
    if (concluir && soma <= 0) throw bad('Informe ao menos uma quantidade antes de concluir.');
    if (itens.perigoso > 0 && !perigosoTipos.length) throw bad('Informe o tipo do resíduo perigoso.');
    for (const cat of CATEGORIAS) {
      await client.query(
        `INSERT INTO triagem_itens (cacamba_id,categoria,quantidade_kg) VALUES ($1,$2,$3)
         ON CONFLICT (cacamba_id,categoria) DO UPDATE SET quantidade_kg = EXCLUDED.quantidade_kg`,
        [id, cat, itens[cat]]
      );
    }
    await client.query(
      `UPDATE cacambas SET status=$2, como_triado=$3, perigoso_tipo=$4, triada_em = CASE WHEN $5 THEN now() ELSE NULL END WHERE id=$1`,
      [id, concluir ? 'triada' : soma > 0 ? 'em_triagem' : 'aberta', txt(req.body.como_triado, 300), perigosoTipos, concluir]
    );
    await client.query('COMMIT');
    res.json({ ok: true, triado_kg: soma });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}));

/* estoque = triado (recicláveis/rejeito/perigoso) - saídas */
async function estoque() {
  const triado = (await pool.query('SELECT categoria, SUM(quantidade_kg)::float8 kg FROM triagem_itens GROUP BY categoria')).rows;
  const saido = (await pool.query(
    `SELECT CASE WHEN tipo='reciclavel' THEN material ELSE tipo END AS categoria, SUM(quantidade_kg)::float8 kg FROM saidas GROUP BY 1`
  )).rows;
  const t = Object.fromEntries(triado.map((r) => [r.categoria, r.kg]));
  const s = Object.fromEntries(saido.map((r) => [r.categoria, r.kg]));
  return CATEGORIAS.map((c) => ({
    categoria: c,
    triado_kg: t[c] || 0,
    saido_kg: s[c] || 0,
    disponivel_kg: Math.round(((t[c] || 0) - (s[c] || 0)) * 100) / 100,
  }));
}
app.get('/api/estoque', wrap(async (req, res) => res.json(await estoque())));

/* saídas */
app.get('/api/saidas', wrap(async (req, res) => {
  const p = req.query.periodo ? `WHERE (criado_em AT TIME ZONE '${TZ}')::date ${periodo(req.query.periodo)}` : '';
  res.json((await pool.query(`SELECT * FROM saidas ${p} ORDER BY criado_em DESC LIMIT 200`)).rows);
}));
app.post('/api/saidas', wrap(async (req, res) => {
  const tipo = ['reciclavel', 'rejeito', 'perigoso'].includes(req.body.tipo) ? req.body.tipo : null;
  if (!tipo) throw bad('Escolha o tipo de saída.');
  let material = null;
  if (tipo === 'reciclavel') {
    material = RECICLAVEIS.includes(req.body.material) ? req.body.material : null;
    if (!material) throw bad('Escolha o material.');
  }
  const destino = txt(req.body.destino, 120);
  if (!destino) throw bad('Informe o destino.');
  const q = kg(req.body.quantidade_kg);
  const cat = tipo === 'reciclavel' ? material : tipo;
  const disp = (await estoque()).find((e) => e.categoria === cat).disponivel_kg;
  if (q > disp + 0.001 && req.body.confirmar !== true) {
    return res.status(409).json({ erro: `Quantidade maior que o disponível no pátio (${disp} kg).`, disponivel_kg: disp, precisa_confirmar: true });
  }
  await pool.query(
    'INSERT INTO saidas (tipo,material,destino,placa,quantidade_kg,criado_por) VALUES ($1,$2,$3,$4,$5,$6)',
    [tipo, material, destino, txt(req.body.placa, 12).toUpperCase(), q, req.user.nome || req.user.role]
  );
  res.status(201).json({ ok: true });
}));
app.delete('/api/saidas/:id', soGestao, wrap(async (req, res) => {
  await pool.query('DELETE FROM saidas WHERE id=$1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
}));

/* ocorrências */
app.get('/api/ocorrencias', wrap(async (req, res) => {
  const w = req.query.status === 'abertas' ? `WHERE status='aberta'` : '';
  res.json((await pool.query(`SELECT * FROM ocorrencias ${w} ORDER BY (status='aberta') DESC, criado_em DESC LIMIT 100`)).rows);
}));
app.post('/api/ocorrencias', wrap(async (req, res) => {
  const d = txt(req.body.descricao, 300);
  if (!d) throw bad('Descreva a ocorrência.');
  await pool.query('INSERT INTO ocorrencias (descricao,cacamba_numero,criado_por) VALUES ($1,$2,$3)', [
    d, txt(req.body.cacamba_numero, 30).toUpperCase(), req.user.nome || req.user.role,
  ]);
  res.status(201).json({ ok: true });
}));
app.patch('/api/ocorrencias/:id/resolver', wrap(async (req, res) => {
  await pool.query(`UPDATE ocorrencias SET status='resolvida', resolvida_em=now() WHERE id=$1`, [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
}));

/* turno */
const hojeSQL = `(now() AT TIME ZONE '${TZ}')::date`;
app.get('/api/turno', wrap(async (req, res) => {
  const r = (await pool.query(`SELECT * FROM turnos WHERE data = ${hojeSQL}`)).rows[0];
  res.json(r || { presentes: 0, funcoes: {}, epi: {} });
}));
app.put('/api/turno', wrap(async (req, res) => {
  const funcoes = {};
  let presentes = 0;
  for (const f of FUNCOES) {
    const n = Math.max(0, Math.min(99, parseInt((req.body.funcoes || {})[f], 10) || 0));
    funcoes[f] = n;
    presentes += n;
  }
  const epi = {};
  for (const e of EPIS) epi[e] = !!(req.body.epi || {})[e];
  await pool.query(
    `INSERT INTO turnos (data,presentes,funcoes,epi) VALUES (${hojeSQL},$1,$2,$3)
     ON CONFLICT (data) DO UPDATE SET presentes=$1, funcoes=$2, epi=$3, atualizado_em=now()`,
    [presentes, funcoes, epi]
  );
  res.json({ ok: true, presentes });
}));

/* resumo (início e painel) */
app.get('/api/resumo', wrap(async (req, res) => {
  const per = ['hoje', 'semana', 'mes'].includes(req.query.periodo) ? req.query.periodo : 'hoje';
  const cond = `${DIA} ${periodo(per)}`;
  const tot = (await pool.query(
    `SELECT COUNT(*)::int n, COALESCE(SUM(c.quantidade_kg),0)::float8 registrado,
            COALESCE(SUM(t.triado),0)::float8 triado,
            COUNT(*) FILTER (WHERE c.status <> 'triada')::int pendentes
     FROM cacambas c LEFT JOIN (SELECT cacamba_id, SUM(quantidade_kg) triado FROM triagem_itens GROUP BY cacamba_id) t ON t.cacamba_id=c.id
     WHERE ${cond}`
  )).rows[0];
  const cats = (await pool.query(
    `SELECT i.categoria, SUM(i.quantidade_kg)::float8 kg FROM triagem_itens i JOIN cacambas c ON c.id=i.cacamba_id WHERE ${cond} GROUP BY i.categoria`
  )).rows;
  const porCategoria = Object.fromEntries(CATEGORIAS.map((c) => [c, 0]));
  cats.forEach((r) => { porCategoria[r.categoria] = r.kg; });
  const saidas = (await pool.query(
    `SELECT tipo, COALESCE(SUM(quantidade_kg),0)::float8 kg FROM saidas WHERE (criado_em AT TIME ZONE '${TZ}')::date ${periodo(per)} GROUP BY tipo`
  )).rows;
  const dias = (await pool.query(
    `SELECT d::date AS dia,
            COALESCE((SELECT SUM(c.quantidade_kg) FROM cacambas c WHERE ${DIA} = d::date),0)::float8 AS registrado,
            COALESCE((SELECT SUM(i.quantidade_kg) FROM triagem_itens i JOIN cacambas c ON c.id=i.cacamba_id WHERE ${DIA} = d::date),0)::float8 AS triado
     FROM generate_series((now() AT TIME ZONE '${TZ}')::date - 13, (now() AT TIME ZONE '${TZ}')::date, interval '1 day') d ORDER BY d`
  )).rows;
  const oc = (await pool.query(`SELECT COUNT(*)::int n FROM ocorrencias WHERE status='aberta'`)).rows[0].n;
  const turno = (await pool.query(`SELECT presentes, epi FROM turnos WHERE data=${hojeSQL}`)).rows[0] || { presentes: 0, epi: {} };
  const pendentes = (await pool.query(`${SEL_CACAMBA} WHERE c.status <> 'triada' ORDER BY c.criado_em ASC LIMIT 50`)).rows;
  res.json({
    periodo: per,
    cacambas: tot.n,
    registrado_kg: tot.registrado,
    triado_kg: tot.triado,
    falta_kg: Math.max(0, Math.round((tot.registrado - tot.triado) * 100) / 100),
    pct_triado: tot.registrado ? Math.round((tot.triado / tot.registrado) * 1000) / 10 : 0,
    pendentes_total: pendentes.length,
    por_categoria: porCategoria,
    saidas: Object.fromEntries(saidas.map((s) => [s.tipo, s.kg])),
    estoque: await estoque(),
    por_dia: dias,
    ocorrencias_abertas: oc,
    turno,
    pendentes,
  });
}));

/* exportação CSV (gestão) */
app.get('/api/export/cacambas.csv', soGestao, wrap(async (req, res) => {
  const rows = (await pool.query(`${SEL_CACAMBA} ORDER BY c.criado_em DESC`)).rows;
  const itens = (await pool.query('SELECT cacamba_id, categoria, quantidade_kg FROM triagem_itens')).rows;
  const map = {};
  itens.forEach((i) => { (map[i.cacamba_id] ||= {})[i.categoria] = i.quantidade_kg; });
  const esc = (v) => {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // evita fórmula em planilha
    return `"${s.replace(/"/g, '""')}"`;
  };
  const head = ['Caçamba', 'Data', 'Tipo', 'Descrição', 'Origem', 'Registrado (kg)', 'Triado (kg)', 'Falta (kg)', 'Papel', 'Plástico', 'Metal', 'Outras', 'Rejeito', 'Perigoso', 'Situação', 'Como foi triado'];
  const lines = [head.map(esc).join(';')];
  for (const c of rows) {
    const m = map[c.id] || {};
    lines.push([
      c.numero, new Date(c.criado_em).toLocaleDateString('pt-BR', { timeZone: TZ }), c.tipo, c.descricao, c.origem,
      c.quantidade_kg, c.triado_kg, c.falta_kg, m.papel || 0, m.plastico || 0, m.metal || 0, m.outras || 0, m.rejeito || 0, m.perigoso || 0,
      c.status, c.como_triado,
    ].map(esc).join(';'));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="transbordo-cacambas.csv"');
  res.send('\uFEFF' + lines.join('\r\n'));
}));

app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0, etag: true }));

async function main() {
  for (let i = 0; i < 20; i++) {
    try { await pool.query(SCHEMA); break; } catch (e) {
      if (i === 19) throw e;
      console.log('Aguardando o banco...', e.code || e.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  app.listen(PORT, () => console.log(`Transbordo rodando na porta ${PORT}`));
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { app, pool, SCHEMA };
