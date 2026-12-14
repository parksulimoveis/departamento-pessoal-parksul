/**
 * DP Park Sul · Comprovantes no Google Drive + cópia do ponto para a planilha do sistema principal
 *
 * Onde fica: um projeto do Apps Script na conta do RH (não na conta de marketing).
 * Propriedades do script (Configurações do projeto > Propriedades do script):
 *   (o endereço e a chave pública do Supabase já estão no código)
 *   SUPABASE_SERVICE_KEY  chave service_role (secreta: só aqui, nunca no site)
 *   PASTA_ID              (automático) id da pasta "Sistema DP Park Sul · Departamento Pessoal"; rode criarPastas() uma vez
 *   PLANILHA_ID           (opcional) planilha onde o sistema principal lê o ponto
 *
 * Implantar > Nova implantação > App da Web: executar como "Eu", acesso "Qualquer pessoa".
 * Quem chama precisa mandar o token de login do Supabase; o script confere o token
 * e só deixa a pessoa enviar ou abrir arquivos dela (o RH pode tudo).
 */

/** Endereço e chave pública do Supabase (as mesmas do site; não são segredo). A chave secreta fica só nas Propriedades do script. */
const SUPABASE_URL_PADRAO = 'https://ewdaqsydpqmfbidlvcxe.supabase.co';
const SUPABASE_ANON_PADRAO = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV3ZGFxc3lkcHFtZmJpZGx2Y3hlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyMDM5MDEsImV4cCI6MjExMjc3OTkwMX0.azQnteCc1RK5XTEdtVvua7KFGnZKhVV2hh9zXxzaVxI';

const TIPOS = { 'application/pdf': '%PDF', 'image/png': '\u0089PNG', 'image/jpeg': 'ÿØÿ' };
const EXT = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg' };
const MAX = 10 * 1024 * 1024;
/** Pastas dentro de "Departamento Pessoal". Cada uma se divide por ano e, dentro do ano, por colaborador. */
const CATEGORIAS = ['Folha de pagamento', 'Atestados', 'Documentos assinados', 'Folha de ponto assinada'];
const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

function doGet() { return json_({ ok: true }); }

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const quem = autenticar_(req.token);
    if (req.acao === 'enviar') return json_(enviar_(req, quem));
    if (req.acao === 'ver') return json_(ver_(req, quem));
    if (req.acao === 'pdf') return json_(pdf_(req, quem));
    throw erro_('Ação desconhecida.');
  } catch (err) {
    if (!err.publico) console.error(err);
    return json_({ ok: false, erro: err.publico ? err.message : 'Não foi possível concluir. Tente de novo.' });
  }
}

/** Confere o token no Supabase e devolve {user_id, colaborador_id, nome, rh}. */
function autenticar_(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 4000) throw erro_('Faça login de novo.');
  const p = props_();
  const r = UrlFetchApp.fetch(p.SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: p.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw erro_('Sessão expirada. Faça login de novo.');
  const uid = JSON.parse(r.getContentText()).id;
  const c = rest_('colaboradores?select=id,nome,rh,ativo&user_id=eq.' + encodeURIComponent(uid))[0];
  if (!c || !c.ativo) throw erro_('Usuário sem cadastro ativo.');
  return { user_id: uid, colaborador_id: c.id, nome: c.nome, rh: !!c.rh };
}

