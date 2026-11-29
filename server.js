// Lê o arquivo .env (URL do banco, porta e SSL)
require('dotenv').config();

// Importa o Express e o path (para achar a pasta public)
const express = require('express');
const path = require('path');

// Cria o servidor
const app = express();

// Permite ler o JSON enviado no corpo das requisições (req.body)
app.use(express.json());

// Mostra o site que está na pasta public
app.use(express.static(path.join(__dirname, 'public')));

// Rota para conferir se o servidor está no ar
app.get('/api/saude', (req, res) => {
  res.status(200).json({ status: 'ok', bancoConfigurado: Boolean(process.env.DATABASE_URL) });
});

// Rotas da API: categorias, produtos, lotes e movimentações (routes.js) e vendas (sales.js)
app.use('/api', require('./src/routes'));
app.use('/api', require('./src/sales'));

// Rota da API que não existe: 404
app.use('/api', (req, res) => {
  res.status(404).json({ erro: 'Rota não encontrada.' });
});

// Tratamento de erros: transforma cada erro em uma resposta com o código certo
app.use((erro, req, res, next) => {
  console.error(erro.message);

  // JSON mal escrito no corpo da requisição
  if (erro.type === 'entity.parse.failed') {
    return res.status(400).json({ erro: 'JSON inválido.' });
  }
  // Erros das próprias rotas, com o código já definido (ex.: saldo insuficiente)
  if (erro.status) {
    return res.status(erro.status).json({ erro: erro.message });
  }
  // Valor em formato errado (id que não é UUID, data inválida, texto grande demais...)
  if (String(erro.code).startsWith('22')) {
    return res.status(400).json({ erro: 'Algum valor está em formato inválido.' });
  }
  // Valor repetido (ex.: duas categorias com o mesmo nome)
  if (erro.code === '23505') {
    return res.status(409).json({ erro: 'Já existe um registro com esses dados.' });
  }
  // Registro ligado a outro (ex.: excluir categoria que tem produtos)
  if (erro.code === '23503') {
    if (req.method === 'DELETE') {
      return res.status(409).json({ erro: 'Este registro tem vínculos e não pode ser excluído.' });
    }
    return res.status(409).json({ erro: 'A categoria ou o produto informado não existe.' });
  }
  // Qualquer outro erro (ex.: banco fora do ar)
  res.status(500).json({ erro: 'Erro no servidor. Verifique a conexão com o banco.' });
});

// Liga o servidor na porta do .env ou na 3000
const porta = process.env.PORT || 3000;
app.listen(porta, () => console.log(`Servidor rodando em http://localhost:${porta}`))
  .on('error', (erro) => console.log('Não foi possível ligar o servidor:', erro.message));
