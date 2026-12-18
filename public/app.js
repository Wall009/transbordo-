'use strict';
/* Transbordo · Grupo AA Alternativa — front-end (sem build) */
const $app = document.getElementById('app');
const $toast = document.getElementById('toast');

const CAT = {
  papel: 'Papel e papelão', plastico: 'Plástico', metal: 'Metal', outras: 'Outras embalagens',
  rejeito: 'Rejeito', perigoso: 'Perigosos',
};
const RECICLAVEIS = ['papel', 'plastico', 'metal', 'outras'];
const COR = { reciclavel: '#00893B', rejeito: '#6B7A72', perigoso: '#B45309' };
const TIPOS = ['Misto', 'Reciclável', 'Com perigosos', 'Entulho / rejeito'];
const PERIGOSO_TIPOS = ['Embalagem contaminada', 'Risco de contaminação', 'Acondicionamento específico'];
const STATUS = { aberta: 'Aguardando triagem', em_triagem: 'Em triagem', triada: 'Triada' };
const FUNCOES = { triagem: 'Triagem', acondicionamento: 'Acondicionamento', organizacao: 'Organização e limpeza', conferencia: 'Conferência' };
const EPIS = { luvas: 'Luvas', calcado: 'Calçado de segurança', mascara: 'Máscara (quando necessário)', area: 'Área limpa e sinalizada' };
const EQUIPE_TOTAL = 14;

/* ---------- utilidades ---------- */
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const fmt = (n) => nf.format(n || 0);
const kgf = (n) => `${fmt(n)} kg`;
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
function parseKg(v) {
  let s = String(v == null ? '' : v).trim().replace(/\s/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : NaN;
}
const dt = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dia = (iso) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' });
let toastT;
function toast(msg, erro) {
  $toast.textContent = msg;
  $toast.className = 'on' + (erro ? ' err' : '');
  clearTimeout(toastT);
  toastT = setTimeout(() => ($toast.className = ''), 3200);
}

const sessao = {
  get() { try { return JSON.parse(localStorage.getItem('transbordo_sessao')); } catch { return null; } },
  set(s) { localStorage.setItem('transbordo_sessao', JSON.stringify(s)); },
  clear() { localStorage.removeItem('transbordo_sessao'); },
};
async function api(method, url, body) {
  const s = sessao.get();
  const r = await fetch('/api' + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: 'Bearer ' + s.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && url !== '/login') { sessao.clear(); render(); throw new Error('Sessão expirada. Entre novamente.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.erro || 'Erro ao falar com o servidor.'); e.data = data; e.status = r.status; throw e; }
  return data;
}
const ic = {
  inicio: '<svg viewBox="0 0 24 24"><path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',
  cacamba: '<svg viewBox="0 0 24 24"><path d="M3 8h18l-2 11H5z"/><path d="M3 8l2-4h14l2 4"/></svg>',
  saida: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>',
  turno: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  painel: '<svg viewBox="0 0 24 24"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/></svg>',
};

/* ---------- casca ---------- */
function casca(ativo, conteudoHtml) {
  const s = sessao.get();
  const abas = [['inicio', 'Início', ic.inicio], ['cacambas', 'Caçambas', ic.cacamba], ['saida', 'Saída', ic.saida], ['turno', 'Turno', ic.turno]];
  if (s.role === 'gestao') abas.push(['painel', 'Painel', ic.painel]);
  $app.innerHTML = `
    <header class="topo">
      <img src="logo.png" alt="Grupo AA Alternativa">
      <div class="quem"><div>${esc(s.nome || (s.role === 'gestao' ? 'Gestão' : 'Operador'))} · ${s.role === 'gestao' ? 'Gestão' : 'Operador'}</div>
      <button class="sair" id="sair">Sair</button></div>
    </header>
    <nav class="tabs" aria-label="Principal">
      ${abas.map(([k, t, i]) => `<button data-go="${k}" ${ativo === k ? 'aria-current="page"' : ''}>${i}<span>${t}</span></button>`).join('')}
    </nav>
    <main id="main">${conteudoHtml}</main>`;
  document.getElementById('sair').onclick = () => { sessao.clear(); location.hash = ''; render(); };
  $app.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { location.hash = '#/' + b.dataset.go; }));
  window.scrollTo(0, 0);
}
const carregando = '<p class="sub" style="padding:24px 0">Carregando…</p>';

/* ---------- login ---------- */
function telaLogin() {
  $app.innerHTML = `
    <div class="login">
      <img src="logo.png" alt="Grupo AA Alternativa">
      <h1>Transbordo</h1>
      <p class="sub">Controle de caçambas, triagem e saída de material</p>
      <form id="f" autocomplete="off">
        <label class="campo">Seu nome
          <input type="text" id="nome" maxlength="60" autocomplete="name" required>
        </label>
        <label class="campo">PIN de acesso
          <input type="password" id="pin" inputmode="numeric" maxlength="64" autocomplete="current-password" required>
        </label>
        <p class="erro hidden" id="erro" role="alert"></p>
        <button class="btn bloco" type="submit">Entrar</button>
      </form>
    </div>`;
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    const erro = document.getElementById('erro');
    erro.classList.add('hidden');
    try {
      const r = await api('POST', '/login', { pin: document.getElementById('pin').value, nome: document.getElementById('nome').value });
      sessao.set(r);
      location.hash = '#/inicio';
      render();
    } catch (err) { erro.textContent = err.message; erro.classList.remove('hidden'); }
  };
}

