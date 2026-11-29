# Estoque — OAT2 Parte B | Desenvolvimento de APIs

Aplicação web *Mobile First* para controle de estoque de pequenos comércios, desenvolvida com **Node.js, Express, PostgreSQL na nuvem (Supabase ou equivalente), HTML, CSS e JavaScript puro**. A interface acessa a própria API REST por `fetch` e atualiza o DOM dinamicamente.

## Escopo do projeto

- **Categorias**: criar, listar, buscar por ID, editar e excluir categorias.
- **Produtos**: cadastrar com categoria, preço, quantidade inicial e estoque mínimo; listar, filtrar, consultar, editar e excluir.
- **Movimentações**: registrar **entradas e saídas** com histórico. Cada operação altera o saldo do produto automaticamente em transação SQL.
- **Regras de negócio**: impedir saldo negativo (HTTP 400); impedir exclusão de categorias com produtos e produtos com movimentações (HTTP 409); impedir valores negativos; impedir categoria duplicada (HTTP 409); validar requisições e IDs.
- **Indicadores**: número de produtos, alertas de estoque baixo, valor atual do estoque e movimentações.
- **Filtros**: `/api/produtos?estoqueBaixo=true`, `/api/produtos?categoria=UUID`, `/api/produtos?busca=...`, `/api/movimentacoes?tipo=entrada`.

## Requisitos

- Node.js 18 ou superior (recomendado LTS).
- Conta gratuita em um serviço PostgreSQL hospedado na nuvem, como Supabase.
- Conexão com internet para acessar o banco de dados.

## 1. Criar banco PostgreSQL no Supabase

1. Acesse https://supabase.com/ e crie um projeto (guarde a senha em local seguro).
2. No painel do projeto, abra **SQL Editor** e execute todo o arquivo [`sql/schema.sql`](sql/schema.sql) para criar `categorias`, `produtos` e `movimentacoes`.
3. Encontre a **connection string PostgreSQL URI** nas configurações de banco do projeto. Se sua rede usa IPv4, utilize o **Session pooler** quando indicado pelo serviço.
4. Copie `.env.example` para um novo arquivo chamado `.env` na raiz do projeto e substitua `DATABASE_URL` pela URI real, com senha correta. Caso a senha tenha caracteres especiais, faça *percent-encoding* conforme exigido pela URI.
5. Deixe `DB_SSL=true` para conexões PostgreSQL que exigem TLS (como Supabase).
6. **Não envie `.env` ao GitHub nem ao professor.** O `.gitignore` já bloqueia esse arquivo. Envie somente `.env.example`.

> **Importante:** o projeto utiliza o driver `pg` conectado diretamente ao Postgres hospedado. Ele não usa credenciais públicas de navegador nem o cliente JavaScript da API Supabase. A `DATABASE_URL` permanece **somente no servidor**. O banco precisa ser criado e configurado na sua conta antes do teste completo.

## 2. Instalar e executar

```bash
npm install
npm start
```

Acesse **http://localhost:3000** no navegador. Durante o desenvolvimento, também é possível usar `npm run dev`.

No Windows, você pode executar `INICIAR-WINDOWS.bat`. Ele instala as dependências, se necessário, inicia o servidor e abre o navegador. Se o painel informar **Banco indisponível**, revise o `.env`, a conectividade e a execução do SQL.

Para confirmar que o servidor está ativo: http://localhost:3000/api/saude

## 3. Como testar o sistema na interface

1. Abra **Categorias → Nova** e cadastre `Bebidas`.
2. Abra **Produtos → Adicionar produto** e cadastre `Água mineral 500 ml`, categoria `Bebidas`, preço `2.50`, quantidade inicial `10` e estoque mínimo `5`.
3. Abra **Movimentações → Registrar**, escolha `Saída`, quantidade `6` e confirme. O saldo passa de 10 para 4, e o produto aparece em **Estoque baixo**.
4. Tente registrar outra saída de `10` unidades: o servidor deve retornar **400 — Estoque insuficiente**.
5. Registre entrada de `20` unidades: o saldo passa de 4 para 24 e o alerta desaparece.
6. Edite o nome e o preço do produto. Abra **Histórico** para visualizar suas movimentações.
7. Tente excluir a categoria enquanto o produto estiver cadastrado: a API retorna **409**. Isso protege os vínculos.
8. Confirme os dados no painel do Supabase (**Table Editor**), reinicie o servidor e atualize o navegador para comprovar a **persistência na nuvem**.

