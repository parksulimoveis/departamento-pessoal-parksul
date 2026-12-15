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
    if (req.acao === 'sso') return json_(sso_(req));
    const quem = autenticar_(req.token);
    if (req.acao === 'enviar') return json_(enviar_(req, quem));
    if (req.acao === 'ver') return json_(ver_(req, quem));
    if (req.acao === 'pdf') return json_(pdf_(req, quem));
    if (req.acao === 'resumo') return json_(resumo_(req, quem));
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

/* ===================================================================
 * Resumo do dia por e-mail
 * Quando a pessoa bate o 4º ponto do dia, ela recebe um e-mail com os horários,
 * o saldo do dia e o banco de horas acumulado. Um e-mail por pessoa por dia.
 * O app avisa na hora; o gatilho de 10 em 10 minutos cobre quem ficou sem internet.
 * Para ligar: rode instalarResumoDiario() uma vez e autorize o envio de e-mail.
 * Para ver um exemplo na sua caixa: rode enviarResumoTeste().
 * =================================================================== */
const APP_URL = 'https://parksulimoveis.github.io/departamento-pessoal-parksul/app/';

function resumo_(req, quem) {
  return { ok: true, enviado: enviarResumo_(quem.colaborador_id, PontoCalc.hojeSP()) };
}

function instalarResumoDiario() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'enviarResumosPendentes').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('enviarResumosPendentes').timeBased().everyMinutes(10).create();
  console.log('Resumo diário ligado. E-mails restantes hoje: ' + MailApp.getRemainingDailyQuota());
}

function enviarResumosPendentes() {
  const hoje = PontoCalc.hojeSP();
  const conta = {};
  rest_('marcacoes?select=colaborador_id&data=eq.' + hoje).forEach(m => { conta[m.colaborador_id] = (conta[m.colaborador_id] || 0) + 1; });
  Object.keys(conta).filter(c => conta[c] >= 4).forEach(c => { try { enviarResumo_(c, hoje); } catch (e) { console.error(e); } });
  // limpa os registros de envio com mais de 10 dias
  const props = PropertiesService.getScriptProperties(); const limite = PontoCalc.addDia(hoje, -10);
  props.getKeys().filter(k => k.indexOf('resumo:') === 0 && k.slice(-10) < limite).forEach(k => props.deleteProperty(k));
}

function enviarResumo_(cid, ds) {
  if (!/^[0-9a-f-]{36}$/.test(String(cid))) return false;
  const props = PropertiesService.getScriptProperties(); const chave = 'resumo:' + cid + ':' + ds;
  if (props.getProperty(chave)) return false;
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (props.getProperty(chave)) return false;
    const ctx = ctxResumo_(cid, ds); const colab = ctx.colaboradores[0];
    if (!colab || !colab.ativo || !colab.email || colab.bate_ponto === false) return false;
    const d = PontoCalc.calcDia(ctx, colab, ds, ds);
    if (d.m.filter(Boolean).length < 4) return false;
    const banco = PontoCalc.bancoAte(ctx, colab, ds, ds);
    MailApp.sendEmail({ to: colab.email, name: 'Park Sul Imóveis · DP', subject: 'Park Sul Imóveis · Seus pontos de hoje (' + ds.slice(8) + '/' + ds.slice(5, 7) + ')', htmlBody: emailResumo_(colab, ds, d, banco) });
    props.setProperty(chave, new Date().toISOString());
    return true;
  } finally { lock.releaseLock(); }
}

function ctxResumo_(cid, ds) {
  const cfg = rest_('config?select=*&id=eq.1')[0] || {};
  const desde = cfg.inicio_banco || '2026-12-04';
  const f = '&colaborador_id=eq.' + cid + '&data=gte.' + desde + '&data=lte.' + ds;
  return {
    config: cfg,
    colaboradores: rest_('colaboradores?select=*&id=eq.' + cid),
    jornadas: rest_('jornadas?select=*'),
    feriados: rest_('feriados?select=*'),
    marcacoes: rest_('marcacoes?select=*' + f + '&order=registrado_em'),
    ajustes: rest_('ajustes?select=*' + f),
    abonos: rest_('abonos?select=*' + f),
    folgas: rest_('autorizacoes_folga?select=*' + f)
  };
}

