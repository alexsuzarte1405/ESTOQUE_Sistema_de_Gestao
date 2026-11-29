# ESTOQUE - Sistema de Gestão

Projeto da OAT2 (parte B) de Desenvolvimento de APIs. Escolhemos o Projeto 3: controle de estoque para um pequeno comércio.

Dá para cadastrar categorias e produtos, registrar entradas e saídas, controlar a validade dos produtos por lote, fazer vendas e exportar a lista de produtos em CSV. Os dados ficam num banco PostgreSQL no Supabase.

Usamos Node.js com Express e o pacote pg para o banco. A página fica na pasta `public` e chama a API com `fetch`.

## Como rodar

1. No Supabase, abrir o SQL Editor e rodar o `sql/schema.sql` e depois o `sql/03_vendas.sql`.
2. Copiar o `.env.example`, renomear a cópia para `.env` e colocar a URL do banco.
3. No terminal, dentro da pasta do projeto, rodar `npm install` e depois `npm start`.
4. Abrir http://localhost:3000 no navegador.

No Windows também dá para abrir com dois cliques no `INICIAR-WINDOWS.bat`.

O `.env` tem a senha do banco, por isso ele está no `.gitignore` e não vai para o GitHub.

## Arquivos

- `server.js`: liga o servidor e trata os erros
- `src/`: conexão com o banco (`db.js`) e as rotas (`routes.js` e `sales.js`)
- `public/`: a página (HTML, CSS e JavaScript)
- `sql/`: criação das tabelas
- `requests.http`: testes das rotas

## Rotas

Os ids são UUID gerados pelo banco. Nos exemplos eles estão encurtados ("c1...", "p1...").

| Método | Rota | Descrição | Exemplo de corpo | Exemplo de resposta |
|---|---|---|---|---|
| GET | /api/saude | Mostra se o servidor está no ar | - | 200 `{"status":"ok","bancoConfigurado":true}` |
| GET | /api/categorias | Lista as categorias (dá para buscar com `?busca=`) | - | 200 `[{"id":"c1...","nome":"Bebidas","descricao":"Água e suco"}]` |
| GET | /api/categorias/:id | Busca uma categoria | - | 200 `{"id":"c1...","nome":"Bebidas"}` ou 404 |
| POST | /api/categorias | Cria uma categoria | `{"nome":"Bebidas","descricao":"Água e suco"}` | 201 `{"id":"c1...","nome":"Bebidas"}` ou 409 se o nome já existe |
| PUT | /api/categorias/:id | Altera uma categoria | `{"nome":"Bebidas geladas","descricao":""}` | 200 `{"id":"c1...","nome":"Bebidas geladas"}` |
| DELETE | /api/categorias/:id | Exclui uma categoria | - | 204, ou 409 se a categoria tiver produtos |
| GET | /api/produtos | Lista os produtos (filtros: `?estoqueBaixo=true`, `?categoria=id` e `?busca=`) | - | 200 `[{"id":"p1...","nome":"Arroz 5 kg","preco":27.9,"quantidade":3,"estoque_minimo":5,"estoque_baixo":true}]` |
| GET | /api/produtos/:id | Busca um produto | - | 200 `{"id":"p1...","nome":"Arroz 5 kg"}` ou 404 |
| POST | /api/produtos | Cadastra um produto. A quantidade inicial vira o primeiro lote | `{"nome":"Arroz 5 kg","categoria_id":"c1...","preco":27.9,"quantidade":10,"estoque_minimo":5,"lote_codigo":"L1","validade":"2027-06-30"}` | 201 `{"id":"p1...","nome":"Arroz 5 kg","quantidade":10}` ou 400 se o preço for negativo |
| PUT | /api/produtos/:id | Altera nome, categoria, preço e estoque mínimo | `{"nome":"Arroz 5 kg","categoria_id":"c1...","preco":29.9,"estoque_minimo":5}` | 200 `{"id":"p1...","preco":29.9}` |
| DELETE | /api/produtos/:id | Exclui um produto | - | 204, ou 409 se o produto já teve movimentação ou venda |
| GET | /api/produtos/:id/movimentacoes | Histórico de entradas e saídas do produto | - | 200 `[{"tipo":"saida","quantidade":3,"observacao":"Venda #1"}]` |
| GET | /api/lotes | Lista os lotes e a situação da validade (dá para filtrar com `?produto=id`) | - | 200 `[{"codigo":"L1","validade":"2026-12-20","quantidade":10,"situacao":"proximo","dias_restantes":20}]` |
| PATCH | /api/lotes/:id | Muda o código e a validade de um lote | `{"codigo":"L1","validade":"2027-01-10"}` | 200 `{"id":"l1...","codigo":"L1","validade":"2027-01-10"}` |
| GET | /api/movimentacoes | Lista as entradas e saídas (dá para filtrar com `?tipo=saida`) | - | 200 `[{"produto_nome":"Arroz 5 kg","tipo":"saida","quantidade":3}]` |
| POST | /api/movimentacoes | Registra entrada ou saída e atualiza a quantidade do produto | `{"produto_id":"p1...","tipo":"saida","quantidade":3}` | 201 `{"tipo":"saida","quantidade":3,"saldo_atual":7}` ou 400 se faltar saldo |
| GET | /api/vendas | Lista as vendas (dá para filtrar com `?status=cancelada`) | - | 200 `[{"numero":"1","total":83.7,"status":"concluida","unidades":3}]` |
| GET | /api/vendas/:id | Mostra uma venda com os itens e os lotes usados | - | 200 `{"numero":"1","itens":[{"nome_produto":"Arroz 5 kg","quantidade":3}]}` |
| POST | /api/vendas | Faz a venda e dá baixa no estoque | `{"itens":[{"produto_id":"p1...","quantidade":3}],"operador":"Caixa 1","forma_pagamento":"pix"}` | 201 `{"numero":"1","total":83.7,"status":"concluida"}` ou 409 se faltar saldo |
| POST | /api/vendas/:id/cancelar | Cancela a venda e devolve as unidades ao estoque | - | 200 `{"id":"v1...","status":"cancelada"}` ou 409 se já estava cancelada |

Na entrada é preciso mandar também o lote: `{"produto_id":"p1...","tipo":"entrada","quantidade":5,"lote_codigo":"L2","validade":"2027-01-15"}`.

Códigos usados: 200 (ok), 201 (criado), 204 (excluído), 400 (dado inválido), 404 (não encontrado), 409 (conflito) e 500 (erro no servidor).

## Regras

- A entrada soma na quantidade do produto e a saída diminui. Se a saída for maior que o saldo, a API responde 400 e o estoque não fica negativo.
- Preço e quantidade não podem ser negativos (400).
- Um produto pode ter vários lotes com validades diferentes. Na saída e na venda sai primeiro o lote que vence antes, e lote vencido não sai.
- Não dá para repetir o nome de uma categoria, excluir categoria que tem produtos nem excluir produto que já teve movimentação (409).
- Venda maior que o saldo dá 409. Cancelar a venda devolve as unidades para os mesmos lotes.
- Produto com quantidade igual ou menor que o estoque mínimo aparece em vermelho na lista.

## Testes

O `requests.http` tem um teste para cada rota, inclusive os erros 400, 404 e 409. Para usar, instale a extensão REST Client no VS Code e clique em "Send Request" de cima para baixo.