**Atenção sobre exclusão:** a exclusão de produtos com movimentações é impedida (409) para preservar a integridade do histórico. Para demonstrar um DELETE bem-sucedido, cadastre um segundo produto sem movimentações e exclua-o. Para DELETE de categoria, crie outra categoria sem produtos e exclua-a.

## 4. Arquitetura

```text
Navegador (HTML + CSS + JS)
  └── fetch('/api/...')
        └── Express (server.js)
              └── Rotas REST (src/routes.js)
                    └── driver pg (src/db.js)
                          └── PostgreSQL hospedado na nuvem
```

Os IDs das entidades são UUID. As relações usam chaves estrangeiras. As movimentações são registradas com `BEGIN`, `SELECT ... FOR UPDATE`, `UPDATE` e `COMMIT`: evita saídas simultâneas deixando o estoque negativo e garante que atualização do saldo e inclusão do histórico aconteçam juntas.

## 5. Tabela de endpoints REST

`UUID` nos exemplos abaixo representa o ID real retornado pelo banco. Os endpoints recebem e devolvem JSON, salvo DELETE com status 204 (sem conteúdo).

| Método | Endpoint | Descrição | Exemplo de corpo JSON | Exemplo de resposta |
|---|---|---|---|---|
| GET | `/api/saude` | Confere servidor | — | `{"status":"ok","bancoConfigurado":true}` |
| GET | `/api/categorias` | Lista categorias, opcional `?busca=...` | — | `[{"id":"UUID","nome":"Bebidas",...}]` |
| GET | `/api/categorias/:id` | Busca categoria | — | `{"id":"UUID","nome":"Bebidas",...}` |
| POST | `/api/categorias` | Cria categoria | `{"nome":"Bebidas","descricao":"Sucos e água"}` | `201` + objeto da categoria |
| PUT | `/api/categorias/:id` | Atualiza categoria | `{"nome":"Bebidas geladas","descricao":"..."}` | `200` + objeto atualizado |
| DELETE | `/api/categorias/:id` | Exclui categoria sem produtos | — | `204` sem corpo; `409` se vinculada |
| GET | `/api/produtos` | Lista produtos e permite filtros | — | `[...produtos]` |
| GET | `/api/produtos?estoqueBaixo=true` | Lista itens no mínimo ou abaixo | — | `[...produtos]` |
| GET | `/api/produtos?categoria=UUID&busca=agua` | Filtra por categoria e texto | — | `[...produtos]` |
| GET | `/api/produtos/:id` | Busca produto | — | `{"id":"UUID","nome":"Água",...}` |
| POST | `/api/produtos` | Cadastra produto | `{"nome":"Água 500ml","categoria_id":"UUID","preco":2.5,"quantidade":10,"estoque_minimo":5}` | `201` + produto criado |
| PUT | `/api/produtos/:id` | Edita dados sem alterar saldo | `{"nome":"Água sem gás","categoria_id":"UUID","preco":2.8,"estoque_minimo":5}` | `200` + produto atualizado |
| DELETE | `/api/produtos/:id` | Exclui produto sem movimentações | — | `204`; ou `409` com histórico |
| GET | `/api/produtos/:id/movimentacoes` | Histórico de um produto | — | `[...movimentações]` |
| GET | `/api/movimentacoes` | Lista 300 movimentos mais recentes, aceita `?tipo=entrada&produto=UUID` | — | `[...movimentações]` |
| POST | `/api/movimentacoes` | Registra entrada ou saída e atualiza saldo | `{"produto_id":"UUID","tipo":"saida","quantidade":2,"observacao":"Venda"}` | `201` + movimento e `saldo_atual` |

### Exemplos práticos (Postman, Insomnia ou arquivo `.http`)