function escH_(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function emailResumo_(colab, ds, d, banco) {
  const P = PontoCalc;
  const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const cor = v => v > 0 ? '#1F7A4D' : v < 0 ? '#B4441C' : '#0B1628';
  const nomes = ['Entrada', 'Saída para o almoço', 'Volta do almoço', 'Saída'];
  const caixas = d.slots.map((s, i) => `<td style="width:25%;padding:4px"><div style="border:1px solid #E4DCCD;border-radius:10px;padding:10px 6px;text-align:center"><div style="font-size:11px;color:#6B7A99">${nomes[i]}</div><div style="font-size:19px;font-weight:bold;margin-top:4px;color:#0B1628">${escH_(s.hora || '—')}</div></div></td>`).join('');
  const fora = d.slots.some(s => s.marcacao && s.marcacao.dentro_local === false && s.marcacao.avaliacao !== 'aceita');
  const saldoTxt = d.tipo === 'extra' ? 'Dia de folga: as horas contam depois que o RH autorizar.'
    : d.saldo > 0 ? `Hoje você ficou com saldo positivo de ${P.fmt(d.saldo)}.`
    : d.saldo < 0 ? `Hoje você ficou com saldo negativo de ${P.fmt(d.saldo)}.`
    : 'Hoje você cumpriu a jornada certinho.';
  const linha = (rot, val, c) => `<tr><td style="padding:9px 0;border-bottom:1px solid #E4DCCD;color:#33405A;font-size:14px">${rot}</td><td style="padding:9px 0;border-bottom:1px solid #E4DCCD;text-align:right;font-weight:bold;font-size:15px;color:${c || '#0B1628'}">${val}</td></tr>`;
  return `<div style="background:#F1ECE3;padding:28px 12px;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:540px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #E4DCCD">
    <div style="background:#0B1628;padding:22px 24px;text-align:center">
      <img src="${APP_URL}logo-branco.png" alt="Park Sul Imóveis" width="120" style="display:inline-block;width:120px;height:auto;border:0">
      <div style="margin-top:10px;font-size:12px;color:#D9733A">Departamento pessoal</div>
    </div>
    <div style="padding:24px 22px 6px;color:#0B1628">
      <h1 style="margin:0 0 6px;font-size:20px;line-height:1.3">Olá, ${escH_(String(colab.nome).split(' ')[0])}! Seus pontos de hoje foram registrados.</h1>
      <p style="margin:0 0 16px;font-size:14px;color:#6B7A99">${DIAS[P.dow(ds)]}, ${ds.slice(8)}/${ds.slice(5, 7)}/${ds.slice(0, 4)}</p>
      <table style="width:100%;border-collapse:collapse;margin:0 -4px 14px"><tr>${caixas}</tr></table>
      <table style="width:100%;border-collapse:collapse">
        ${linha('Trabalhado hoje', d.worked > 0 ? P.fmt(d.worked) : '—')}
        ${d.J ? linha('Jornada do dia', P.fmt(d.J.esperado)) : ''}
        ${linha('Saldo do dia', d.saldo ? P.sinal(d.saldo) : '0h00', cor(d.saldo))}
        ${linha('Banco de horas acumulado', P.sinal(banco), cor(banco))}
      </table>
      <div style="margin:16px 0 0;background:${d.saldo < 0 ? '#FBEDE5' : d.saldo > 0 ? '#E8F3EC' : '#F8F8F6'};border-radius:10px;padding:12px 14px;font-size:14px;line-height:1.5">${saldoTxt}${fora ? '<br>Uma marcação foi feita fora da imobiliária e vai ser avaliada pelo RH.' : ''}</div>
      <p style="margin:22px 0 8px;text-align:center"><a href="${APP_URL}" style="display:inline-block;background:#C1652F;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:13px 26px;border-radius:10px">Abrir meu ponto</a></p>
      <p style="margin:10px 0 20px;font-size:12px;line-height:1.5;color:#6B7A99;text-align:center">Algo errado? Peça o ajuste no app. O RH aprova e o horário original fica guardado.</p>
    </div>
    <div style="background:#F8F8F6;border-top:1px solid #E4DCCD;padding:14px 24px;font-size:11px;color:#6B7A99;text-align:center">Park Sul Imóveis · Departamento Pessoal<br>E-mail automático, enviado no fim do seu dia de trabalho.</div>
  </div>
</div>`;
}

/** Manda para a sua própria caixa um exemplo do e-mail, com horários fictícios. */
function enviarResumoTeste() {
  const ds = PontoCalc.hojeSP();
  const slots = ['08:02', '12:01', '13:00', '17:58'].map(h => ({ hora: h, marcacao: { dentro_local: true } }));
  const d = { slots: slots, m: slots.map(s => s.hora), worked: 537, J: { esperado: 528 }, saldo: 9, tipo: 'ok' };
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), name: 'Park Sul Imóveis · DP', subject: 'Park Sul Imóveis · Seus pontos de hoje (exemplo)', htmlBody: emailResumo_({ nome: 'Colaborador Exemplo' }, ds, d, -45) });
}

