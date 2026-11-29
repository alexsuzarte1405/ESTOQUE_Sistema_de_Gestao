// Rotas de categorias, produtos, lotes e movimentações.
// Cada rota pega os dados, confere, usa o banco e responde com um código de status.
const { Router } = require('express');
const db = require('./db');

const rotas = Router();

// O Express 4 não pega sozinho os erros das funções async: isto manda o erro para o server.js
const tratar = (funcao) => (req, res, next) => funcao(req, res, next).catch(next);

// Cria um erro com código HTTP. Usado dentro das transações:
// o catch desfaz tudo (ROLLBACK) e o server.js responde com esse código.
function falha(status, mensagem) {
  const erro = new Error(mensagem);
  erro.status = status;
  return erro;
}

// Confere se o valor é um número inteiro maior ou igual a zero
function inteiroValido(valor) {
  return valor !== '' && valor !== null && Number.isInteger(Number(valor)) && Number(valor) >= 0;
}

// SQL dos produtos com o nome da categoria e o alerta de estoque baixo
const sqlProdutos = `
  SELECT p.*, c.nome AS categoria_nome, (p.quantidade <= p.estoque_minimo) AS estoque_baixo
  FROM produtos p
  JOIN categorias c ON c.id = p.categoria_id`;

// CATEGORIAS

// GET /api/categorias - lista as categorias (?busca= filtra pelo nome)
rotas.get('/categorias', tratar(async (req, res) => {
  const busca = '%' + (req.query.busca || '') + '%';
  const resultado = await db.query('SELECT * FROM categorias WHERE nome ILIKE $1 ORDER BY nome', [busca]);
  res.status(200).json(resultado.rows);
}));

// GET /api/categorias/:id - busca uma categoria pelo id
rotas.get('/categorias/:id', tratar(async (req, res) => {
  const resultado = await db.query('SELECT * FROM categorias WHERE id = $1', [req.params.id]);
  if (resultado.rows.length === 0) return res.status(404).json({ erro: 'Categoria não encontrada.' });
  res.status(200).json(resultado.rows[0]);
}));

// POST /api/categorias - cria uma categoria (nome repetido vira 409 no server.js)
rotas.post('/categorias', tratar(async (req, res) => {
  const nome = String(req.body.nome || '').trim();
  const descricao = String(req.body.descricao || '').trim();
  if (!nome) return res.status(400).json({ erro: 'Informe o nome da categoria.' });

  const resultado = await db.query(
    'INSERT INTO categorias (nome, descricao) VALUES ($1, $2) RETURNING *',
    [nome, descricao]
  );
  res.status(201).json(resultado.rows[0]);
}));

// PUT /api/categorias/:id - altera uma categoria
rotas.put('/categorias/:id', tratar(async (req, res) => {
  const nome = String(req.body.nome || '').trim();
  const descricao = String(req.body.descricao || '').trim();
  if (!nome) return res.status(400).json({ erro: 'Informe o nome da categoria.' });

  const resultado = await db.query(
    'UPDATE categorias SET nome = $1, descricao = $2 WHERE id = $3 RETURNING *',
    [nome, descricao, req.params.id]
  );
  if (resultado.rows.length === 0) return res.status(404).json({ erro: 'Categoria não encontrada.' });
  res.status(200).json(resultado.rows[0]);
}));

// DELETE /api/categorias/:id - exclui uma categoria
// Se ela tiver produtos, o banco não deixa e o server.js responde 409
rotas.delete('/categorias/:id', tratar(async (req, res) => {
  const resultado = await db.query('DELETE FROM categorias WHERE id = $1', [req.params.id]);
  if (resultado.rowCount === 0) return res.status(404).json({ erro: 'Categoria não encontrada.' });
  res.status(204).end();
}));

// PRODUTOS