```http
### GET - buscar categorias
GET http://localhost:3000/api/categorias

### POST - criar categoria
POST http://localhost:3000/api/categorias
Content-Type: application/json

{"nome":"Bebidas","descricao":"Itens para beber"}

### POST - criar produto (substitua os UUIDs)
POST http://localhost:3000/api/produtos
Content-Type: application/json

{"nome":"Água 500ml","categoria_id":"COLE-UUID-DA-CATEGORIA","preco":2.50,"quantidade":10,"estoque_minimo":5}

### POST - saída indevida: exemplo de erro 400 se o saldo for menor que 999
POST http://localhost:3000/api/movimentacoes
Content-Type: application/json

{"produto_id":"COLE-UUID-DO-PRODUTO","tipo":"saida","quantidade":999}

### GET - filtro por estoque baixo
GET http://localhost:3000/api/produtos?estoqueBaixo=true

### GET - recurso por id
GET http://localhost:3000/api/produtos/COLE-UUID-DO-PRODUTO

### PUT - editar produto (sem mudar quantidade)
PUT http://localhost:3000/api/produtos/COLE-UUID-DO-PRODUTO
Content-Type: application/json

{"nome":"Água mineral sem gás","categoria_id":"COLE-UUID-DA-CATEGORIA","preco":2.80,"estoque_minimo":5}

### DELETE - remover um produto sem histórico
DELETE http://localhost:3000/api/produtos/COLE-UUID-DO-PRODUTO
```

### Respostas HTTP

| Status | Quando é usado |
|---|---|
| **200 OK** | Consulta ou edição bem-sucedida |
| **201 Created** | Registro criado |
| **204 No Content** | Exclusão bem-sucedida |
| **400 Bad Request** | ID/corpo inválido, números negativos, estoque insuficiente |
| **404 Not Found** | Categoria ou produto não encontrado |
| **409 Conflict** | Nome duplicado, exclusão de registro com vínculos |
| **500 Internal Server Error** | Falha inesperada no servidor ou banco |

## 6. Organização de arquivos

```text
estoque/
├── server.js             # Servidor Express com comentários
├── src/
│   ├── routes.js         # Endpoints REST e validações
│   ├── db.js             # Conexão PostgreSQL
│   └── sales.js          # Transações de vendas, histórico e estorno
├── sql/
│   ├── schema.sql        # Tabelas, vínculos e índices do banco
│   ├── 02_controle_validade.sql # Migração de lotes (legado)
│   └── 03_vendas.sql     # Migração obrigatória do módulo Vendas
├── public/
│   ├── index.html        # Estrutura mobile first
│   ├── style.css         # Layout responsivo
│   ├── app.js            # Requisições fetch e atualização do DOM
│   └── sales.js          # Interface do PDV, carrinho e vendas
├── .env.example          # Modelo de configuração, sem segredos
├── .gitignore            # Proteção de credenciais
├── INICIAR-WINDOWS.bat    # Inicializador do Windows
├── requests.http         # Testes manuais da API
├── package.json          # Dependências Node.js
└── README.md             # Documentação
```

## 7. Enviar ao GitHub e apresentar

1. Informe ao professor integrantes do trio e a escolha **Projeto 3 — Estoque**.
2. Inicialize um repositório Git e envie o código (`.env` e `node_modules` devem ficar de fora).
3. Compartilhe o link do GitHub até **30 de novembro de 2026**.
4. Apresentação presencial em **30/11/2026**, duração **10 a 15 minutos**, com participação de todos os integrantes.
5. Demonstre: cadastro pela interface → linha aparece no **Table Editor do banco na nuvem** → edição → exclusão de item que possa ser excluído → teste de rota e erro 400/404/409 no Postman/Insomnia.
6. Opcional: hospede também a API em Render/Railway para acesso público.

## 8. Segurança e limitações

- A senha do banco fica no `.env` e só é lida no Node.js. Nunca é enviada ao navegador.
- Consultas SQL usam parâmetros `$1`, `$2` etc., reduzindo risco de SQL injection.
- O exemplo é **acadêmico**: não possui autenticação, permissões por usuário nem trilha de auditoria. Para uso real, implementar autenticação, autorização, backups e políticas adicionais.
- Excluir um produto com movimentações é intencionalmente bloqueado para manter o histórico.
- **Não existe conexão com um banco previamente criada no ZIP.** O responsável pelo trabalho deve criar o projeto no Supabase e fornecer a URL no seu `.env` local para comprovar a persistência.


