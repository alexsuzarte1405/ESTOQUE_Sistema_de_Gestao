// Rotas do PDV: venda e baixa de lotes na mesma transacao PostgreSQL.
const { Router } = require('express');
const db = require('./db');
const r = Router();
const wrap = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const uuid = s => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(s));
const safeInt = n => Number.isSafeInteger(n) && n > 0 && n <= 100000;
const bad = (res,msg) => res.status(400).json({ erro: msg });
const money = cents => (cents / 100).toFixed(2);
const cents = n => Math.round(Number(n) * 100);

// Lista vendas filtradas por situacao e limitadas para manter a interface rapida.
r.get('/vendas',wrap(async(req,res)=>{
  const status = req.query.status || '';
  if (status && !['concluida','cancelada'].includes(status)) return bad(res,'Situacao invalida.');
  const {rows} = await db.query(`SELECT v.id,v.numero,v.operador,v.forma_pagamento,v.observacao,v.status,
    v.total::float8 AS total,v.criada_em,v.cancelada_em,
    COALESCE((SELECT SUM(i.quantidade) FROM itens_venda i WHERE i.venda_id=v.id),0)::int AS unidades
    FROM vendas v WHERE ($1::text = '' OR v.status=$1) ORDER BY v.criada_em DESC LIMIT 200`,[status]);
  return res.json(rows);
}));
// Consulta uma venda com itens e lotes exatos utilizados, para auditoria.
r.get('/vendas/:id',wrap(async(req,res)=>{
  if(!uuid(req.params.id)) return bad(res,'Identificador invalido.');
  const {rows} = await db.query(`SELECT id,numero,operador,forma_pagamento,observacao,status,total::float8 AS total,criada_em,cancelada_em FROM vendas WHERE id=$1`,[req.params.id]);
  if(!rows.length) return res.status(404).json({erro:'Venda nao encontrada.'});
  const itens = await db.query(`SELECT i.id,i.produto_id,i.nome_produto,i.quantidade,i.preco_unitario::float8 AS preco_unitario,
    i.subtotal::float8 AS subtotal,
    COALESCE((SELECT json_agg(json_build_object('codigo',l.codigo,'validade',l.validade,'quantidade',il.quantidade))
    FROM itens_venda_lotes il JOIN lotes l ON l.id=il.lote_id WHERE il.item_id=i.id),'[]'::json) AS lotes
    FROM itens_venda i WHERE i.venda_id=$1 ORDER BY i.nome_produto`,[req.params.id]);
  return res.json({...rows[0],itens:itens.rows});
}));
// Finaliza uma venda; todas as quantidades e precos sao verificados novamente no servidor.
r.post('/vendas',wrap(async(req,res)=>{
  const {itens,operador='Atendente',forma_pagamento='pix',observacao=''} = req.body || {};
  if(!Array.isArray(itens)||itens.length<1||itens.length>50 ||
      itens.some(i=>!i||!uuid(i.produto_id)||!safeInt(i.quantidade)) ||
      new Set(itens.map(i=>i.produto_id)).size!==itens.length ||
      typeof operador!=='string'||!operador.trim()||operador.length>120 ||
      typeof observacao!=='string'||observacao.length>240 ||
      !['dinheiro','pix','cartao','outros'].includes(forma_pagamento))
    return bad(res,'Revise os produtos, quantidades, operador e pagamento.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Ordem deterministica dos locks evita deadlocks entre vendas simultaneas.
    const sorted = [...itens].sort((a,b)=>a.produto_id.localeCompare(b.produto_id));
    const details=[]; let totalCents=0;
    for(const item of sorted){
      const p = await client.query('SELECT id,nome,preco,quantidade FROM produtos WHERE id=$1 FOR UPDATE',[item.produto_id]);
      if(!p.rowCount){await client.query('ROLLBACK');return res.status(404).json({erro:'Um dos produtos nao existe mais.'});}
      const prod = p.rows[0];
      const available = await client.query(`SELECT id,codigo,quantidade,validade FROM lotes WHERE produto_id=$1
        AND quantidade>0 AND (validade IS NULL OR validade>=CURRENT_DATE)
        ORDER BY validade ASC NULLS LAST,criado_em ASC,id ASC FOR UPDATE`,[item.produto_id]);
      const availableTotal=available.rows.reduce((a,l)=>a+l.quantidade,0);
      if(item.quantidade>availableTotal){await client.query('ROLLBACK');return res.status(409).json({erro:`Saldo valido insuficiente para ${prod.nome}. Disponivel: ${availableTotal}.`});}
      let missing=item.quantidade; const allocations=[];
      for(const lot of available.rows){
        if(!missing) break;
        const amount=Math.min(missing,lot.quantidade);
        allocations.push({id:lot.id,codigo:lot.codigo,quantidade:amount});
        missing-=amount;
      }
      const unitCents=cents(prod.preco);
      if(!Number.isSafeInteger(unitCents)||unitCents<0||!Number.isSafeInteger(totalCents+unitCents*item.quantidade)) throw new Error('Preco fora dos limites suportados.');
      totalCents += unitCents * item.quantidade;
      details.push({prod,item,allocations,unitCents});
    }
    const venda = await client.query(`INSERT INTO vendas(operador,forma_pagamento,observacao,total)
      VALUES($1,$2,$3,$4) RETURNING id,numero,operador,forma_pagamento,status,total::float8 AS total,criada_em`,
      [operador.trim(),forma_pagamento,observacao.trim(),money(totalCents)]);
    const saleId=venda.rows[0].id;
    for(const {prod,item,allocations,unitCents} of details){
      const vi=await client.query(`INSERT INTO itens_venda(venda_id,produto_id,nome_produto,quantidade,preco_unitario,subtotal)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
        [saleId,prod.id,prod.nome,item.quantidade,money(unitCents),money(unitCents*item.quantidade)]);
      for(const lot of allocations){
        await client.query('UPDATE lotes SET quantidade=quantidade-$1,atualizado_em=NOW() WHERE id=$2',[lot.quantidade,lot.id]);
        await client.query('INSERT INTO itens_venda_lotes(item_id,lote_id,quantidade) VALUES($1,$2,$3)',[vi.rows[0].id,lot.id,lot.quantidade]);
      }
      await client.query('UPDATE produtos SET quantidade=quantidade-$1,atualizado_em=NOW() WHERE id=$2',[item.quantidade,prod.id]);
      await client.query(`INSERT INTO movimentacoes(produto_id,tipo,quantidade,observacao,detalhe_lotes,venda_id)
        VALUES($1,'saida',$2,$3,$4::jsonb,$5)`,[prod.id,item.quantidade,`Venda #${venda.rows[0].numero}`,JSON.stringify(allocations.map(l=>({codigo:l.codigo,quantidade:l.quantidade}))),saleId]);
    }
    await client.query('COMMIT');
    return res.status(201).json({...venda.rows[0],itens:details.length});
  }catch(err){await client.query('ROLLBACK');throw err;}finally{client.release();}
}));
// Cancela uma venda e devolve seus lotes originais ao estoque, mantendo o historico de auditoria.
r.post('/vendas/:id/cancelar',wrap(async(req,res)=>{
  if(!uuid(req.params.id))return bad(res,'Identificador invalido.');
  const client=await db.connect();
  try{
    await client.query('BEGIN');
    const sale=await client.query('SELECT * FROM vendas WHERE id=$1 FOR UPDATE',[req.params.id]);
    if(!sale.rowCount){await client.query('ROLLBACK');return res.status(404).json({erro:'Venda nao encontrada.'});}
    if(sale.rows[0].status==='cancelada'){await client.query('ROLLBACK');return res.status(409).json({erro:'Esta venda ja foi cancelada.'});}
    const items=await client.query('SELECT * FROM itens_venda WHERE venda_id=$1 ORDER BY produto_id',[req.params.id]);
    for(const item of items.rows){
      await client.query('SELECT id FROM produtos WHERE id=$1 FOR UPDATE',[item.produto_id]);
      const allocations=await client.query(`SELECT il.lote_id,il.quantidade,l.codigo FROM itens_venda_lotes il
        JOIN lotes l ON l.id=il.lote_id WHERE il.item_id=$1 ORDER BY il.lote_id FOR UPDATE`,[item.id]);
      for(const a of allocations.rows)await client.query('UPDATE lotes SET quantidade=quantidade+$1,atualizado_em=NOW() WHERE id=$2',[a.quantidade,a.lote_id]);
      await client.query('UPDATE produtos SET quantidade=quantidade+$1,atualizado_em=NOW() WHERE id=$2',[item.quantidade,item.produto_id]);
      await client.query(`INSERT INTO movimentacoes(produto_id,tipo,quantidade,observacao,detalhe_lotes,venda_id)
        VALUES($1,'entrada',$2,$3,$4::jsonb,$5)`,[item.produto_id,item.quantidade,`Estorno da venda #${sale.rows[0].numero}`,JSON.stringify(allocations.rows.map(a=>({codigo:a.codigo,quantidade:a.quantidade}))),req.params.id]);
    }
    await client.query("UPDATE vendas SET status='cancelada',cancelada_em=NOW() WHERE id=$1",[req.params.id]);
    await client.query('COMMIT');return res.json({id:req.params.id,status:'cancelada'});
  }catch(err){await client.query('ROLLBACK');throw err;}finally{client.release();}
}));
module.exports=r;