// GET /api/produtos - lista os produtos
// Filtros por query string: ?estoqueBaixo=true (ou false), ?categoria=ID e ?busca=texto
rotas.get('/produtos', tratar(async (req, res) => {
  const resultado = await db.query(sqlProdutos + ' ORDER BY p.nome');
  let produtos = resultado.rows;
  const { estoqueBaixo, categoria, busca } = req.query;

  if (estoqueBaixo === 'true') produtos = produtos.filter((p) => p.estoque_baixo);
  if (estoqueBaixo === 'false') produtos = produtos.filter((p) => !p.estoque_baixo);
  if (categoria) produtos = produtos.filter((p) => p.categoria_id === categoria);
  if (busca) produtos = produtos.filter((p) => p.nome.toLowerCase().includes(busca.toLowerCase()));

  res.status(200).json(produtos);
}));

// GET /api/produtos/:id - busca um produto pelo id
rotas.get('/produtos/:id', tratar(async (req, res) => {
  const resultado = await db.query(sqlProdutos + ' WHERE p.id = $1', [req.params.id]);
  if (resultado.rows.length === 0) return res.status(404).json({ erro: 'Produto não encontrado.' });
  res.status(200).json(resultado.rows[0]);
}));

// POST /api/produtos - cadastra um produto
// Se tiver quantidade inicial, cria também o primeiro lote (os dois numa transação)
rotas.post('/produtos', tratar(async (req, res) => {
  const nome = String(req.body.nome || '').trim();
  const { categoria_id, preco, quantidade = 0, estoque_minimo = 0, validade } = req.body;
  const loteCodigo = String(req.body.lote_codigo || '').trim() || 'SALDO-INICIAL';

  if (!nome || !categoria_id || preco === undefined || preco === '') {
    return res.status(400).json({ erro: 'Informe nome, categoria e preço.' });
  }
  if (Number(preco) < 0 || !inteiroValido(quantidade) || !inteiroValido(estoque_minimo)) {
    return res.status(400).json({ erro: 'Preço e quantidades não podem ser negativos.' });
  }

  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');
    const produto = await cliente.query(
      'INSERT INTO produtos (nome, categoria_id, preco, quantidade, estoque_minimo) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [nome, categoria_id, preco, quantidade, estoque_minimo]
    );
    if (Number(quantidade) > 0) {
      await cliente.query(
        'INSERT INTO lotes (produto_id, codigo, quantidade, validade) VALUES ($1, $2, $3, $4)',
        [produto.rows[0].id, loteCodigo, quantidade, validade || null]
      );
    }
    await cliente.query('COMMIT');
    res.status(201).json(produto.rows[0]);
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  } finally {
    cliente.release();
  }
}));

// PUT /api/produtos/:id - altera os dados do produto (a quantidade só muda pelas movimentações)
rotas.put('/produtos/:id', tratar(async (req, res) => {
  const nome = String(req.body.nome || '').trim();
  const { categoria_id, preco, estoque_minimo = 0 } = req.body;

  if (!nome || !categoria_id || preco === undefined || preco === '') {
    return res.status(400).json({ erro: 'Informe nome, categoria e preço.' });
  }
  if (Number(preco) < 0 || !inteiroValido(estoque_minimo)) {
    return res.status(400).json({ erro: 'Preço e estoque mínimo não podem ser negativos.' });
  }

  const resultado = await db.query(
    'UPDATE produtos SET nome = $1, categoria_id = $2, preco = $3, estoque_minimo = $4, atualizado_em = NOW() WHERE id = $5 RETURNING *',
    [nome, categoria_id, preco, estoque_minimo, req.params.id]
  );
  if (resultado.rows.length === 0) return res.status(404).json({ erro: 'Produto não encontrado.' });
  res.status(200).json(resultado.rows[0]);
}));

// DELETE /api/produtos/:id - exclui um produto junto com os lotes dele
// Se o produto já teve movimentação ou venda, o banco não deixa e o server.js responde 409
rotas.delete('/produtos/:id', tratar(async (req, res) => {
  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');
    await cliente.query('DELETE FROM lotes WHERE produto_id = $1', [req.params.id]);
    const resultado = await cliente.query('DELETE FROM produtos WHERE id = $1', [req.params.id]);
    if (resultado.rowCount === 0) throw falha(404, 'Produto não encontrado.');
    await cliente.query('COMMIT');
    res.status(204).end();
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  } finally {
    cliente.release();
  }
}));