/* ---------- blocos reutilizáveis ---------- */
function pilhaCategorias(porCat, total) {
  const itens = [['reciclavel', RECICLAVEIS.reduce((a, c) => a + (porCat[c] || 0), 0), 'Recicláveis'], ['rejeito', porCat.rejeito || 0, 'Rejeito'], ['perigoso', porCat.perigoso || 0, 'Perigosos']];
  const soma = itens.reduce((a, i) => a + i[1], 0);
  const resto = Math.max(0, total - soma);
  const base = Math.max(total, soma) || 1;
  return `<div class="pilha" role="img" aria-label="Distribuição da triagem">${itens.map(([k, v]) => `<i style="width:${(v / base) * 100}%;background:${COR[k]}"></i>`).join('')}</div>
  <div class="leg">${itens.map(([k, v, l]) => `<span><b style="background:${COR[k]}"></b>${l} ${fmt(v)} kg</span>`).join('')}${resto > 0 ? `<span><b style="background:#E3E8E4"></b>Falta informar ${fmt(resto)} kg</span>` : ''}</div>`;
}
function itemCacamba(c) {
  const p = pct(c.triado_kg, c.quantidade_kg);
  return `<button class="item" data-abrir="${c.id}">
    <div class="l1"><span class="nome">${esc(c.numero)} <span class="sel ${c.status}">${STATUS[c.status]}</span></span><span class="q">${kgf(c.quantidade_kg)}</span></div>
    <div class="l2">${esc(c.tipo)}${c.origem ? ' · ' + esc(c.origem) : ''} · ${dt(c.criado_em)}</div>
    <div class="barra" aria-hidden="true"><i style="width:${Math.min(100, p)}%"></i></div>
    <div class="l2">Triado ${fmt(c.triado_kg)} de ${fmt(c.quantidade_kg)} kg (${fmt(p)}%)${c.falta_kg > 0 ? ` · falta ${fmt(c.falta_kg)} kg` : ''}</div>
  </button>`;
}
const ligaAbrir = (raiz) => raiz.querySelectorAll('[data-abrir]').forEach((b) => (b.onclick = () => (location.hash = '#/cacamba/' + b.dataset.abrir)));
function listaEstoque(est) {
  const max = Math.max(1, ...est.map((e) => Math.max(e.disponivel_kg, 0)));
  return est.map((e) => `<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;font-size:14px"><span>${CAT[e.categoria]}</span><strong style="${e.disponivel_kg < 0 ? 'color:#B42318' : ''}">${kgf(e.disponivel_kg)}</strong></div>
    <div class="barra ${e.categoria === 'perigoso' ? 'amb' : ''}"><i style="width:${Math.max(0, (e.disponivel_kg / max) * 100)}%"></i></div></div>`).join('');
}

/* ---------- Início ---------- */
async function telaInicio() {
  casca('inicio', carregando);
  const r = await api('GET', '/resumo?periodo=hoje');
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'America/Sao_Paulo' });
  document.getElementById('main').innerHTML = `
    <h1 class="titulo">Hoje</h1><p class="sub" style="margin:-8px 0 14px">${hoje.charAt(0).toUpperCase() + hoje.slice(1)}</p>
    <div class="grid kpis">
      <div class="card kpi"><div class="rot">Caçambas registradas</div><div class="val">${r.cacambas}</div><div class="det">${kgf(r.registrado_kg)}</div></div>
      <div class="card kpi verde"><div class="rot">Já triado</div><div class="val">${kgf(r.triado_kg)}</div><div class="det">${fmt(r.pct_triado)}% do registrado</div></div>
      <div class="card kpi ${r.falta_kg > 0 ? 'ambar' : ''}"><div class="rot">Falta triar</div><div class="val">${kgf(r.falta_kg)}</div><div class="det">${r.pendentes_total} caçamba(s) em aberto</div></div>
      <div class="card kpi ${r.ocorrencias_abertas ? 'ambar' : ''}"><div class="rot">Ocorrências abertas</div><div class="val">${r.ocorrencias_abertas}</div><div class="det"><a href="#/turno" style="color:inherit">Ver no turno</a></div></div>
    </div>
    <div class="card" style="margin-top:12px"><h2>Triagem de hoje</h2>${pilhaCategorias(r.por_categoria, r.registrado_kg)}</div>
    <div class="barra-acoes"><a class="btn" href="#/nova" style="text-decoration:none">+ Nova caçamba</a><a class="btn sec" href="#/saida" style="text-decoration:none">Registrar saída</a></div>
    <div class="cols dois" style="margin-top:12px">
      <div class="card"><h2>Caçambas pendentes de triagem</h2>
        ${r.pendentes.length ? `<div class="lista">${r.pendentes.map(itemCacamba).join('')}</div>` : '<p class="ok">Tudo triado. Nenhuma caçamba pendente.</p>'}
      </div>
      <div class="card"><h2>Disponível no pátio</h2>${listaEstoque(r.estoque)}<p class="sub">Triado menos o que já saiu.</p></div>
    </div>`;
  ligaAbrir(document.getElementById('main'));
}