/* ===================================================================
 * Login automático da gerência a partir do Sistema Park Sul.
 * O DP recebe o código de sessão do Sistema Park Sul e pergunta ao próprio Sistema quem é.
 * Só se ele responder que é master, o DP abre com a conta de gestão (propriedade DP_SSO_EMAIL).
 * Colaboradores não usam isto: entram com a própria senha.
 * =================================================================== */
const SISTEMA_API = 'https://script.google.com/macros/s/AKfycbzkzXeDJUB698vFuUBdLUteSaUWGOmOjsy98-JzSHgwz5LKTXdpw1RnzjEMQWJlP-cjlw/exec';

function sso_(req) {
  const tk = String(req.tk_sistema || '');
  if (tk.length < 10 || tk.length > 600) throw erro_('Entre com a sua senha.');
  const p = props_();
  const email = String(p.DP_SSO_EMAIL || '').trim().toLowerCase();
  if (!email) throw erro_('O login automático ainda não foi ligado.');
  // no máximo 10 tentativas por 10 minutos
  const cache = CacheService.getScriptCache(); const n = +(cache.get('sso:n') || 0);
  if (n >= 10) throw erro_('Muitas tentativas. Entre com a sua senha.');
  cache.put('sso:n', String(n + 1), 600);
  const r = UrlFetchApp.fetch(SISTEMA_API, { method: 'post', contentType: 'text/plain;charset=utf-8', payload: JSON.stringify({ a: 'sync', tk: tk, ver: 'dp-sso' }), muteHttpExceptions: true, followRedirects: true });
  let j = null; try { j = JSON.parse(r.getContentText()); } catch (e) {}
  if (!j || j.erro || !j.sessao || j.sessao.master !== true) throw erro_('Entre com a sua senha.');
  const c = rest_('colaboradores?select=id,rh,ativo&email=eq.' + encodeURIComponent(email))[0];
  if (!c || !c.ativo || !c.rh) throw erro_('O login automático ainda não foi ligado.');
  const g = UrlFetchApp.fetch(p.SUPABASE_URL + '/auth/v1/admin/generate_link', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ type: 'magiclink', email: email }),
    headers: { apikey: p.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + p.SUPABASE_SERVICE_KEY }, muteHttpExceptions: true });
  let gj = {}; try { gj = JSON.parse(g.getContentText()); } catch (e) {}
  const hash = gj.hashed_token || (gj.properties && gj.properties.hashed_token);
  if (!hash) { console.error('generate_link ' + g.getResponseCode()); throw erro_('Não deu para entrar automático. Entre com a sua senha.'); }
  console.log('Login automático do DP: ' + String(j.sessao.nome || '').slice(0, 60));
  return { ok: true, token_hash: hash };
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

/* ===================================================================
 * Regras de cálculo do ponto: cópia de app/calc.js (manter igual).
 * =================================================================== */
/* DP Park Sul · regras de cálculo do ponto
   Usado pelo app do colaborador, pelo painel do RH e pelo sistema principal.

   - Tolerância (CLT, art. 58, §1º): variações de até 5 minutos por marcação, somando até 10 no dia,
     não contam. Se a soma passar de 10, conta tudo.
   - Banco de horas a partir de config.inicio_banco (04/12/2026), somado ao saldo inicial de cada pessoa.
   - Fim de semana, feriado e dia fora da jornada: a marcação fica registrada, mas só conta
     depois que o RH autoriza.
   - Abono aprovado: dia inteiro zera o dia; abono parcial (ex.: 08:30–10:30) cobre o débito
     até o número de minutos abonados.
   - Marcação "desconsiderada" pelo RH não entra no cálculo. Ajuste aprovado substitui o horário,
     mas o original continua guardado. */