// GET /api/produtos/:id/movimentacoes - histórico de entradas e saídas de um produto
rotas.get('/produtos/:id/movimentacoes', tratar(async (req, res) => {
  const produto = await db.query('SELECT id FROM produtos WHERE id = $1', [req.params.id]);
  if (produto.rows.length === 0) return res.status(404).json({ erro: 'Produto não encontrado.' });

  const resultado = await db.query(
    'SELECT * FROM movimentacoes WHERE produto_id = $1 ORDER BY data DESC',
    [req.params.id]
  );
  res.status(200).json(resultado.rows);
}));

// LOTES (validades)

// GET /api/lotes - lista os lotes com a situação da validade
// ?dias=30 define o que é "vence em breve" e ?produto=ID filtra por produto
rotas.get('/lotes', tratar(async (req, res) => {
  const dias = Number(req.query.dias || 30);
  const resultado = await db.query(`
    SELECT l.*, p.nome AS produto_nome,
      CASE
        WHEN l.quantidade = 0 THEN 'esgotado'
        WHEN l.validade IS NULL THEN 'sem_data'
        WHEN l.validade < CURRENT_DATE THEN 'vencido'
        WHEN l.validade <= CURRENT_DATE + $1::int THEN 'proximo'
        ELSE 'em_dia'
      END AS situacao,
      l.validade - CURRENT_DATE AS dias_restantes
    FROM lotes l
    JOIN produtos p ON p.id = l.produto_id
    ORDER BY l.quantidade = 0, l.validade NULLS LAST, p.nome, l.codigo`, [dias]);

  let lotes = resultado.rows;
  if (req.query.produto) lotes = lotes.filter((l) => l.produto_id === req.query.produto);
  res.status(200).json(lotes);
}));

// PATCH /api/lotes/:id - muda só o código e a validade do lote
rotas.patch('/lotes/:id', tratar(async (req, res) => {
  const codigo = String(req.body.codigo || '').trim();
  if (!codigo) return res.status(400).json({ erro: 'Informe o código do lote.' });

  const resultado = await db.query(
    'UPDATE lotes SET codigo = $1, validade = $2, atualizado_em = NOW() WHERE id = $3 RETURNING *',
    [codigo, req.body.validade || null, req.params.id]
  );
  if (resultado.rows.length === 0) return res.status(404).json({ erro: 'Lote não encontrado.' });
  res.status(200).json(resultado.rows[0]);
}));

// MOVIMENTAÇÕES

// GET /api/movimentacoes - últimas 300 entradas e saídas (?tipo=entrada|saida e ?produto=ID)
rotas.get('/movimentacoes', tratar(async (req, res) => {
  const resultado = await db.query(`
    SELECT m.*, p.nome AS produto_nome
    FROM movimentacoes m
    JOIN produtos p ON p.id = m.produto_id
    ORDER BY m.data DESC
    LIMIT 300`);

  let lista = resultado.rows;
  if (req.query.tipo) lista = lista.filter((m) => m.tipo === req.query.tipo);
  if (req.query.produto) lista = lista.filter((m) => m.produto_id === req.query.produto);
  res.status(200).json(lista);
}));