function enviar_(req, quem) {
  const cid = String(req.colaborador_id || '');
  if (!/^[0-9a-f-]{36}$/.test(cid)) throw erro_('Colaborador inválido.');
  if (!quem.rh && cid !== quem.colaborador_id) throw erro_('Sem permissão.');
  const mime = String(req.mime || '');
  if (!TIPOS[mime]) throw erro_('Envie PDF ou foto (PNG ou JPG).');
  if (typeof req.base64 !== 'string' || !req.base64) throw erro_('Arquivo vazio.');
  const bytes = Utilities.base64Decode(req.base64);
  if (bytes.length > MAX) throw erro_('Arquivo acima de 10 MB.');
  const ini = String.fromCharCode.apply(null, bytes.slice(0, 4).map(b => b & 255));
  if (ini.indexOf(TIPOS[mime]) !== 0) throw erro_('O arquivo não é um PDF ou uma foto válida.');
  const cache = CacheService.getScriptCache(); const k = 'up_' + quem.user_id; const n = +(cache.get(k) || 0) + 1;
  if (n > 30) throw erro_('Limite de envios por hora atingido.'); cache.put(k, String(n), 3600);

  const col = rest_('colaboradores?select=nome&id=eq.' + cid)[0];
  if (!col) throw erro_('Colaborador não encontrado.');
  const cat = categoria_(req.categoria || 'Atestados');
  if (!quem.rh && cat !== 'Atestados') throw erro_('Sem permissão.');
  const ano = ano_(req.ano);
  const nome = (req.titulo ? limpar_(req.titulo) : Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd-MM-yyyy HH.mm') + ' · ' + limpar_(String(req.nome || 'arquivo').replace(/\.[^.]*$/, ''))) + ' · ' + col.nome + EXT[mime];
  const arq = pasta_(cid, col.nome, cat, ano).createFile(Utilities.newBlob(bytes, mime, nome));
  arq.setDescription('Enviado por ' + quem.nome + ' pelo app do ponto');
  return { ok: true, id: arq.getId(), nome: nome };
}

function ver_(req, quem) {
  const id = String(req.drive_id || '');
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) throw erro_('Arquivo não encontrado.');
  const q = encodeURIComponent(id);
  const a = rest_('abonos?select=colaborador_id&anexo_drive_id=eq.' + q)[0] || rest_('documentos?select=colaborador_id&drive_id=eq.' + q)[0] || rest_('folhas?select=colaborador_id&drive_id=eq.' + q)[0];
  if (!a || (!quem.rh && a.colaborador_id !== quem.colaborador_id)) throw erro_('Arquivo não encontrado.');
  const f = DriveApp.getFileById(id);
  const raiz = props_().PASTA_ID; let dentro = false; let p = f.getParents().hasNext() ? f.getParents().next() : null;
  for (let i = 0; p && i < 5 && !dentro; i++) { if (p.getId() === raiz) dentro = true; p = p.getParents().hasNext() ? p.getParents().next() : null; }
  if (!dentro) throw erro_('Arquivo não encontrado.');
  const b = f.getBlob();
  return { ok: true, mime: b.getContentType(), nome: f.getName(), base64: Utilities.base64Encode(b.getBytes()) };
}

/**
 * Sistema DP Park Sul · Departamento Pessoal / <categoria> / <ano> / <nome do colaborador>
 * Ex.: Sistema DP Park Sul · Departamento Pessoal / Folha de pagamento / 2027 / Maria Eduarda Martins Cavalcante / Holerite · Janeiro de 2027 · Maria Eduarda Martins Cavalcante.pdf
 */
