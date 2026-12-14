/**
 * DP Park Sul · Comprovantes no Google Drive + cópia do ponto para a planilha do sistema principal
 *
 * Onde fica: um projeto do Apps Script na conta do RH (não na conta de marketing).
 * Propriedades do script (Configurações do projeto > Propriedades do script):
 *   SUPABASE_URL          https://SEU-PROJETO.supabase.co
 *   SUPABASE_ANON_KEY     chave pública (anon / publishable)
 *   SUPABASE_SERVICE_KEY  chave service_role (secreta: só aqui, nunca no site)
 *   PASTA_ID              id da pasta "DP Park Sul – Comprovantes" no Drive
 *   PLANILHA_ID           (opcional) planilha onde o sistema principal lê o ponto
 *
 * Implantar > Nova implantação > App da Web: executar como "Eu", acesso "Qualquer pessoa".
 * Quem chama precisa mandar o token de login do Supabase; o script confere o token
 * e só deixa a pessoa enviar ou abrir arquivos dela (o RH pode tudo).
 */

const TIPOS = { 'application/pdf': '%PDF', 'image/png': '\u0089PNG', 'image/jpeg': 'ÿØÿ' };
const EXT = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg' };
const MAX = 10 * 1024 * 1024;

function doGet() { return json_({ ok: true }); }

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const quem = autenticar_(req.token);
    if (req.acao === 'enviar') return json_(enviar_(req, quem));
    if (req.acao === 'ver') return json_(ver_(req, quem));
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
  const nome = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd_HHmm') + '_' +
    String(req.nome || 'arquivo').replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 80) + EXT[mime];
  const arq = pasta_(cid, col.nome).createFile(Utilities.newBlob(bytes, mime, nome));
  arq.setDescription('Enviado por ' + quem.nome + ' pelo app do ponto');
  return { ok: true, id: arq.getId(), nome: nome };
}

function ver_(req, quem) {
  const id = String(req.drive_id || '');
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) throw erro_('Arquivo não encontrado.');
  const a = rest_('abonos?select=colaborador_id&anexo_drive_id=eq.' + encodeURIComponent(id))[0];
  if (!a || (!quem.rh && a.colaborador_id !== quem.colaborador_id)) throw erro_('Arquivo não encontrado.');
  const f = DriveApp.getFileById(id);
  const raiz = props_().PASTA_ID; let dentro = false; const pais = f.getParents();
  while (pais.hasNext()) { const p = pais.next(); if (p.getId() === raiz || (p.getParents().hasNext() && p.getParents().next().getId() === raiz)) dentro = true; }
  if (!dentro) throw erro_('Arquivo não encontrado.');
  const b = f.getBlob();
  return { ok: true, mime: b.getContentType(), nome: f.getName(), base64: Utilities.base64Encode(b.getBytes()) };
}

/** Pasta do colaborador dentro da pasta do RH (cria na primeira vez). */
function pasta_(cid, nome) {
  const raiz = DriveApp.getFolderById(props_().PASTA_ID);
  const it = raiz.getFoldersByName(cid);
  if (it.hasNext()) return it.next();
  const p = raiz.createFolder(cid); p.setDescription(nome); return p;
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
function props_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_KEY', 'PASTA_ID'].forEach(k => { if (!p[k]) throw new Error('Falta a propriedade ' + k); });
  p.SUPABASE_URL = p.SUPABASE_URL.replace(/\/+$/, '');
  return p;
}
function erro_(msg) { const e = new Error(msg); e.publico = true; return e; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Teste rápido: rode no editor para conferir as propriedades e o acesso à pasta. */
function testar() {
  const p = props_();
  Logger.log('Pasta: ' + DriveApp.getFolderById(p.PASTA_ID).getName());
  Logger.log('Colaboradores no Supabase: ' + rest_('colaboradores?select=id').length);
}