/* ---------- Caçambas ---------- */
async function telaCacambas() {
  casca('cacambas', carregando);
  let filtro = 'pendentes';
  let q = '';
  const main = document.getElementById('main');
  main.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h1 class="titulo">Caçambas</h1><a class="btn pq" href="#/nova" style="text-decoration:none">+ Nova</a></div>
    <input type="search" id="q" placeholder="Buscar por número, origem ou descrição" aria-label="Buscar caçamba" style="margin-bottom:10px">
    <div class="seg" role="group" aria-label="Filtro" style="margin-bottom:12px">
      <button data-f="pendentes" aria-pressed="true">Pendentes</button><button data-f="" aria-pressed="false">Todas</button><button data-f="triada" aria-pressed="false">Triadas</button>
    </div>
    <div id="lista"></div>`;
  async function carregar() {
    const params = new URLSearchParams();
    if (filtro) params.set('status', filtro);
    if (q) params.set('q', q);
    const lista = await api('GET', '/cacambas?' + params);
    const el = document.getElementById('lista');
    el.innerHTML = lista.length ? `<div class="lista">${lista.map(itemCacamba).join('')}</div>` : '<p class="sub">Nenhuma caçamba encontrada.</p>';
    ligaAbrir(el);
  }
  main.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => {
    filtro = b.dataset.f;
    main.querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    carregar();
  }));
  let t;
  document.getElementById('q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value; carregar(); }, 300); };
  carregar();
}

/* ---------- Nova / editar caçamba ---------- */
async function telaFormCacamba(id) {
  casca('cacambas', carregando);
  const edit = id ? await api('GET', '/cacambas/' + id) : null;
  let tipo = edit ? edit.tipo : 'Misto';
  document.getElementById('main').innerHTML = `
    <h1 class="titulo">${edit ? 'Editar caçamba ' + esc(edit.numero) : 'Identificar caçamba'}</h1>
    <form id="f">
      <label class="campo">Nº da caçamba
        <input type="text" id="numero" maxlength="30" value="${edit ? esc(edit.numero) : ''}" ${edit ? 'readonly' : 'required'} autocapitalize="characters" style="font-size:20px;font-weight:700;min-height:52px" placeholder="Ex.: C-0412">
      </label>
      <div class="campo" id="g-tipo">Tipo de resíduo
        <div class="chips">${TIPOS.map((t) => `<button type="button" class="chip" data-tipo="${esc(t)}" aria-pressed="${t === tipo}">${t}</button>`).join('')}</div>
      </div>
      <label class="campo">Descrição do resíduo
        <input type="text" id="descricao" maxlength="300" value="${edit ? esc(edit.descricao) : ''}" placeholder="Ex.: papel, plástico e embalagens misturadas">
      </label>
      <div class="card" style="margin-bottom:12px">
        <label class="campo" style="margin:0">Quantidade da caçamba (kg)
          <input type="text" id="qtd" class="grande" inputmode="decimal" value="${edit ? fmt(edit.quantidade_kg) : ''}" required placeholder="0">
        </label>
      </div>
      <label class="campo">Origem (opcional)
        <input type="text" id="origem" maxlength="120" value="${edit ? esc(edit.origem) : ''}" placeholder="Cliente ou obra">
      </label>
      <p class="erro hidden" id="erro" role="alert"></p>
      <div class="barra-acoes">
        <button type="button" class="btn sec" id="cancelar">Cancelar</button>
        <button type="submit" class="btn" id="salvar">${edit ? 'Salvar' : 'Registrar caçamba'}</button>
      </div>
    </form>`;
  document.querySelectorAll('[data-tipo]').forEach((b) => (b.onclick = () => {
    tipo = b.dataset.tipo;
    document.querySelectorAll('[data-tipo]').forEach((x) => x.setAttribute('aria-pressed', x === b));
  }));
  document.getElementById('cancelar').onclick = () => history.back();
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    const erro = document.getElementById('erro');
    erro.classList.add('hidden');
    const q = parseKg(document.getElementById('qtd').value);
    if (!(q > 0)) { erro.textContent = 'Informe uma quantidade maior que zero.'; erro.classList.remove('hidden'); return; }
    const body = { numero: document.getElementById('numero').value, tipo, descricao: document.getElementById('descricao').value, origem: document.getElementById('origem').value, quantidade_kg: q };
    const btn = document.getElementById('salvar');
    btn.disabled = true;
    try {
      if (edit) { await api('PUT', '/cacambas/' + id, body); toast('Caçamba atualizada.'); location.hash = '#/cacamba/' + id; }
      else { const r = await api('POST', '/cacambas', body); toast('Caçamba registrada. Agora é só triar.'); location.hash = '#/cacamba/' + r.id; }
    } catch (err) { erro.textContent = err.message; erro.classList.remove('hidden'); btn.disabled = false; }
  };
}

/* ---------- Triagem da caçamba ---------- */
async function telaTriagem(id) {
  casca('cacambas', carregando);
  const c = await api('GET', '/cacambas/' + id);
  const s = sessao.get();
  const tiposPer = new Set(c.perigoso_tipo || []);
  const v = (k) => (c.itens[k] ? fmt(c.itens[k]) : '');
  const campoNum = (k) => `<label class="linha-num" for="i-${k}">${CAT[k]}<input type="text" class="num" id="i-${k}" data-cat="${k}" inputmode="decimal" value="${v(k)}" placeholder="0"></label>`;
  document.getElementById('main').innerHTML = `
    <p class="sub"><a href="#/cacambas" style="color:var(--verde-esc);font-weight:600">← Caçambas</a></p>
    <h1 class="titulo" style="margin-bottom:4px">${esc(c.numero)} <span class="sel ${c.status}">${STATUS[c.status]}</span></h1>
    <p class="sub" style="margin-bottom:12px">${esc(c.tipo)}${c.descricao ? ' · ' + esc(c.descricao) : ''}${c.origem ? ' · ' + esc(c.origem) : ''} · registrada em ${dt(c.criado_em)} por ${esc(c.criado_por)}</p>
    <div class="card" id="resumo"></div>
    <div class="cols iguais" style="margin-top:12px">
      <div>
        <div class="card"><h2 style="color:var(--verde-esc)">O que virou: recicláveis (kg)</h2>${RECICLAVEIS.map(campoNum).join('')}</div>
        <div class="card"><h2>Rejeito (kg)</h2>${campoNum('rejeito')}</div>
      </div>
      <div>
        <div class="card" style="background:var(--ambar-claro);border-color:var(--ambar-linha)"><h2 style="color:var(--ambar-esc)">Perigosos</h2>${campoNum('perigoso')}
          <div class="chips" style="margin-top:10px">${PERIGOSO_TIPOS.map((t) => `<button type="button" class="chip amb" data-per="${esc(t)}" aria-pressed="${tiposPer.has(t)}">${t}</button>`).join('')}</div>
          <p class="sub" style="margin-top:8px">Se houver perigoso, marque o tipo (só tipo e quantidade).</p>
        </div>
        <div class="card"><label class="campo" style="margin:0">Como foi triado
          <input type="text" id="como" maxlength="300" value="${esc(c.como_triado)}" placeholder="Ex.: triagem manual, 4 pessoas, cerca de 2 h"></label></div>
      </div>
    </div>
    <p class="erro hidden" id="erro" role="alert" style="margin-top:12px"></p>
    <div class="barra-acoes">
      <button class="btn sec" id="parcial">Salvar parcial</button>
      <button class="btn" id="concluir">Concluir triagem</button>
    </div>
    <div class="barra-acoes" style="margin-top:20px">
      <a class="btn sec pq" href="#/editar/${c.id}" style="text-decoration:none">Editar dados</a>
      ${s.role === 'gestao' ? '<button class="btn perigo pq" id="excluir">Excluir caçamba</button>' : ''}
    </div>`;
  const inputs = [...document.querySelectorAll('[data-cat]')];
  const valores = () => Object.fromEntries(inputs.map((i) => [i.dataset.cat, parseKg(i.value) || 0]));
  function atualizar() {
    const vs = valores();
    const soma = Object.values(vs).reduce((a, b) => a + b, 0);
    const falta = Math.round((c.quantidade_kg - soma) * 100) / 100;
    const rec = RECICLAVEIS.reduce((a, k) => a + vs[k], 0);
    document.getElementById('resumo').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap">
        <span class="sub" style="font-weight:600">Registrado na caçamba</span><span style="font-size:24px;font-weight:700">${kgf(c.quantidade_kg)}</span></div>
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-top:4px">
        <span class="sub" style="font-weight:600">Já informado na triagem</span><span style="font-size:20px;font-weight:700;color:var(--verde-esc)">${kgf(soma)} (${fmt(pct(soma, c.quantidade_kg))}%)</span></div>
      <div style="margin-top:10px">${pilhaCategorias({ ...vs, papel: vs.papel, plastico: vs.plastico, metal: vs.metal, outras: vs.outras }, c.quantidade_kg)}</div>
      ${falta < 0 ? `<div class="aviso" style="background:#FDE8E6;color:#8A1B12">A soma passa em ${fmt(-falta)} kg da quantidade registrada.</div>`
        : falta > 0 ? `<div class="aviso">Falta informar ${kgf(falta)} (${fmt(pct(falta, c.quantidade_kg))}%)</div>` : '<div class="ok">Tudo informado. Pode concluir a triagem.</div>'}`;
    return { soma, falta };
  }
  inputs.forEach((i) => i.addEventListener('input', atualizar));
  atualizar();
  document.querySelectorAll('[data-per]').forEach((b) => (b.onclick = () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true')));
  async function salvar(concluir) {
    const erro = document.getElementById('erro');
    erro.classList.add('hidden');
    const { soma, falta } = atualizar();
    if (soma > c.quantidade_kg + 0.001) { erro.textContent = 'A soma passa da quantidade registrada.'; erro.classList.remove('hidden'); return; }
    if (concluir && falta > 0 && !confirm(`Ainda faltam ${fmt(falta)} kg sem informar. Concluir mesmo assim?`)) return;
    document.querySelectorAll('.btn').forEach((b) => (b.disabled = true));
    try {
      await api('PUT', `/cacambas/${id}/triagem`, {
        itens: valores(), concluir, como_triado: document.getElementById('como').value,
        perigoso_tipo: [...document.querySelectorAll('[data-per][aria-pressed="true"]')].map((b) => b.dataset.per),
      });
      toast(concluir ? 'Triagem concluída.' : 'Triagem salva.');
      location.hash = concluir ? '#/inicio' : '#/cacamba/' + id;
      if (!concluir) render();
    } catch (err) { erro.textContent = err.message; erro.classList.remove('hidden'); document.querySelectorAll('.btn').forEach((b) => (b.disabled = false)); }
  }
  document.getElementById('parcial').onclick = () => salvar(false);
  document.getElementById('concluir').onclick = () => salvar(true);
  const ex = document.getElementById('excluir');
  if (ex) ex.onclick = async () => {
    if (!confirm(`Excluir a caçamba ${c.numero} e toda a triagem dela? Isso não pode ser desfeito.`)) return;
    await api('DELETE', '/cacambas/' + id); toast('Caçamba excluída.'); location.hash = '#/cacambas';
  };
}

/* ---------- Saída ---------- */
async function telaSaida() {
  casca('saida', carregando);
  const [est, hist] = await Promise.all([api('GET', '/estoque'), api('GET', '/saidas?periodo=semana')]);
  let tipo = 'reciclavel';
  let material = 'papel';
  const main = document.getElementById('main');
  const s = sessao.get();
  main.innerHTML = `
    <h1 class="titulo">Registrar saída</h1>
    <div class="cols dois">
    <form id="f" class="card">
      <div class="seg" role="group" aria-label="Tipo de saída" style="margin-bottom:14px">
        <button type="button" data-t="reciclavel" aria-pressed="true">Reciclável</button><button type="button" data-t="rejeito" aria-pressed="false">Rejeito</button><button type="button" data-t="perigoso" aria-pressed="false">Perigoso</button>
      </div>
      <label class="campo" id="g-mat">Material
        <select id="material">${RECICLAVEIS.map((k) => `<option value="${k}">${CAT[k]}</option>`).join('')}</select>
      </label>
      <div class="card" style="background:var(--fundo);margin-bottom:12px;display:flex;justify-content:space-between;font-size:14px"><span>Disponível no pátio</span><strong id="disp">—</strong></div>
      <label class="campo">Destino
        <input type="text" id="destino" maxlength="120" required placeholder="Comprador, aterro ou empresa">
      </label>
      <label class="campo">Placa do veículo (opcional)
        <input type="text" id="placa" maxlength="12" autocapitalize="characters" placeholder="ABC-1D23">
      </label>
      <label class="campo">Quantidade que saiu (kg)
        <input type="text" id="qtd" class="grande" inputmode="decimal" required placeholder="0">
      </label>
      <p class="sub">Sem valores por enquanto: só destino e quantidade.</p>
      <p class="erro hidden" id="erro" role="alert"></p>
      <button class="btn bloco" id="salvar" type="submit" style="margin-top:8px">Registrar saída</button>
    </form>
    <div>
      <div class="card"><h2>Disponível no pátio</h2>${listaEstoque(est)}</div>
      <div class="card"><h2>Saídas dos últimos 7 dias</h2>
        ${hist.length ? `<div class="lista">${hist.slice(0, 20).map((h) => `<div class="item" style="cursor:default"><div class="l1"><span class="nome">${h.tipo === 'reciclavel' ? CAT[h.material] : CAT[h.tipo]}</span><span class="q">${kgf(h.quantidade_kg)}</span></div>
          <div class="l2">${esc(h.destino)}${h.placa ? ' · ' + esc(h.placa) : ''} · ${dt(h.criado_em)}</div>
          ${s.role === 'gestao' ? `<button class="chip" style="margin-top:6px;min-height:36px;padding:6px 12px" data-del="${h.id}">Excluir</button>` : ''}</div>`).join('')}</div>` : '<p class="sub">Nenhuma saída registrada.</p>'}
      </div>
    </div></div>`;
  const cat = () => (tipo === 'reciclavel' ? material : tipo);
  const mostrarDisp = () => { document.getElementById('disp').textContent = kgf(est.find((e) => e.categoria === cat()).disponivel_kg); };
  main.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => {
    tipo = b.dataset.t;
    main.querySelectorAll('[data-t]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    document.getElementById('g-mat').classList.toggle('hidden', tipo !== 'reciclavel');
    mostrarDisp();
  }));
  document.getElementById('material').onchange = (e) => { material = e.target.value; mostrarDisp(); };
  mostrarDisp();
  main.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Excluir esta saída?')) return;
    await api('DELETE', '/saidas/' + b.dataset.del); toast('Saída excluída.'); telaSaida();
  }));
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    const erro = document.getElementById('erro');
    erro.classList.add('hidden');
    const q = parseKg(document.getElementById('qtd').value);
    if (!(q > 0)) { erro.textContent = 'Informe uma quantidade maior que zero.'; erro.classList.remove('hidden'); return; }
    const body = { tipo, material: tipo === 'reciclavel' ? material : undefined, destino: document.getElementById('destino').value, placa: document.getElementById('placa').value, quantidade_kg: q };
    const btn = document.getElementById('salvar');
    btn.disabled = true;
    try {
      try { await api('POST', '/saidas', body); }
      catch (err) {
        if (err.status === 409 && err.data && err.data.precisa_confirmar) {
          if (!confirm(`${err.message}\nRegistrar mesmo assim?`)) { btn.disabled = false; return; }
          await api('POST', '/saidas', { ...body, confirmar: true });
        } else throw err;
      }
      toast('Saída registrada.'); telaSaida();
    } catch (err) { erro.textContent = err.message; erro.classList.remove('hidden'); btn.disabled = false; }
  };
}

