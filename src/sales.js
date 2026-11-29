// Rotas de vendas. A venda dá baixa nos lotes e no estoque dentro de uma transação:
// se algo falhar no meio, nada é gravado.
const { Router } = require('express');
const db = require('./db');

const rotas = Router();

// O Express 4 não pega sozinho os erros das funções async: isto manda o erro para o server.js
const tratar = (funcao) => (req, res, next) => funcao(req, res, next).catch(next);

// Cria um erro com código HTTP (o catch da transação desfaz tudo e o server.js responde)
function falha(status, mensagem) {
  const erro = new Error(mensagem);
  erro.status = status;
  return erro;
}

// GET /api/vendas - últimas 200 vendas (?status=concluida ou ?status=cancelada)
rotas.get('/vendas', tratar(async (req, res) => {
  const { status } = req.query;
  if (status && status !== 'concluida' && status !== 'cancelada') {
    return res.status(400).json({ erro: 'Situação inválida. Use concluida ou cancelada.' });
  }

  const resultado = await db.query(`
    SELECT v.*,
      (SELECT COALESCE(SUM(i.quantidade), 0) FROM itens_venda i WHERE i.venda_id = v.id)::int AS unidades
    FROM vendas v
    ORDER BY v.criada_em DESC
    LIMIT 200`);

  let vendas = resultado.rows;
  if (status) vendas = vendas.filter((v) => v.status === status);
  res.status(200).json(vendas);
}));

// GET /api/vendas/:id - uma venda com os itens e os lotes de onde saiu cada item
rotas.get('/vendas/:id', tratar(async (req, res) => {
  const venda = await db.query('SELECT * FROM vendas WHERE id = $1', [req.params.id]);
  if (venda.rows.length === 0) return res.status(404).json({ erro: 'Venda não encontrada.' });

  const itens = await db.query('SELECT * FROM itens_venda WHERE venda_id = $1 ORDER BY nome_produto', [req.params.id]);
  for (const item of itens.rows) {
    const lotes = await db.query(`
      SELECT l.codigo, l.validade, il.quantidade
      FROM itens_venda_lotes il
      JOIN lotes l ON l.id = il.lote_id
      WHERE il.item_id = $1`, [item.id]);
    item.lotes = lotes.rows;
  }
  res.status(200).json({ ...venda.rows[0], itens: itens.rows });
}));

