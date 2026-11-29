// Importa o roteador de requisicoes HTTP oferecido pelo Express.
const { Router } = require('express');
// Importa o conjunto de conexoes com o PostgreSQL na nuvem.
const db = require('./db');
// Cria o roteador que sera montado em /api.
const r = Router();
// Captura erros de funcoes assincronas e os encaminha ao tratamento central.
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
// Confere IDs UUID para evitar consultas malformadas e retornar HTTP 400.
const uuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(s));
// Confere campos textuais obrigatorios com limite de comprimento.
const texto = (s, max = 160) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
// Confere numeros monetarios nao negativos com duas casas decimais no maximo.
const dinheiro = (x) => x !== '' && x !== null && x !== undefined && Number.isFinite(Number(x)) && Number(x) >= 0 && Math.abs(Math.round(Number(x) * 100) - Number(x) * 100) < 1e-7;
// Confere quantidades inteiras com minimo configuravel.
const inteiro = (x, min = 0) => x !== '' && x !== null && x !== undefined && Number.isSafeInteger(Number(x)) && Number(x) >= min;
// Devolve resposta HTTP 400 com mensagem compreensivel.
const invalido = (res, mensagem) => res.status(400).json({ erro: mensagem });
// Prepara a selecao comum de produtos com nome da categoria vinculada.
const dateOk = (v) => v === null || v === '' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v+'T12:00:00Z')) && new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v);
const productSql = `SELECT p.id, p.nome, p.categoria_id, c.nome AS categoria_nome, p.preco::float8 AS preco, p.quantidade, p.estoque_minimo, p.criado_em, p.atualizado_em, (p.quantidade <= p.estoque_minimo) AS estoque_baixo FROM produtos p JOIN categorias c ON c.id = p.categoria_id`;