/* ---------- Turno, EPI e ocorrências ---------- */
async function telaTurno() {
  casca('turno', carregando);
  const [t, oc] = await Promise.all([api('GET', '/turno'), api('GET', '/ocorrencias')]);
  const main = document.getElementById('main');
  const abertas = oc.filter((o) => o.status === 'aberta').length;
  main.innerHTML = `
    <h1 class="titulo">Turno de hoje</h1>
    <div class="cols iguais">
    <div>
      <div class="card"><h2>Equipe presente: <span id="pres">0</span> de ${EQUIPE_TOTAL}</h2>
        ${Object.entries(FUNCOES).map(([k, l]) => `<label class="linha-num" for="f-${k}">${l}<input type="text" class="num" id="f-${k}" data-fn="${k}" inputmode="numeric" value="${(t.funcoes && t.funcoes[k]) || ''}" placeholder="0"></label>`).join('')}
      </div>
      <div class="card"><h2>Checklist de EPI e segurança</h2>
        ${Object.entries(EPIS).map(([k, l]) => `<label class="linha-num" style="justify-content:flex-start;gap:12px;min-height:48px"><input type="checkbox" data-epi="${k}" ${t.epi && t.epi[k] ? 'checked' : ''} style="width:22px;height:22px;accent-color:#00893B">${l}</label>`).join('')}
      </div>
      <button class="btn bloco" id="salvar" style="margin-top:12px">Salvar turno</button>
    </div>
    <div class="card"><h2>Ocorrências e pendências ${abertas ? `<span class="sub">(${abertas} aberta${abertas > 1 ? 's' : ''})</span>` : ''}</h2>
      <form id="fo" style="margin-bottom:12px">
        <label class="campo">Descreva a ocorrência
          <input type="text" id="odesc" maxlength="300" placeholder="Ex.: resíduo misturado, espera de retirada" required></label>
        <label class="campo">Nº da caçamba (opcional)
          <input type="text" id="onum" maxlength="30" autocapitalize="characters" placeholder="C-0412"></label>
        <button class="btn sec bloco" type="submit">Nova ocorrência</button>
      </form>
      ${oc.length ? oc.map((o) => `<div class="oc ${o.status}"><div><strong>${esc(o.descricao)}</strong><div class="sub">${o.cacamba_numero ? 'Caçamba ' + esc(o.cacamba_numero) + ' · ' : ''}${dt(o.criado_em)} · ${o.status === 'aberta' ? 'aberta' : 'resolvida'}</div></div>
        ${o.status === 'aberta' ? `<button class="btn pq sec" data-res="${o.id}">Resolver</button>` : ''}</div>`).join('') : '<p class="sub">Nenhuma ocorrência.</p>'}
    </div></div>`;
  const somar = () => { document.getElementById('pres').textContent = [...main.querySelectorAll('[data-fn]')].reduce((a, i) => a + (parseInt(i.value, 10) || 0), 0); };
  main.querySelectorAll('[data-fn]').forEach((i) => i.addEventListener('input', somar));
  somar();
  document.getElementById('salvar').onclick = async () => {
    try {
      await api('PUT', '/turno', {
        funcoes: Object.fromEntries([...main.querySelectorAll('[data-fn]')].map((i) => [i.dataset.fn, parseInt(i.value, 10) || 0])),
        epi: Object.fromEntries([...main.querySelectorAll('[data-epi]')].map((i) => [i.dataset.epi, i.checked])),
      });
      toast('Turno salvo.');
    } catch (e) { toast(e.message, true); }
  };
  document.getElementById('fo').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('POST', '/ocorrencias', { descricao: document.getElementById('odesc').value, cacamba_numero: document.getElementById('onum').value }); toast('Ocorrência registrada.'); telaTurno(); }
    catch (err) { toast(err.message, true); }
  };
  main.querySelectorAll('[data-res]').forEach((b) => (b.onclick = async () => { await api('PATCH', `/ocorrencias/${b.dataset.res}/resolver`); toast('Ocorrência resolvida.'); telaTurno(); }));
}