(function (root) {
  'use strict';
  const min = t => { if (!t) return null; const [h, m] = String(t).slice(0, 5).split(':').map(Number); return h * 60 + m; };
  const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDia = (ds, n) => { const d = new Date(ds + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const dow = ds => new Date(ds + 'T12:00:00').getDay();
  const fmt = m => { const a = Math.abs(Math.round(m)); return `${Math.floor(a / 60)}h${String(a % 60).padStart(2, '0')}`; };
  const sinal = m => m === 0 ? '0h00' : (m > 0 ? '+' : '−') + fmt(m);
  const hojeSP = () => iso(new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })));

  /** Jornada do dia: a própria da pessoa (mais recente até a data) ou a geral. */
  function jornadaDoDia(jornadas, colabId, ds) {
    const ultima = l => l.filter(j => j.vigente_desde <= ds).sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde))[0];
    const j = ultima(jornadas.filter(j => j.colaborador_id === colabId)) || ultima(jornadas.filter(j => !j.colaborador_id));
    const d = j && j.dias && j.dias[String(dow(ds))];
    if (!d) return null;
    const ini = min(d.ini), fim = min(d.fim), intervalo = +d.intervalo || 0;
    return { ini, fim, intervalo, esperado: fim - ini - intervalo, texto: `${d.ini}–${d.fim}, ${intervalo} min de intervalo` };
  }

  /** As 4 marcações que valem no dia, com a origem de cada uma. */
  function marcasDoDia(ctx, colabId, ds) {
    const regs = ctx.marcacoes.filter(m => m.colaborador_id === colabId && m.data === ds)
      .sort((a, b) => a.registrado_em.localeCompare(b.registrado_em));
    const validas = regs.filter(m => m.avaliacao !== 'desconsiderada');
    const slots = [0, 1, 2, 3].map(i => {
      const r = validas[i];
      return { hora: r ? r.hora.slice(0, 5) : '', original: r ? r.hora.slice(0, 5) : '', marcacao: r || null, ajuste: null, pendente: null };
    });
    const ajs = ctx.ajustes.filter(a => a.colaborador_id === colabId && a.data === ds);
    ajs.filter(a => a.status === 'aprovado').sort((a, b) => String(a.decidido_em).localeCompare(String(b.decidido_em)))
      .forEach(a => { const s = slots[a.ordem - 1]; s.hora = a.hora ? a.hora.slice(0, 5) : ''; s.ajuste = a; });
    ajs.filter(a => a.status === 'pendente').forEach(a => { slots[a.ordem - 1].pendente = a; });
    return { slots, m: slots.map(s => s.hora), regs };
  }

  /** Cálculo de um dia. */
  function calcDia(ctx, colab, ds, hoje) {
    hoje = hoje || hojeSP();
    const cfg = ctx.config || {};
    const tol = cfg.tolerancia_marcacao ?? 5, tolDia = cfg.tolerancia_dia ?? 10;
    const { slots, m, regs } = marcasDoDia(ctx, colab.id, ds);
    const feriado = (ctx.feriados || []).find(f => f.data === ds);
    const J = feriado ? null : jornadaDoDia(ctx.jornadas || [], colab.id, ds);
    const abonos = (ctx.abonos || []).filter(a => a.colaborador_id === colab.id && a.data === ds);
    const abonoOk = abonos.filter(a => a.status === 'aprovado');
    const abonoDia = abonoOk.find(a => !a.inicio);
    const abonoMin = abonoOk.filter(a => a.inicio).reduce((s, a) => s + (min(a.fim) - min(a.inicio)), 0);
    const filled = m.filter(Boolean).length;
    let worked = null;
    if (m[0] && m[3]) worked = (m[1] && m[2]) ? (min(m[1]) - min(m[0])) + (min(m[3]) - min(m[2])) : (min(m[3]) - min(m[0])) - (J ? J.intervalo : 0);
    const base = { ds, slots, m, regs, J, feriado, abonos, worked, esperado: J ? J.esperado : 0, saldo: 0 };
    const D = (tipo, txt, saldo = 0, extra = {}) => ({ ...base, tipo, txt, saldo, ...extra });

    if (ds < colab.admissao || (colab.desligamento && ds > colab.desligamento)) return D('fora', '—');
    if (ds < (cfg.inicio_banco || '2026-12-04')) return D('antes', filled ? 'Antes do banco de horas' : '');
    if (ds > hoje) return D('futuro', feriado ? feriado.nome : J ? '' : 'Folga');

    if (!J) { // folga, fim de semana ou feriado
      if (!filled) return D('folga', feriado ? feriado.nome : 'Folga');
      const aut = (ctx.folgas || []).find(f => f.colaborador_id === colab.id && f.data === ds);
      const st = aut ? aut.status : 'pendente';
      // em folga vale a soma dos pares completos (entrada–saída), mesmo sem almoço
      const pares = (m[0] && m[1] ? min(m[1]) - min(m[0]) : 0) + (m[2] && m[3] ? min(m[3]) - min(m[2]) : 0);
      const w = (m[0] && m[3] && !m[1] && !m[2]) ? min(m[3]) - min(m[0]) : pares;
      return D('extra', st === 'aprovado' ? 'Trabalho em folga autorizado' : st === 'recusado' ? 'Trabalho em folga recusado' : 'Aguardando autorização do RH',
        st === 'aprovado' && w > 0 ? w : 0, { autorizacao: st, worked: w || null });
    }
    if (abonoDia) return D('abono', 'Abonado: ' + abonoDia.motivo);
    if (!filled) {
      if (ds === hoje) return D('andamento', 'Sem marcação ainda');
      const s = Math.min(0, -J.esperado + abonoMin);
      return D('falta', abonoMin ? 'Falta com abono parcial' : 'Falta', s);
    }
    const incompleta = !(m[0] && m[3]) || (!!m[1] !== !!m[2]);
    if (incompleta) return D(ds === hoje ? 'andamento' : 'incompleta', ds === hoje ? 'Em andamento' : 'Marcação incompleta: peça ajuste');

    // variações: entrada antes = crédito; saída depois = crédito; intervalo menor = crédito
    const dev = [J.ini - min(m[0]), min(m[3]) - J.fim];
    if (m[1] && m[2]) dev.push(J.intervalo - (min(m[2]) - min(m[1])));
    const pequenas = dev.filter(x => Math.abs(x) <= tol);
    const somaPeq = pequenas.reduce((a, x) => a + Math.abs(x), 0);
    const contam = somaPeq <= tolDia ? dev.map(x => Math.abs(x) <= tol ? 0 : x) : dev;
    let saldo = contam.reduce((a, x) => a + x, 0);
    if (saldo < 0 && abonoMin) {
      saldo = Math.min(0, saldo + abonoMin);
      return D('ok', saldo === 0 ? 'Abonado (parcial)' : 'Débito (com abono parcial)', saldo);
    }
    const txt = saldo === 0 ? (dev.some(Boolean) ? 'Dentro da tolerância' : 'Normal') : saldo > 0 ? 'Crédito' : 'Débito';
    return D('ok', txt, saldo);
  }

  /** Banco de horas acumulado até "ate" (inclusive). */
  function bancoAte(ctx, colab, ate, hoje) {
    hoje = hoje || hojeSP();
    const inicio = [ctx.config?.inicio_banco || '2026-12-04', colab.admissao].sort().pop();
    let t = +colab.saldo_inicial_min || 0;
    for (let ds = inicio; ds <= ate; ds = addDia(ds, 1)) t += calcDia(ctx, colab, ds, hoje).saldo;
    return t;
  }

  /** Dias de um mês ("2026-12"). */
  function diasDoMes(ym) {
    const [y, mo] = ym.split('-').map(Number); const n = new Date(y, mo, 0).getDate();
    return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
  }

  /** Tudo que precisa de decisão do RH. */
  function pendencias(ctx, colabs, hoje) {
    hoje = hoje || hojeSP();
    const nome = id => (colabs.find(c => c.id === id) || {}).nome || '—';
    const out = [];
    ctx.ajustes.filter(a => a.status === 'pendente').forEach(a => out.push({ tipo: 'ajuste', data: a.data, colaborador_id: a.colaborador_id, nome: nome(a.colaborador_id), item: a }));
    (ctx.abonos || []).filter(a => a.status === 'pendente').forEach(a => out.push({ tipo: 'abono', data: a.data, colaborador_id: a.colaborador_id, nome: nome(a.colaborador_id), item: a }));
    ctx.marcacoes.filter(m => m.dentro_local === false && !m.avaliacao).forEach(m => out.push({ tipo: 'local', data: m.data, colaborador_id: m.colaborador_id, nome: nome(m.colaborador_id), item: m }));
    const vistos = new Set();
    ctx.marcacoes.forEach(m => {
      const k = m.colaborador_id + m.data; if (vistos.has(k)) return; vistos.add(k);
      const c = colabs.find(x => x.id === m.colaborador_id); if (!c) return;
      const d = calcDia(ctx, c, m.data, hoje);
      if (d.tipo === 'extra' && d.autorizacao === 'pendente') out.push({ tipo: 'folga', data: m.data, colaborador_id: c.id, nome: c.nome, item: d });
      if (d.tipo === 'incompleta' && !d.slots.some(s => s.pendente)) out.push({ tipo: 'incompleta', data: m.data, colaborador_id: c.id, nome: c.nome, item: d });
    });
    return out.sort((a, b) => a.data.localeCompare(b.data));
  }

  root.PontoCalc = { min, hhmm, iso, addDia, dow, fmt, sinal, hojeSP, jornadaDoDia, marcasDoDia, calcDia, bancoAte, diasDoMes, pendencias };
  if (typeof module !== 'undefined') module.exports = root.PontoCalc;
})(this);