// POST /api/movimentacoes - registra uma entrada ou uma saída
// Entrada: soma no lote informado (ou cria o lote).
// Saída: tira primeiro dos lotes válidos que vencem antes (FEFO). Lote vencido não sai.
// Tudo numa transação: se algo falhar, nada é gravado.
rotas.post('/movimentacoes', tratar(async (req, res) => {
  const { produto_id, tipo, validade } = req.body;
  const quantidade = Number(req.body.quantidade);
  const loteCodigo = String(req.body.lote_codigo || '').trim();
  const observacao = String(req.body.observacao || '').trim();

  // Confere os dados
  if (!produto_id || (tipo !== 'entrada' && tipo !== 'saida')) {
    return res.status(400).json({ erro: 'Informe o produto e o tipo (entrada ou saida).' });
  }
  if (!Number.isInteger(quantidade) || quantidade <= 0) {
    return res.status(400).json({ erro: 'A quantidade deve ser um número inteiro maior que zero.' });
  }
  if (tipo === 'entrada' && !loteCodigo) {
    return res.status(400).json({ erro: 'Na entrada, informe o código do lote.' });
  }

  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');

    // Busca o produto (FOR UPDATE trava a linha até o fim da transação)
    const produto = await cliente.query('SELECT * FROM produtos WHERE id = $1 FOR UPDATE', [produto_id]);
    if (produto.rows.length === 0) throw falha(404, 'Produto não encontrado.');

    let lotesUsados = [];
    if (tipo === 'entrada') {
      // Entrada: soma no lote com esse código ou cria um lote novo
      const lote = await cliente.query(
        'SELECT * FROM lotes WHERE produto_id = $1 AND codigo = $2 FOR UPDATE',
        [produto_id, loteCodigo]
      );
      if (lote.rows.length > 0) {
        if (lote.rows[0].validade !== (validade || null)) {
          throw falha(409, 'Esse lote já existe com outra validade. Use outro código ou edite a validade.');
        }
        await cliente.query(
          'UPDATE lotes SET quantidade = quantidade + $1, atualizado_em = NOW() WHERE id = $2',
          [quantidade, lote.rows[0].id]
        );
      } else {
        await cliente.query(
          'INSERT INTO lotes (produto_id, codigo, validade, quantidade) VALUES ($1, $2, $3, $4)',
          [produto_id, loteCodigo, validade || null, quantidade]
        );
      }
      lotesUsados = [{ codigo: loteCodigo, quantidade }];
    } else {
      // Saída: lotes com saldo e dentro da validade, do que vence primeiro para o último
      const lotes = await cliente.query(`
        SELECT * FROM lotes
        WHERE produto_id = $1 AND quantidade > 0 AND (validade IS NULL OR validade >= CURRENT_DATE)
        ORDER BY validade NULLS LAST, criado_em
        FOR UPDATE`, [produto_id]);

      let falta = quantidade;
      for (const lote of lotes.rows) {
        if (falta === 0) break;
        const tirar = Math.min(falta, lote.quantidade);
        await cliente.query(
          'UPDATE lotes SET quantidade = quantidade - $1, atualizado_em = NOW() WHERE id = $2',
          [tirar, lote.id]
        );
        lotesUsados.push({ codigo: lote.codigo, quantidade: tirar });
        falta -= tirar;
      }
      // Regra: a saída não pode ser maior que o saldo válido (400)
      if (falta > 0) throw falha(400, 'Saldo insuficiente. Lotes vencidos não podem sair: confira as validades.');
    }

    // Atualiza a quantidade do produto (entrada soma, saída subtrai)
    const diferenca = tipo === 'entrada' ? quantidade : -quantidade;
    const atualizado = await cliente.query(
      'UPDATE produtos SET quantidade = quantidade + $1, atualizado_em = NOW() WHERE id = $2 RETURNING quantidade',
      [diferenca, produto_id]
    );

    // Grava a movimentação com os lotes usados
    const movimentacao = await cliente.query(
      'INSERT INTO movimentacoes (produto_id, tipo, quantidade, observacao, detalhe_lotes) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [produto_id, tipo, quantidade, observacao, JSON.stringify(lotesUsados)]
    );

    await cliente.query('COMMIT');
    res.status(201).json({ ...movimentacao.rows[0], saldo_atual: atualizado.rows[0].quantidade });
  } catch (erro) {
    await cliente.query('ROLLBACK');
    throw erro;
  } finally {
    cliente.release();
  }
}));

module.exports = rotas;