/* ---------- Painel da gestão ---------- */
async function telaPainel(periodo = 'mes') {
  casca('painel', carregando);
  const [r, lista, saidas, oc] = await Promise.all([
    api('GET', '/resumo?periodo=' + periodo),
    api('GET', '/cacambas?periodo=' + periodo),
    api('GET', '/saidas?periodo=' + periodo),
    api('GET', '/ocorrencias?status=abertas'),
  ]);
  const recTri = RECICLAVEIS.reduce((a, k) => a + r.por_categoria[k], 0);
  const triadoTot = recTri + r.por_categoria.rejeito + r.por_categoria.perigoso;
  const maxDia = Math.max(1, ...r.por_dia.map((d) => Math.max(d.registrado, d.triado)));
  const saidaTot = (r.saidas.reciclavel || 0) + (r.saidas.rejeito || 0) + (r.saidas.perigoso || 0);
  const e = r.turno.epi || {};
  const epiOk = Object.keys(EPIS).filter((k) => e[k]).length;
  document.getElementById('main').innerHTML = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px">
      <h1 class="titulo" style="margin:0">Painel da gestão</h1>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <div class="seg" role="group" aria-label="Período" style="min-width:240px">${[['hoje', 'Hoje'], ['semana', '7 dias'], ['mes', 'Mês']].map(([k, l]) => `<button data-p="${k}" aria-pressed="${k === periodo}">${l}</button>`).join('')}</div>
        <button class="btn sec pq" id="csv">Exportar CSV</button>
      </div>
    </div>
    <div class="grid kpis">
      <div class="card kpi"><div class="rot">Registrado</div><div class="val">${kgf(r.registrado_kg)}</div><div class="det">${r.cacambas} caçamba(s)</div></div>
      <div class="card kpi verde"><div class="rot">Triado</div><div class="val">${kgf(r.triado_kg)}</div><div class="det">${fmt(r.pct_triado)}% do registrado</div></div>
      <div class="card kpi ${r.falta_kg > 0 ? 'ambar' : ''}"><div class="rot">Falta triar</div><div class="val">${kgf(r.falta_kg)}</div><div class="det">${r.pendentes_total} caçamba(s) em aberto (todas as datas)</div></div>
      <div class="card kpi"><div class="rot">Saiu do pátio</div><div class="val">${kgf(saidaTot)}</div><div class="det">Recicláveis ${fmt(r.saidas.reciclavel || 0)} · Rejeito ${fmt(r.saidas.rejeito || 0)} · Perigosos ${fmt(r.saidas.perigoso || 0)}</div></div>
    </div>
    <div class="cols dois" style="margin-top:12px">
      <div class="card"><h2>Para onde foi o resíduo triado</h2>${triadoTot ? pilhaCategorias(r.por_categoria, r.registrado_kg) : '<p class="sub">Sem triagem no período.</p>'}
        <div class="rolagem" style="margin-top:10px"><table class="t"><thead><tr><th>Categoria</th><th class="n">Triado (kg)</th><th class="n">% do triado</th></tr></thead><tbody>
          ${Object.keys(CAT).map((k) => `<tr><td>${CAT[k]}</td><td class="n">${fmt(r.por_categoria[k])}</td><td class="n">${fmt(pct(r.por_categoria[k], triadoTot))}%</td></tr>`).join('')}
        </tbody></table></div>
      </div>
      <div class="card"><h2>Disponível no pátio (geral)</h2>${listaEstoque(r.estoque)}</div>
    </div>
    <div class="card" style="margin-top:12px"><h2>Registrado x triado, últimos 14 dias</h2>
      <div class="dia" role="img" aria-label="Gráfico de barras por dia">${r.por_dia.map((d) => `<div title="${dia(d.dia)}: registrado ${fmt(d.registrado)} kg, triado ${fmt(d.triado)} kg"><span class="b"><i style="height:${(d.registrado / maxDia) * 100}%;background:#9AA8A0"></i><i style="height:${(d.triado / maxDia) * 100}%;background:#00893B"></i></span><small>${dia(d.dia).slice(0, 2)}</small></div>`).join('')}</div>
      <div class="leg"><span><b style="background:#9AA8A0"></b>Registrado</span><span><b style="background:#00893B"></b>Triado</span></div>
    </div>
    <div class="cols dois" style="margin-top:12px">
      <div class="card"><h2>Caçambas do período</h2>
        ${lista.length ? `<div class="rolagem"><table class="t"><thead><tr><th>Caçamba</th><th>Resíduo</th><th>Origem</th><th class="n">Registrado</th><th class="n">Triado</th><th class="n">Falta</th><th>Situação</th></tr></thead><tbody>
          ${lista.map((c) => `<tr><td><a href="#/cacamba/${c.id}" style="color:var(--verde-esc);font-weight:700">${esc(c.numero)}</a><div class="sub">${dia(c.criado_em)}</div></td><td>${esc(c.tipo)}</td><td>${esc(c.origem) || '—'}</td><td class="n">${fmt(c.quantidade_kg)}</td><td class="n">${fmt(c.triado_kg)}</td><td class="n">${fmt(c.falta_kg)}</td><td><span class="sel ${c.status}">${STATUS[c.status]}</span></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="sub">Nenhuma caçamba no período.</p>'}
      </div>
      <div>
        <div class="card"><h2>Ocorrências abertas (${oc.length})</h2>${oc.length ? oc.slice(0, 6).map((o) => `<div class="oc"><div><strong>${esc(o.descricao)}</strong><div class="sub">${o.cacamba_numero ? 'Caçamba ' + esc(o.cacamba_numero) + ' · ' : ''}${dt(o.criado_em)}</div></div></div>`).join('') : '<p class="ok">Nenhuma ocorrência aberta.</p>'}</div>
        <div class="card"><h2>Equipe e segurança hoje</h2><p>${r.turno.presentes} de ${EQUIPE_TOTAL} presentes · EPI: ${epiOk} de 4 itens conferidos</p></div>
        <div class="card"><h2>Últimas saídas</h2>${saidas.length ? saidas.slice(0, 6).map((h) => `<div class="linha-num"><span>${h.tipo === 'reciclavel' ? CAT[h.material] : CAT[h.tipo]}<span class="sub"> · ${esc(h.destino)}</span></span><strong>${kgf(h.quantidade_kg)}</strong></div>`).join('') : '<p class="sub">Sem saídas no período.</p>'}</div>
      </div>
    </div>`;
  document.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => telaPainel(b.dataset.p)));
  document.getElementById('csv').onclick = async () => {
    try {
      const resp = await fetch('/api/export/cacambas.csv', { headers: { Authorization: 'Bearer ' + sessao.get().token } });
      if (!resp.ok) throw new Error('Não foi possível exportar.');
      const url = URL.createObjectURL(await resp.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: 'transbordo-cacambas.csv' });
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch (err) { toast(err.message, true); }
  };
  ligaAbrir(document.getElementById('main'));
  document.querySelectorAll('#main a[href^="#/cacamba/"]').forEach(() => {});
}

/* ---------- rotas ---------- */
async function render() {
  const s = sessao.get();
  if (!s) return telaLogin();
  const [, rota, arg] = (location.hash || '#/inicio').split('/');
  try {
    if (rota === 'cacambas') await telaCacambas();
    else if (rota === 'nova') await telaFormCacamba();
    else if (rota === 'editar') await telaFormCacamba(parseInt(arg, 10));
    else if (rota === 'cacamba') await telaTriagem(parseInt(arg, 10));
    else if (rota === 'saida') await telaSaida();
    else if (rota === 'turno') await telaTurno();
    else if (rota === 'painel' && s.role === 'gestao') await telaPainel();
    else await telaInicio();
  } catch (e) {
    if (sessao.get()) { const m = document.getElementById('main'); if (m) m.innerHTML = `<p class="erro">${esc(e.message)}</p><button class="btn sec" onclick="location.reload()">Tentar de novo</button>`; }
  }
}
window.addEventListener('hashchange', render);
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