// Lista categorias, opcionalmente filtradas por nome (?busca=...).
r.get('/categorias', asyncRoute(async (req, res) => {
  const busca = String(req.query.busca || '').slice(0, 100);
  const { rows } = await db.query('SELECT * FROM categorias WHERE nome ILIKE $1 ORDER BY nome', [`%${busca}%`]);
  res.json(rows);
}));
// Busca uma categoria especifica por seu identificador UUID.
r.get('/categorias/:id', asyncRoute(async (req, res) => {
  if (!uuid(req.params.id)) return invalido(res, 'ID da categoria invalido.');
  const { rows } = await db.query('SELECT * FROM categorias WHERE id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ erro: 'Categoria nao encontrada.' });
  res.json(rows[0]);
}));
// Cadastra uma categoria com nome e descricao opcional.
r.post('/categorias', asyncRoute(async (req, res) => {
  const { nome, descricao = '' } = req.body || {};
  if (!texto(nome, 100) || typeof descricao !== 'string' || descricao.length > 1000) return invalido(res, 'Informe um nome (ate 100 caracteres) e uma descricao valida.');
  const { rows } = await db.query('INSERT INTO categorias (nome,descricao) VALUES ($1,$2) RETURNING *', [nome.trim(), descricao.trim()]);
  res.status(201).json(rows[0]);
}));
// Atualiza os dados completos de uma categoria existente.
r.put('/categorias/:id', asyncRoute(async (req, res) => {
  if (!uuid(req.params.id)) return invalido(res, 'ID da categoria invalido.');
  const { nome, descricao = '' } = req.body || {};
  if (!texto(nome, 100) || typeof descricao !== 'string' || descricao.length > 1000) return invalido(res, 'Nome ou descricao invalido.');
  const { rows } = await db.query('UPDATE categorias SET nome=$1,descricao=$2 WHERE id=$3 RETURNING *', [nome.trim(), descricao.trim(), req.params.id]);
  if (!rows.length) return res.status(404).json({ erro: 'Categoria nao encontrada.' });
  res.json(rows[0]);
}));
// Exclui uma categoria somente quando nenhum produto estiver vinculado.
r.delete('/categorias/:id', asyncRoute(async (req, res) => {
  if (!uuid(req.params.id)) return invalido(res, 'ID da categoria invalido.');
  const result = await db.query('DELETE FROM categorias WHERE id=$1 RETURNING id', [req.params.id]);
  if (!result.rowCount) return res.status(404).json({ erro: 'Categoria nao encontrada.' });
  res.status(204).end();
}));

// Lista produtos e aceita filtros ?estoqueBaixo=true, ?categoria=UUID e ?busca=texto.
r.get('/produtos', asyncRoute(async (req, res) => {
  const filtros = [], parametros = [];
  if (req.query.estoqueBaixo !== undefined) {
    if (!['true','false'].includes(String(req.query.estoqueBaixo))) return invalido(res, 'estoqueBaixo deve ser true ou false.');
    parametros.push(req.query.estoqueBaixo === 'true'); filtros.push(`(p.quantidade <= p.estoque_minimo) = $${parametros.length}`);
  }
  if (req.query.categoria) {
    if (!uuid(req.query.categoria)) return invalido(res, 'ID da categoria invalido.');
    parametros.push(req.query.categoria); filtros.push(`p.categoria_id = $${parametros.length}`);
  }
  if (req.query.busca) { parametros.push(`%${String(req.query.busca).slice(0,120)}%`); filtros.push(`p.nome ILIKE $${parametros.length}`); }
  const { rows } = await db.query(productSql + (filtros.length ? ' WHERE ' + filtros.join(' AND ') : '') + ' ORDER BY p.nome', parametros);
  res.json(rows);
}));
// Busca um produto por seu identificador.
r.get('/produtos/:id', asyncRoute(async (req, res) => {
  if (!uuid(req.params.id)) return invalido(res, 'ID do produto invalido.');
  const { rows } = await db.query(productSql + ' WHERE p.id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ erro: 'Produto nao encontrado.' });
  res.json(rows[0]);
}));
// Cadastra o produto e, quando houver saldo inicial, cria o lote correspondente na mesma transacao.
r.post('/produtos', asyncRoute(async (req, res) => {
  const { nome, categoria_id, preco, quantidade = 0, estoque_minimo = 0, lote_codigo = 'SALDO-INICIAL', validade = null } = req.body || {};
  if (!texto(nome) || !uuid(categoria_id) || !dinheiro(preco) || !inteiro(quantidade) || !inteiro(estoque_minimo) || !dateOk(validade) || (Number(quantidade)>0 && !texto(lote_codigo,80))) return invalido(res, 'Revise nome, categoria, preco, quantidades, lote e validade.');
  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');
    const { rows } = await cliente.query('INSERT INTO produtos(nome,categoria_id,preco,quantidade,estoque_minimo) VALUES($1,$2,$3,$4,$5) RETURNING *', [nome.trim(),categoria_id,preco,quantidade,estoque_minimo]);
    if(Number(quantidade)>0) await cliente.query('INSERT INTO lotes(produto_id,codigo,quantidade,validade) VALUES($1,$2,$3,$4)', [rows[0].id,lote_codigo.trim(),quantidade,validade||null]);
    await cliente.query('COMMIT'); res.status(201).json(rows[0]);
  } catch(e) { await cliente.query('ROLLBACK'); throw e; } finally { cliente.release(); }
}));
// Atualiza os dados cadastrais do produto; entradas e saidas devem usar /movimentacoes.
r.put('/produtos/:id', asyncRoute(async (req, res) => {
  if (!uuid(req.params.id)) return invalido(res, 'ID do produto invalido.');
  const { nome, categoria_id, preco, estoque_minimo } = req.body || {};
  if (!texto(nome) || !uuid(categoria_id) || !dinheiro(preco) || !inteiro(estoque_minimo)) return invalido(res, 'Revise nome, categoria, preco e estoque minimo.');
  const { rows } = await db.query('UPDATE produtos SET nome=$1,categoria_id=$2,preco=$3,estoque_minimo=$4,atualizado_em=NOW() WHERE id=$5 RETURNING *', [nome.trim(),categoria_id,preco,estoque_minimo,req.params.id]);
  if (!rows.length) return res.status(404).json({ erro: 'Produto nao encontrado.' });
  res.json(rows[0]);
}));
// Exclui um produto sem movimentacoes; caso exista historico, retorna 409.
r.delete('/produtos/:id', asyncRoute(async (req, res) => {
  if (!uuid(req.params.id)) return invalido(res, 'ID do produto invalido.');
  const { rowCount } = await db.query('DELETE FROM produtos WHERE id=$1 RETURNING id', [req.params.id]);
  if (!rowCount) return res.status(404).json({ erro: 'Produto nao encontrado.' });
  res.status(204).end();
}));
// Lista o historico de movimentacoes de um produto por parametro de rota.
r.get('/produtos/:id/movimentacoes', asyncRoute(async (req, res) => {
  if (!uuid(req.params.id)) return invalido(res, 'ID do produto invalido.');
  const existe = await db.query('SELECT id FROM produtos WHERE id=$1', [req.params.id]);
  if (!existe.rowCount) return res.status(404).json({ erro: 'Produto nao encontrado.' });
  const { rows } = await db.query('SELECT * FROM movimentacoes WHERE produto_id=$1 ORDER BY data DESC', [req.params.id]);
  res.json(rows);
}));

// Consulta os lotes e suas datas de validade; filtros opcionais de situacao e produto.
r.get('/lotes', asyncRoute(async (req,res)=>{
 const dias = Number(req.query.dias ?? 30);
 if(!inteiro(dias,0) || dias>3650) return invalido(res,'Periodo de alerta invalido.');
 const params=[dias]; let filtro='';
 if(req.query.produto){ if(!uuid(req.query.produto)) return invalido(res,'Produto invalido.');params.push(req.query.produto);filtro=' AND l.produto_id=$2'; }
 const sql = `SELECT l.*, p.nome AS produto_nome,
 CASE WHEN l.quantidade=0 THEN 'esgotado' WHEN l.validade IS NULL THEN 'sem_data'
 WHEN l.validade<CURRENT_DATE THEN 'vencido'
 WHEN l.validade<=CURRENT_DATE+$1::int THEN 'proximo' ELSE 'em_dia' END AS situacao,
 CASE WHEN l.validade IS NULL THEN NULL ELSE l.validade-CURRENT_DATE END AS dias_restantes
 FROM lotes l JOIN produtos p ON p.id=l.produto_id WHERE 1=1${filtro}
 ORDER BY CASE WHEN l.quantidade=0 THEN 1 ELSE 0 END,l.validade ASC NULLS LAST,p.nome,l.codigo`;
 const { rows }=await db.query(sql,params);res.json(rows);
}));
// Atualiza somente a identificacao e a validade do lote; saldo e alterado por movimentacoes.
r.patch('/lotes/:id',asyncRoute(async(req,res)=>{
 if(!uuid(req.params.id)) return invalido(res,'Lote invalido.');
 const {codigo,validade}=req.body||{};
 if(!texto(codigo,80)||!dateOk(validade))return invalido(res,'Codigo ou data de validade invalido.');
 const {rows}=await db.query('UPDATE lotes SET codigo=$1, validade=$2,atualizado_em=NOW() WHERE id=$3 RETURNING *',[codigo.trim(),validade||null,req.params.id]);
 if(!rows.length)return res.status(404).json({erro:'Lote nao encontrado.'});res.json(rows[0]);
}));
// Lista movimentacoes e permite filtrar por tipo e produto via query string.
r.get('/movimentacoes', asyncRoute(async (req, res) => {
  const filtros=[], parametros=[];
  if (req.query.tipo) {
    if (!['entrada','saida'].includes(req.query.tipo)) return invalido(res, 'Tipo deve ser entrada ou saida.');
    parametros.push(req.query.tipo); filtros.push(`m.tipo=$${parametros.length}`);
  }
  if (req.query.produto) {
    if (!uuid(req.query.produto)) return invalido(res, 'ID do produto invalido.');
    parametros.push(req.query.produto); filtros.push(`m.produto_id=$${parametros.length}`);
  }
  const sql = 'SELECT m.*, p.nome AS produto_nome FROM movimentacoes m JOIN produtos p ON p.id=m.produto_id' + (filtros.length ? ' WHERE '+filtros.join(' AND ') : '') + ' ORDER BY m.data DESC LIMIT 300';
  const { rows } = await db.query(sql, parametros);
  res.json(rows);
}));
// Registra entradas por lote e saidas FEFO (primeiro os lotes validos que vencem antes).
// Uma transacao protege simultaneamente o saldo do produto, lotes e historico.
r.post('/movimentacoes', asyncRoute(async (req,res)=>{
 const {produto_id,tipo,quantidade,observacao='',lote_codigo='',validade=null}=req.body||{};
 if(!uuid(produto_id)||!['entrada','saida'].includes(tipo)||!inteiro(quantidade,1)||typeof observacao!=='string'||observacao.length>240) return invalido(res,'Informe produto, tipo, quantidade e observacao valida.');
 if(tipo==='entrada'&&(!texto(lote_codigo,80)||!dateOk(validade)))return invalido(res,'Na entrada, informe codigo do lote e validade (se disponivel).');
 const cliente=await db.connect();
 try{
  await cliente.query('BEGIN');
  const produto=await cliente.query('SELECT id,quantidade FROM produtos WHERE id=$1 FOR UPDATE',[produto_id]);
  if(!produto.rowCount){await cliente.query('ROLLBACK');return res.status(404).json({erro:'Produto nao encontrado.'});}
  let detalhes=[];
  if(tipo==='entrada'){
   const existente=await cliente.query('SELECT id,validade FROM lotes WHERE produto_id=$1 AND codigo=$2 FOR UPDATE',[produto_id,lote_codigo.trim()]);
   if(existente.rowCount){
    const original=existente.rows[0].validade?new Date(existente.rows[0].validade).toISOString().slice(0,10):null;
    if(original!==(validade||null)){await cliente.query('ROLLBACK');return res.status(409).json({erro:'Lote ja existe com outra validade. Use outro codigo ou edite a validade.'});}
    await cliente.query('UPDATE lotes SET quantidade=quantidade+$1,atualizado_em=NOW() WHERE id=$2',[quantidade,existente.rows[0].id]);
   }else await cliente.query('INSERT INTO lotes(produto_id,codigo,validade,quantidade) VALUES($1,$2,$3,$4)',[produto_id,lote_codigo.trim(),validade||null,quantidade]);
   detalhes=[{codigo:lote_codigo.trim(),quantidade:Number(quantidade)}];
  }else{
   const lotes=await cliente.query(`SELECT id,codigo,quantidade,validade FROM lotes WHERE produto_id=$1 AND quantidade>0
       AND (validade IS NULL OR validade>=CURRENT_DATE) ORDER BY validade ASC NULLS LAST,criado_em ASC FOR UPDATE`,[produto_id]);
   let restante=Number(quantidade);
   for(const lote of lotes.rows){
    if(!restante)break;
    const tirar=Math.min(restante,lote.quantidade);
    await cliente.query('UPDATE lotes SET quantidade=quantidade-$1,atualizado_em=NOW() WHERE id=$2',[tirar,lote.id]);
    detalhes.push({codigo:lote.codigo,quantidade:tirar});restante-=tirar;
   }
   if(restante>0){await cliente.query('ROLLBACK');return res.status(400).json({erro:'Saldo disponivel insuficiente: unidades vencidas nao podem ser retiradas. Confira os lotes.'});}
  }
  const delta=tipo==='entrada'?Number(quantidade):-Number(quantidade);
  const atualizado=await cliente.query('UPDATE produtos SET quantidade=quantidade+$1,atualizado_em=NOW() WHERE id=$2 RETURNING quantidade',[delta,produto_id]);
  const gravado=await cliente.query('INSERT INTO movimentacoes(produto_id,tipo,quantidade,observacao,detalhe_lotes) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING *',[produto_id,tipo,quantidade,observacao.trim(),JSON.stringify(detalhes)]);
  await cliente.query('COMMIT');return res.status(201).json({...gravado.rows[0],saldo_atual:atualizado.rows[0].quantidade});
 }catch(e){await cliente.query('ROLLBACK');throw e;}finally{cliente.release();}
}));
// Exporta o roteador para o servidor HTTP principal.
module.exports = r;