## Controle de validade e lotes (versão aprimorada)

**ATUALIZAÇÃO OBRIGATÓRIA PARA QUEM JÁ CONFIGUROU O SUPABASE:** execute somente `sql/02_controle_validade.sql` no SQL Editor, **antes de iniciar a nova versão**. Quem está criando o banco do zero executa `sql/schema.sql` (que já inclui essa migração) e não precisa executar o segundo arquivo. O `.env` da versão anterior pode ser mantido. Faça backup do banco antes de aplicar migrações.

Cada produto pode ter vários lotes com quantidades e validades próprias. Em **Nova movimentação → Entrada**, informe código do lote e data de validade (opcional). Para um mesmo código, novas entradas devem ter a mesma validade; datas diferentes exigem códigos diferentes. A edição do código e da validade de um lote fica na tela **Validades**.

A tela **Validades** lista lotes vencidos, próximos de vencer (até 30 dias), sem data e em dia. O painel soma os lotes vencidos e os que estão a vencer, independentemente de categoria. Lotes esgotados são ocultados por padrão (desmarque **Com saldo** para visualizar).

Nas **Saídas**, o sistema utiliza FEFO: consome primeiro os lotes com validade mais próxima, sem usar lotes cuja data já passou; lotes sem data informada são consumidos por último. Caso a quantidade de lotes utilizáveis seja insuficiente, retorna HTTP 400 e não altera o estoque. A saída distribui automaticamente as quantidades entre os lotes e grava essa distribuição no `detalhe_lotes` da movimentação.

Ao migrar uma base antiga, as unidades existentes são atribuídas ao lote `SALDO-INICIAL`, com validade desconhecida. **Isso não significa que estejam dentro do prazo de validade**: revise e ajuste o lote na tela Validades.

| Método | Endpoint | Uso |
|---|---|---|
| GET | `/api/lotes` | Lista lotes com situação e dias restantes |
| GET | `/api/lotes?produto=UUID` | Filtra por produto |
| PATCH | `/api/lotes/:id` | Atualiza código e data de validade (`{"codigo":"L-001","validade":"2027-05-15"}`) |
| POST | `/api/movimentacoes` | Entrada aceita `lote_codigo` e `validade`; saída distribui lotes automaticamente |

**Teste:** cadastre 2 entradas para o mesmo produto, códigos diferentes e validades diferentes; verifique os dois lotes; registre uma saída menor que o saldo e confirme a redução do lote que vence primeiro. Configure um lote como vencido e tente dar saída com saldo utilizável insuficiente: a operação deve ser rejeitada. Confira o Supabase e reinicie o servidor para comprovar persistência.

## 9. Módulo Vendas — PDV integrado ao estoque (versão atual)

O sistema agora possui uma seção **Vendas** com carrinho, atendente, forma de pagamento, finalização, histórico e consulta de itens/lotes. **Não existe integração com adquirentes, emissão de nota fiscal ou cobrança real:** o campo pagamento apenas classifica a venda registrada.

### Atualização do banco existente (IMPORTANTE)

1. **Faça backup** do banco Supabase antes de aplicar alterações.
2. Se o banco já possui os lotes/validades da versão anterior, abra **SQL Editor → New query** e execute **somente** `sql/03_vendas.sql`.
3. Se está criando o banco do zero, execute nesta ordem: `sql/schema.sql`, `sql/03_vendas.sql`. O `schema.sql` atual já incorpora a migração 02; se estiver usando um `schema.sql` antigo sem lotes, execute `sql/02_controle_validade.sql` antes do SQL de vendas.
4. Confira as tabelas `vendas`, `itens_venda` e `itens_venda_lotes` no **Table Editor**, além da coluna `venda_id` em `movimentacoes`.
5. Mantenha o `.env` com `DATABASE_URL` válido, execute `npm install` e `npm start` (ou `INICIAR-WINDOWS.bat`). No navegador, abra `http://localhost:3000` e recarregue com Ctrl+F5.
6. Se aparecer **"Não foi possível carregar Vendas"**, confirme se a migração 03 foi executada no mesmo projeto do Supabase referenciado pelo `.env`.