// POST /api/vendas - finaliza uma venda
// Exemplo de corpo: { "itens": [{ "produto_id": "...", "quantidade": 3 }], "operador": "Caixa 1", "forma_pagamento": "pix" }
rotas.post('/vendas', tratar(async (req, res) => {
  const { itens, forma_pagamento = 'pix' } = req.body;
  const operador = String(req.body.operador || 'Atendente').trim();
  const observacao = String(req.body.observacao || '').trim();

  // Confere os dados
  if (!Array.isArray(itens) || itens.length === 0) {
    return res.status(400).json({ erro: 'Adicione pelo menos um produto.' });
  }
  if (itens.some((i) => !i || !i.produto_id || !Number.isInteger(i.quantidade) || i.quantidade <= 0)) {
    return res.status(400).json({ erro: 'Revise os produtos e as quantidades.' });
  }
  if (new Set(itens.map((i) => i.produto_id)).size !== itens.length) {
    return res.status(400).json({ erro: 'O mesmo produto apareceu duas vezes na venda.' });
  }
  if (!operador) {
    return res.status(400).json({ erro: 'Informe o atendente.' });
  }
  if (!['dinheiro', 'pix', 'cartao', 'outros'].includes(forma_pagamento)) {
    return res.status(400).json({ erro: 'Forma de pagamento inválida.' });
  }

  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');

    // Antes de gravar, confere o saldo válido de cada produto
    // (lotes com saldo e dentro da validade, do que vence primeiro para o último)
    const conferidos = [];
    let total = 0;
    for (const item of itens) {
      const produto = await cliente.query('SELECT * FROM produtos WHERE id = $1 FOR UPDATE', [item.produto_id]);
      if (produto.rows.length === 0) throw falha(404, 'Um dos produtos não existe mais.');

      const lotes = await cliente.query(`
        SELECT * FROM lotes
        WHERE produto_id = $1 AND quantidade > 0 AND (validade IS NULL OR validade >= CURRENT_DATE)
        ORDER BY validade NULLS LAST, criado_em
        FOR UPDATE`, [item.produto_id]);

      const disponivel = lotes.rows.reduce((soma, lote) => soma + lote.quantidade, 0);
      if (item.quantidade > disponivel) {
        throw falha(409, `Saldo válido insuficiente para ${produto.rows[0].nome}. Disponível: ${disponivel}.`);
      }
      total += produto.rows[0].preco * item.quantidade;
      conferidos.push({ item, produto: produto.rows[0], lotes: lotes.rows });
    }

    // Grava a venda
    const venda = await cliente.query(
      'INSERT INTO vendas (operador, forma_pagamento, observacao, total) VALUES ($1, $2, $3, $4) RETURNING *',
      [operador, forma_pagamento, observacao, total.toFixed(2)]
    );
    const { id: vendaId, numero } = venda.rows[0];

    for (const { item, produto, lotes } of conferidos) {
      // Grava o item da venda
      const novoItem = await cliente.query(
        'INSERT INTO itens_venda (venda_id, produto_id, nome_produto, quantidade, preco_unitario, subtotal) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [vendaId, produto.id, produto.nome, item.quantidade, produto.preco, (produto.preco * item.quantidade).toFixed(2)]
      );

      // Tira dos lotes (o que vence primeiro sai antes) e guarda de qual lote saiu
      let falta = item.quantidade;
      const lotesUsados = [];
      for (const lote of lotes) {
        if (falta === 0) break;
        const tirar = Math.min(falta, lote.quantidade);
        await cliente.query(
          'UPDATE lotes SET quantidade = quantidade - $1, atualizado_em = NOW() WHERE id = $2',
          [tirar, lote.id]
        );
        await cliente.query(
          'INSERT INTO itens_venda_lotes (item_id, lote_id, quantidade) VALUES ($1, $2, $3)',
          [novoItem.rows[0].id, lote.id, tirar]
        );
        lotesUsados.push({ codigo: lote.codigo, quantidade: tirar });
        falta -= tirar;
      }

      // Baixa no estoque do produto e registra a saída no histórico
      await cliente.query(
        'UPDATE produtos SET quantidade = quantidade - $1, atualizado_em = NOW() WHERE id = $2',
        [item.quantidade, produto.id]
      );
      await cliente.query(
        "INSERT INTO movimentacoes (produto_id, tipo, quantidade, observacao, detalhe_lotes, venda_id) VALUES ($1, 'saida', $2, $3, $4, $5)",
        [produto.id, item.quantidade, 'Venda #' + numero, JSON.stringify(lotesUsados), vendaId]
      );
    }

    await cliente.query('COMMIT');
    res.status(201).json({ ...venda.rows[0], itens: itens.length });
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  } finally {
    cliente.release();
  }
}));

// POST /api/vendas/:id/cancelar - cancela a venda e devolve as unidades aos mesmos lotes
// A venda não é apagada: fica como "cancelada" e o estorno aparece nas movimentações.
rotas.post('/vendas/:id/cancelar', tratar(async (req, res) => {
  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');

    const venda = await cliente.query('SELECT * FROM vendas WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (venda.rows.length === 0) throw falha(404, 'Venda não encontrada.');
    if (venda.rows[0].status === 'cancelada') throw falha(409, 'Esta venda já foi cancelada.');

    const itens = await cliente.query('SELECT * FROM itens_venda WHERE venda_id = $1', [req.params.id]);
    for (const item of itens.rows) {
      // Devolve as unidades para os lotes de onde saíram
      const usados = await cliente.query(`
        SELECT il.lote_id, il.quantidade, l.codigo
        FROM itens_venda_lotes il
        JOIN lotes l ON l.id = il.lote_id
        WHERE il.item_id = $1`, [item.id]);
      for (const usado of usados.rows) {
        await cliente.query(
          'UPDATE lotes SET quantidade = quantidade + $1, atualizado_em = NOW() WHERE id = $2',
          [usado.quantidade, usado.lote_id]
        );
      }

      // Devolve ao estoque do produto e registra a entrada de estorno
      await cliente.query(
        'UPDATE produtos SET quantidade = quantidade + $1, atualizado_em = NOW() WHERE id = $2',
        [item.quantidade, item.produto_id]
      );
      const lotesDevolvidos = usados.rows.map((u) => ({ codigo: u.codigo, quantidade: u.quantidade }));
      await cliente.query(
        "INSERT INTO movimentacoes (produto_id, tipo, quantidade, observacao, detalhe_lotes, venda_id) VALUES ($1, 'entrada', $2, $3, $4, $5)",
        [item.produto_id, item.quantidade, 'Estorno da venda #' + venda.rows[0].numero, JSON.stringify(lotesDevolvidos), req.params.id]
      );
    }

    await cliente.query("UPDATE vendas SET status = 'cancelada', cancelada_em = NOW() WHERE id = $1", [req.params.id]);
    await cliente.query('COMMIT');
    res.status(200).json({ id: req.params.id, status: 'cancelada' });
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  } finally {
    cliente.release();
  }
}));

module.exports = rotas;
