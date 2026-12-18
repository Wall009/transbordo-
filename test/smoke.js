'use strict';
// Teste de fumaça: sobe o app contra um Postgres de teste e percorre o fluxo principal.
// Uso: DATABASE_URL=postgres://... SESSION_SECRET=... OPERADOR_PIN=... GESTAO_PIN=... node test/smoke.js
const assert = require('assert');
process.env.SESSION_SECRET ||= 'segredo-de-teste-com-mais-de-16';
process.env.OPERADOR_PIN ||= '1111';
process.env.GESTAO_PIN ||= '2222';
const { app, pool, SCHEMA } = require('../server');

(async () => {
  await pool.query('DROP TABLE IF EXISTS triagem_itens, saidas, ocorrencias, turnos, cacambas CASCADE');
  await pool.query(SCHEMA);
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (m, p, b, tok) => {
    const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: b ? JSON.stringify(b) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { s: r.status, d: ct.includes('json') ? await r.json() : await r.text() };
  };
  const ok = (name) => console.log('ok -', name);

  assert.equal((await call('GET', '/api/cacambas')).s, 401); ok('API exige login');
  assert.equal((await call('POST', '/api/login', { pin: 'errado' })).s, 401); ok('PIN errado recusado');
  const op = (await call('POST', '/api/login', { pin: '1111', nome: 'Zé' })).d;
  const gt = (await call('POST', '/api/login', { pin: '2222', nome: 'Gestora' })).d;
  assert.equal(op.role, 'operador'); assert.equal(gt.role, 'gestao'); ok('login operador e gestão');
  assert.equal((await call('GET', '/api/export/cacambas.csv', null, op.token)).s, 403); ok('operador sem exportação');

  let r = await call('POST', '/api/cacambas', { numero: 'c-0412', tipo: 'Misto', descricao: 'misturado', quantidade_kg: 3200, origem: 'Vila Verde' }, op.token);
  assert.equal(r.s, 201); const id = r.d.id;
  assert.equal((await call('POST', '/api/cacambas', { numero: 'C-0412', tipo: 'Misto', quantidade_kg: 10 }, op.token)).s, 409); ok('número duplicado recusado');
  assert.equal((await call('POST', '/api/cacambas', { numero: 'X', tipo: 'Misto', quantidade_kg: -5 }, op.token)).s, 400); ok('quantidade inválida recusada');

  r = await call('PUT', `/api/cacambas/${id}/triagem`, { itens: { papel: 820, plastico: 560, metal: 240, outras: 180, rejeito: 1100, perigoso: 90 }, perigoso_tipo: ['Embalagem contaminada'], como_triado: 'manual' }, op.token);
  assert.equal(r.s, 200); assert.equal(r.d.triado_kg, 2990);
  let c = (await call('GET', `/api/cacambas/${id}`, null, op.token)).d;
  assert.equal(c.status, 'em_triagem'); assert.equal(c.falta_kg, 210); assert.equal(c.itens.papel, 820); ok('triagem parcial: triado 2990, falta 210');

  r = await call('PUT', `/api/cacambas/${id}/triagem`, { itens: { papel: 5000 } }, op.token);
  assert.equal(r.s, 400); ok('soma acima do registrado recusada');
  r = await call('PUT', `/api/cacambas/${id}/triagem`, { itens: { perigoso: 10 }, perigoso_tipo: [] }, op.token);
  assert.equal(r.s, 400); ok('perigoso exige tipo');

  r = await call('PUT', `/api/cacambas/${id}/triagem`, { itens: { papel: 820, plastico: 560, metal: 240, outras: 180, rejeito: 1100, perigoso: 90 }, perigoso_tipo: ['Embalagem contaminada'], concluir: true }, op.token);
  assert.equal(r.s, 200);
  c = (await call('GET', `/api/cacambas/${id}`, null, op.token)).d;
  assert.equal(c.status, 'triada'); ok('triagem concluída');

  let est = (await call('GET', '/api/estoque', null, op.token)).d;
  assert.equal(est.find((e) => e.categoria === 'papel').disponivel_kg, 820); ok('estoque = triado');
  r = await call('POST', '/api/saidas', { tipo: 'reciclavel', material: 'papel', destino: 'Recicla Sul', quantidade_kg: 500 }, op.token);
  assert.equal(r.s, 201);
  r = await call('POST', '/api/saidas', { tipo: 'reciclavel', material: 'papel', destino: 'Recicla Sul', quantidade_kg: 900 }, op.token);
  assert.equal(r.s, 409); assert.equal(r.d.precisa_confirmar, true); ok('saída acima do disponível pede confirmação');
  r = await call('POST', '/api/saidas', { tipo: 'reciclavel', material: 'papel', destino: 'Recicla Sul', quantidade_kg: 900, confirmar: true }, op.token);
  assert.equal(r.s, 201);
  est = (await call('GET', '/api/estoque', null, op.token)).d;
  assert.equal(est.find((e) => e.categoria === 'papel').disponivel_kg, -580); ok('estoque desconta saídas');

  await call('POST', '/api/ocorrencias', { descricao: 'Resíduo misturado', cacamba_numero: 'c-0412' }, op.token);
  await call('PUT', '/api/turno', { funcoes: { triagem: 6, acondicionamento: 3, organizacao: 2, conferencia: 1 }, epi: { luvas: true, calcado: true } }, op.token);
  const t = (await call('GET', '/api/turno', null, op.token)).d;
  assert.equal(t.presentes, 12); ok('turno: 12 presentes');

  for (const per of ['hoje', 'semana', 'mes']) {
    const s = (await call('GET', `/api/resumo?periodo=${per}`, null, gt.token)).d;
    assert.equal(s.registrado_kg, 3200); assert.equal(s.triado_kg, 2990); assert.equal(s.falta_kg, 210);
    assert.equal(s.por_dia.length, 14); assert.equal(s.ocorrencias_abertas, 1);
  }
  ok('resumo hoje/semana/mês consistente');

  await call('POST', '/api/cacambas', { numero: '=cmd', tipo: 'Reciclável', quantidade_kg: 100 }, op.token);
  const csv = await call('GET', '/api/export/cacambas.csv', null, gt.token);
  assert.equal(csv.s, 200); assert(csv.d.includes('C-0412')); assert(csv.d.includes("\"'=CMD\"")); ok('CSV exporta e neutraliza fórmulas');

  assert.equal((await call('DELETE', `/api/cacambas/${id}`, null, op.token)).s, 403);
  assert.equal((await call('DELETE', `/api/cacambas/${id}`, null, gt.token)).s, 200); ok('exclusão só pela gestão');
  assert.equal((await call('GET', '/')).s, 200); ok('front-end servido');

  srv.close(); await pool.end();
  console.log('\nTodos os testes passaram.');
})().catch((e) => { console.error('FALHOU:', e); process.exit(1); });
