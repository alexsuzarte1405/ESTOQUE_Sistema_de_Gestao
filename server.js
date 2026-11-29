// Carrega as variaveis de ambiente guardadas no arquivo .env.
require('dotenv').config();
// Importa o framework Express, responsavel pelo servidor HTTP.
const express = require('express');
// Importa utilitarios nativos para construir caminhos de arquivos.
const path = require('path');
// Instancia a aplicacao Express.
const app = express();
// Lê a porta de configuracao ou utiliza a porta 3000.
const port = Number(process.env.PORT || 3000);
// Converte os corpos JSON recebidos nas requisicoes HTTP para objetos JavaScript.
app.use(express.json({ limit: '30kb' }));
// Disponibiliza os arquivos da interface web pela pasta public.
app.use(express.static(path.join(__dirname, 'public')));
// Responde a verificacoes simples de disponibilidade do servidor.
app.get('/api/saude', (_req, res) => res.status(200).json({ status: 'ok', bancoConfigurado: Boolean(process.env.DATABASE_URL) }));
// Importa as rotas REST dos recursos categorias, produtos e movimentacoes.
const rotas = require('./src/routes');
// Aplica as rotas REST sob o prefixo /api.
app.use('/api', rotas);
// Habilita o modulo de vendas integrado ao estoque e ao banco de dados.
app.use('/api', require('./src/sales'));
// Retorna 404 quando uma rota de API nao existir.
app.use('/api', (_req, res) => res.status(404).json({ erro: 'Rota nao encontrada.' }));
// Trata erros de sintaxe JSON e excecoes inesperadas sem expor credenciais.
app.use((erro, _req, res, _next) => {
  // Identifica requisicoes com formato JSON invalido.
  if (erro instanceof SyntaxError && erro.status === 400 && 'body' in erro) return res.status(400).json({ erro: 'JSON invalido no corpo da requisicao.' });
  // Registra apenas a mensagem tecnica no terminal do servidor.
  console.error('Erro no servidor:', erro.message);
  // Trata conflitos com restricoes de unicidade do PostgreSQL.
  if (erro.code === '23505') return res.status(409).json({ erro: 'Ja existe um registro com estes dados.' });
  // Trata referencias impedidas por outras entidades relacionadas.
  if (erro.code === '23503') return res.status(409).json({ erro: 'Registro possui vinculos e nao pode ser removido.' });
  // Trata valores incompatíveis com formatos esperados pelo banco.
  if (erro.code === '22P02') return res.status(400).json({ erro: 'Identificador ou valor invalido.' });
  // Devolve erro generico para nao divulgar a configuracao interna.
  return res.status(500).json({ erro: 'Erro interno. Verifique o servidor e a conexao com o banco.' });
});
// Inicia o servidor e permite ao navegador acessar localhost:3000.
app.listen(port, () => console.log(`Estoque disponivel em http://localhost:${port}`));