### Regras de negócio

- Ao finalizar, o servidor **reconfere preços e saldo**, não confia no total calculado na tela.
- Produtos e lotes são bloqueados com `SELECT ... FOR UPDATE` dentro de uma transação (`BEGIN/COMMIT/ROLLBACK`). Vendas simultâneas não podem consumir a mesma unidade duas vezes.
- Lotes são consumidos pelo método FEFO (primeiro que vence, primeiro que sai); vencidos são ignorados e lotes sem validade informada vêm por último. **Verifique a data de validade dos lotes sem data antes da comercialização.**
- A API registra venda, seus itens, rateio por lotes, saídas em `movimentacoes` e atualiza os saldos de `lotes` e `produtos` **na mesma transação**. Uma falha reverte tudo.
- Saldo utilizável insuficiente retorna **409 Conflict**; itens inválidos retornam **400**; produto/venda inexistente retorna **404**.
- O cancelamento não apaga o histórico: devolve as quantidades aos lotes originais, registra entradas de estorno e marca a venda como cancelada. Cancelar duas vezes retorna **409**. Os valores de vendas canceladas não entram no indicador de faturamento.
- A tela de Vendas é uma operação comercial; a tela Movimentações permanece para entradas, perdas e saídas manuais.

### Endpoints do módulo Vendas

| Método | Rota | Descrição | Exemplo de corpo | Exemplo de resposta |
|---|---|---|---|---|
| GET | `/api/vendas` | Lista as 200 vendas mais recentes | — | `[{"numero":1,"status":"concluida","total":15.00}]` |
| GET | `/api/vendas?status=cancelada` | Filtra pela situação | — | `[]` |
| GET | `/api/vendas/:id` | Detalha venda, itens e lotes | — | `{"numero":1,"itens":[{"nome_produto":"Água","quantidade":3,"lotes":[]}]}` |
| POST | `/api/vendas` | Conclui venda e baixa o estoque | `{"itens":[{"produto_id":"UUID","quantidade":3}],"operador":"Caixa 1","forma_pagamento":"pix","observacao":"Balcão"}` | `201 {"id":"UUID","numero":1,"status":"concluida","total":15,"itens":1}` |
| POST | `/api/vendas/:id/cancelar` | Cancela e estorna quantidades | `{}` | `200 {"id":"UUID","status":"cancelada"}` |

Os exemplos mostram a estrutura das respostas; IDs e valores reais serão diferentes. Vendas concluídas **não são editadas nem excluídas** para manter consistência contábil e rastreabilidade. O cancelamento constitui o estorno.

### Roteiro de teste do PDV

1. Cadastre a categoria **Bebidas**, um produto **Refrigerante 350 ml** (preço R$ 5,00, saldo inicial zero) e dois lotes de entrada com datas futuras diferentes, 5 e 10 unidades.
2. Em **Vendas**, adicione 3 unidades, selecione Pix, informe o responsável e clique **Confirmar venda**.
3. Confirme o total de **R$ 15,00**, o saldo total reduzido de 15 para 12 e o desconto primeiro do lote com vencimento mais próximo.
4. Consulte no Supabase `vendas`, `itens_venda`, `itens_venda_lotes`, `movimentacoes`, `produtos` e `lotes`.
5. Tente vender mais unidades do que há nos lotes válidos: a API deve retornar **409** sem nenhuma baixa parcial.
6. Consulte **Detalhes** na linha da venda; confira preço, item e lote. Clique **Cancelar** e confirme o estorno para o saldo inicial.
7. Pare e reinicie o servidor; cadastros, histórico e status devem continuar no banco.

**Segurança:** esta é uma demonstração acadêmica. Para uso comercial real, adicionar login, perfis de acesso, identificação auditável do operador, registros de caixa, política de devolução e processos fiscais. Não disponibilize a API sem autenticação na internet pública.