function pasta_(cid, nome, cat, ano) {
  const raiz = DriveApp.getFolderById(props_().PASTA_ID);
  const pAno = filha_(filha_(raiz, cat), String(ano));
  const it = pAno.getFolders();
  while (it.hasNext()) { const f = it.next(); if (f.getDescription() === cid) { if (f.getName() !== nome) f.setName(nome); return f; } }
  const p = pAno.createFolder(nome); p.setDescription(cid); return p;
}
function filha_(pai, nome) { const it = pai.getFoldersByName(nome); return it.hasNext() ? it.next() : pai.createFolder(nome); }
function categoria_(c) { c = String(c); if (CATEGORIAS.indexOf(c) < 0) throw erro_('Pasta inválida.'); return c; }
function ano_(a) { const n = +(a || Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy')); if (!(n >= 2020 && n <= 2100)) throw erro_('Ano inválido.'); return n; }
function limpar_(t) { return String(t).replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90); }

/** Cria a pasta "Sistema DP Park Sul · Departamento Pessoal" com as pastas de cada assunto. Rode uma vez no editor. */
function criarPastas() {
  const props = PropertiesService.getScriptProperties();
  let raiz = null;
  try { raiz = props.getProperty('PASTA_ID') ? DriveApp.getFolderById(props.getProperty('PASTA_ID')) : null; } catch (x) { raiz = null; }
  if (!raiz) {
    raiz = DriveApp.createFolder('Sistema DP Park Sul · Departamento Pessoal');
    raiz.setDescription('Pasta do sistema do Departamento Pessoal (app do ponto). Os arquivos entram aqui sozinhos pelo app. Não renomeie as pastas de dentro.');
    props.setProperty('PASTA_ID', raiz.getId());
  }
  const ano = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy');
  CATEGORIAS.forEach(c => filha_(filha_(raiz, c), ano));
  Logger.log('Pronto: ' + raiz.getUrl());
}

/**
 * Transforma uma página (HTML no visual da Park Sul, montada pelo app) em PDF e guarda na pasta certa.
 * Usado para a folha de ponto assinada e para documentos assinados pelo colaborador.
 * req: {categoria, ano, mes (1-12), colaborador_id, titulo, html}
 */
function pdf_(req, quem) {
  const cid = String(req.colaborador_id || '');
  if (!/^[0-9a-f-]{36}$/.test(cid)) throw erro_('Colaborador inválido.');
  if (!quem.rh && cid !== quem.colaborador_id) throw erro_('Sem permissão.');
  const cat = categoria_(req.categoria);
  if (!quem.rh && ['Folha de ponto assinada', 'Documentos assinados'].indexOf(cat) < 0) throw erro_('Sem permissão.');
  const html = String(req.html || '');
  if (!html || html.length > 3 * 1024 * 1024) throw erro_('Documento inválido.');
  if (/<script|javascript:|<iframe|<object|<embed/i.test(html)) throw erro_('Documento inválido.');
  const col = rest_('colaboradores?select=nome&id=eq.' + cid)[0];
  if (!col) throw erro_('Colaborador não encontrado.');
  const ano = ano_(req.ano);
  if (cat === 'Folha de ponto assinada') return folhaPdf_(req, quem, cid, col, ano, html);
  const titulo = limpar_(req.titulo || cat);
  const nome = titulo + ' · ' + col.nome + '.pdf';
  const pasta = pasta_(cid, col.nome, cat, ano);
  const velho = pasta.getFilesByName(nome); while (velho.hasNext()) velho.next().setTrashed(true); // substitui a versão anterior
  const blob = Utilities.newBlob(html, 'text/html', nome).getAs('application/pdf').setName(nome);
  const arq = pasta.createFile(blob);
  arq.setDescription('Gerado pelo app do DP em ' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') + ' · ' + quem.nome);
  return { ok: true, id: arq.getId(), nome: nome };
}

/**
 * Folha de ponto assinada: é gerada uma única vez e fica travada.
 * Só gera se a folha do mês já foi assinada no banco e ainda não tem PDF guardado.
 * Nunca apaga nem troca o arquivo: se ele já existe, devolve o mesmo.
 */
function folhaPdf_(req, quem, cid, col, ano, html) {
  const mes = +req.mes;
  if (!(mes >= 1 && mes <= 12)) throw erro_('Mês inválido.');
  const ym = ano + '-' + ('0' + mes).slice(-2);
  const f = rest_('folhas?select=drive_id&colaborador_id=eq.' + cid + '&ym=eq.' + ym)[0];
  if (!f) throw erro_('A folha deste mês ainda não foi assinada.');
  if (f.drive_id) return { ok: true, id: f.drive_id, travada: true };
  const nome = 'Folha de ponto · ' + MESES[mes - 1] + ' de ' + ano + ' · ' + col.nome + '.pdf';
  const pasta = pasta_(cid, col.nome, 'Folha de ponto assinada', ano);
  const ja = pasta.getFilesByName(nome);
  let arq;
  if (ja.hasNext()) arq = ja.next();   // já gerado antes (a conexão caiu no meio): usa o mesmo, sem trocar
  else {
    arq = pasta.createFile(Utilities.newBlob(html, 'text/html', nome).getAs('application/pdf').setName(nome));
    arq.setDescription('Folha assinada · gerada pelo app do DP em ' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm') + ' · ' + quem.nome + ' · travada, não pode ser trocada');
  }
  restPatch_('folhas?colaborador_id=eq.' + cid + '&ym=eq.' + ym + '&drive_id=is.null', { drive_id: arq.getId() });
  return { ok: true, id: arq.getId(), nome: nome, travada: true };
}

/* ===================================================================
 * Cópia do ponto para a planilha do sistema principal (só leitura lá).
 * Rode instalarSincronizacao() uma vez: ela agenda a cópia a cada 15 minutos.
 * =================================================================== */
function instalarSincronizacao() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sincronizarPlanilha').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sincronizarPlanilha').timeBased().everyMinutes(15).create();
  sincronizarPlanilha();
}

function sincronizarPlanilha() {
  const id = props_().PLANILHA_ID; if (!id) return;
  const ss = SpreadsheetApp.openById(id);
  const desde = Utilities.formatDate(new Date(Date.now() - 62 * 864e5), 'America/Sao_Paulo', 'yyyy-MM-dd');
  const cols = rest_('colaboradores?select=id,nome,cargo,ativo&order=nome');
  const nome = {}; cols.forEach(c => nome[c.id] = c.nome);
  escrever_(ss, 'Ponto_Marcacoes', ['NSR', 'Colaborador', 'Data', 'Hora', 'Origem', 'Na imobiliária', 'Distância (m)', 'Avaliação', 'Registrado em'],
    rest_('marcacoes?select=nsr,colaborador_id,data,hora,origem,dentro_local,distancia_m,avaliacao,registrado_em&data=gte.' + desde + '&order=registrado_em')
      .map(m => [m.nsr, nome[m.colaborador_id], m.data, String(m.hora).slice(0, 5), m.origem, m.dentro_local === null ? '' : m.dentro_local ? 'sim' : 'não', m.distancia_m, m.avaliacao || '', m.registrado_em]));
  escrever_(ss, 'Ponto_Ajustes', ['Colaborador', 'Data', 'Marcação', 'Hora', 'Motivo', 'Status', 'Pedido em'],
    rest_('ajustes?select=colaborador_id,data,ordem,hora,motivo,status,pedido_em&data=gte.' + desde + '&order=pedido_em')
      .map(a => [nome[a.colaborador_id], a.data, a.ordem, a.hora ? String(a.hora).slice(0, 5) : '(retirar)', a.motivo, a.status, a.pedido_em]));
  escrever_(ss, 'Ponto_Abonos', ['Colaborador', 'Data', 'Início', 'Fim', 'Motivo', 'Status', 'Anexo'],
    rest_('abonos?select=colaborador_id,data,inicio,fim,motivo,status,anexo_drive_id&data=gte.' + desde + '&order=data')
      .map(a => [nome[a.colaborador_id], a.data, a.inicio ? String(a.inicio).slice(0, 5) : 'dia inteiro', a.fim ? String(a.fim).slice(0, 5) : '', a.motivo, a.status, a.anexo_drive_id ? 'https://drive.google.com/file/d/' + a.anexo_drive_id + '/view' : '']));
}

function escrever_(ss, aba, cab, linhas) {
  const sh = ss.getSheetByName(aba) || ss.insertSheet(aba);
  sh.clearContents();
  const dados = [cab].concat(linhas).map(l => l.map(v => { v = v === null || v === undefined ? '' : String(v); return /^[=+\-@]/.test(v) && !/^-?\d/.test(v) ? "'" + v : v; }));
  sh.getRange(1, 1, dados.length, cab.length).setNumberFormat('@').setValues(dados);
  sh.setFrozenRows(1);
}

/* ---------- apoio ---------- */
function rest_(caminho) {
  const p = props_();
  const r = UrlFetchApp.fetch(p.SUPABASE_URL + '/rest/v1/' + caminho, {
    headers: { apikey: p.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + p.SUPABASE_SERVICE_KEY }, muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error('Supabase ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText());
}
function restPatch_(caminho, corpo) {
  const p = props_();
  const r = UrlFetchApp.fetch(p.SUPABASE_URL + '/rest/v1/' + caminho, { method: 'patch', contentType: 'application/json', payload: JSON.stringify(corpo),
    headers: { apikey: p.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + p.SUPABASE_SERVICE_KEY, Prefer: 'return=minimal' }, muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error('Supabase ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
}
function props_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  p.SUPABASE_URL = p.SUPABASE_URL || SUPABASE_URL_PADRAO; p.SUPABASE_ANON_KEY = p.SUPABASE_ANON_KEY || SUPABASE_ANON_PADRAO;
  ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_KEY', 'PASTA_ID'].forEach(k => { if (!p[k]) throw new Error('Falta a propriedade ' + k); });
  p.SUPABASE_URL = p.SUPABASE_URL.replace(/\/+$/, '');
  return p;
}
function erro_(msg) { const e = new Error(msg); e.publico = true; return e; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Teste rápido: rode no editor para conferir as propriedades e o acesso à pasta. */
function testar() {
  const p = props_();
  Logger.log('Pasta: ' + DriveApp.getFolderById(p.PASTA_ID).getName() + ' · ' + DriveApp.getFolderById(p.PASTA_ID).getUrl());
  Logger.log('Colaboradores no Supabase: ' + rest_('colaboradores?select=id').length);
}
