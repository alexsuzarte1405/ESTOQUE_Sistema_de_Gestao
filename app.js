// Parte principal da tela: busca os dados na API com fetch e monta o painel, as tabelas e as listas.
// A parte de vendas fica no sales.js.

// Dados que vêm da API
let categorias = [];
let produtos = [];
let movimentacoes = [];
let lotes = [];

// Id do registro que está sendo editado na janela aberta (null = cadastro novo)
let idEditando = null;

// Faz a requisição para a API e devolve o JSON da resposta.
// Se o servidor responder com erro, a mensagem que ele mandou vira um erro aqui.
async function api(caminho, metodo = 'GET', dados) {
  const resposta = await fetch('/api' + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: dados ? JSON.stringify(dados) : undefined
  });
  if (resposta.status === 204) return null; // 204 = deu certo e não tem conteúdo (exclusão)
  const json = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(json.erro || 'Erro ' + resposta.status);
  return json;
}

// Formatação dos valores
function dinheiro(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function dataHora(valor) {
  return new Date(valor).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

// '2026-12-05' vira '05/12/2026'
function dataCurta(valor) {
  return valor ? valor.split('-').reverse().join('/') : 'Sem data';
}

// Troca os caracteres < > & " ' por códigos, para um nome digitado não quebrar a página
function seguro(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
}

// Mostra uma mensagem no canto da tela por 4 segundos
let tempoAviso;
function avisar(texto) {
  const aviso = document.getElementById('aviso');
  aviso.textContent = texto;
  aviso.hidden = false;
  clearTimeout(tempoAviso);
  tempoAviso = setTimeout(() => (aviso.hidden = true), 4000);
}

// Busca tudo na API e monta a tela de novo
async function carregarTudo() {
  const status = document.getElementById('status');
  try {
    [categorias, produtos, movimentacoes, lotes] = await Promise.all([
      api('/categorias'),
      api('/produtos'),
      api('/movimentacoes'),
      api('/lotes')
    ]);
    status.textContent = 'banco conectado';
    status.className = 'ok';
  } catch (erro) {
    status.textContent = 'sem conexão com o banco';
    status.className = 'erro';
    alert('Não foi possível carregar os dados: ' + erro.message);
    return;
  }
  preencherEscolhas();
  mostrarPainel();
  mostrarProdutos();
  mostrarLotes();
  mostrarMovimentacoes();
  mostrarCategorias();
  carregarVendas(); // está no sales.js
}

// Preenche as listas de escolha (select) com as categorias e os produtos
function preencherEscolhas() {
  const opcoesCategorias = categorias.map((c) => `<option value="${c.id}">${seguro(c.nome)}</option>`).join('');

  const filtro = document.getElementById('filtro-categoria');
  const categoriaEscolhida = filtro.value;
  filtro.innerHTML = '<option value="">Todas as categorias</option>' + opcoesCategorias;
  if (categorias.some((c) => c.id === categoriaEscolhida)) filtro.value = categoriaEscolhida;

  document.getElementById('produto-categoria').innerHTML = '<option value="">Escolha a categoria</option>' + opcoesCategorias;

  document.getElementById('movimentacao-produto').innerHTML = '<option value="">Escolha o produto</option>' +
    produtos.map((p) => `<option value="${p.id}">${seguro(p.nome)} (saldo: ${p.quantidade})</option>`).join('');

  const venda = document.getElementById('venda-produto');
  const produtoEscolhido = venda.value;
  venda.innerHTML = '<option value="">Escolha o produto</option>' +
    produtos.map((p) => `<option value="${p.id}">${seguro(p.nome)} - ${dinheiro(p.preco)} (saldo: ${p.quantidade})</option>`).join('');
  if (produtos.some((p) => p.id === produtoEscolhido)) venda.value = produtoEscolhido;
}

// PAINEL: indicadores, reposição e vencimentos
function mostrarPainel() {
  const baixos = produtos.filter((p) => p.estoque_baixo);
  const vencidos = lotes.filter((l) => l.situacao === 'vencido');
  const proximos = lotes.filter((l) => l.situacao === 'proximo');
  const valorEstoque = produtos.reduce((soma, p) => soma + p.preco * p.quantidade, 0);

  document.getElementById('i-produtos').textContent = produtos.length;
  document.getElementById('i-reposicao').textContent = baixos.length;
  document.getElementById('i-movimentacoes').textContent = movimentacoes.length;
  document.getElementById('i-vencidos').textContent = vencidos.length;
  document.getElementById('i-proximos').textContent = proximos.length;
  document.getElementById('i-valor').textContent = dinheiro(valorEstoque);

  // Gráfico de rosca: a parte verde são os produtos em dia e a vermelha os com estoque baixo
  const emDia = produtos.length - baixos.length;
  const porcentagem = produtos.length ? (emDia / produtos.length) * 100 : 0;
  document.getElementById('rosca').style.background = produtos.length
    ? `conic-gradient(#2e8b57 0 ${porcentagem}%, #c0392b ${porcentagem}% 100%)`
    : '#dde3e8';
  document.getElementById('rosca-total').textContent = produtos.length;
  document.getElementById('leg-em-dia').textContent = emDia;
  document.getElementById('leg-baixo').textContent = baixos.length;

  // Barras: quantos lotes com saldo estão em cada situação de validade
  const comSaldo = lotes.filter((l) => l.quantidade > 0);
  const situacoes = [['vencido', 'Vencidos'], ['proximo', 'Vencem em breve'], ['em_dia', 'Em dia'], ['sem_data', 'Sem data']];
  document.getElementById('barras-lotes').innerHTML = situacoes.map(([situacao, nome]) => {
    const total = comSaldo.filter((l) => l.situacao === situacao).length;
    const largura = comSaldo.length ? (total / comSaldo.length) * 100 : 0;
    return `<div class="linha-barra"><span>${nome}</span><div class="barra"><div class="${situacao}" style="width: ${largura}%"></div></div><strong>${total}</strong></div>`;
  }).join('');

  document.getElementById('lista-reposicao').innerHTML = baixos.length
    ? baixos.slice(0, 5).map((p) => `<li><strong>${seguro(p.nome)}</strong>: saldo ${p.quantidade}, mínimo ${p.estoque_minimo}</li>`).join('')
    : '<li>Nenhum produto abaixo do estoque mínimo.</li>';

  // Os 5 lotes que vencem primeiro (vencidos e que vencem em até 30 dias)
  const alertas = vencidos.concat(proximos).sort((a, b) => a.validade.localeCompare(b.validade)).slice(0, 5);
  document.getElementById('lista-vencimentos').innerHTML = alertas.length
    ? alertas.map((l) => {
        const quando = l.situacao === 'vencido'
          ? `<span class="tag vencido">venceu em ${dataCurta(l.validade)}</span>`
          : `<span class="tag proximo">vence em ${l.dias_restantes} dia(s)</span>`;
        return `<li><strong>${seguro(l.produto_nome)}</strong> (lote ${seguro(l.codigo)}): ${quando}, saldo ${l.quantidade}</li>`;
      }).join('')
    : '<li>Nenhum lote vencido ou perto de vencer.</li>';
}

// PRODUTOS: tabela com busca e filtros
function mostrarProdutos() {
  const busca = document.getElementById('busca-produto').value.toLowerCase();
  const categoria = document.getElementById('filtro-categoria').value;
  const soBaixo = document.getElementById('filtro-baixo').checked;

  const lista = produtos.filter((p) =>
    p.nome.toLowerCase().includes(busca) &&
    (!categoria || p.categoria_id === categoria) &&
    (!soBaixo || p.estoque_baixo)
  );

  document.getElementById('lista-produtos').innerHTML = lista.length
    ? lista.map((p) => `
      <tr class="${p.estoque_baixo ? 'baixo' : ''}">
        <td>${seguro(p.nome)}</td>
        <td>${seguro(p.categoria_nome)}</td>
        <td>${dinheiro(p.preco)}</td>
        <td>${p.quantidade}</td>
        <td>${p.estoque_minimo}</td>
        <td>${p.estoque_baixo ? '<span class="tag baixo">Estoque baixo</span>' : '<span class="tag em_dia">Em dia</span>'}</td>
        <td class="acoes">
          <button type="button" onclick="verHistorico('${p.id}')">Histórico</button>
          <button type="button" onclick="abrirProduto('${p.id}')">Editar</button>
          <button type="button" onclick="excluirProduto('${p.id}')">Excluir</button>
        </td>
      </tr>`).join('')
    : '<tr><td colspan="7">Nenhum produto encontrado.</td></tr>';
}

// VALIDADES: tabela de lotes com busca e filtros
function textoSituacao(lote) {
  if (lote.situacao === 'proximo') return 'Vence em breve: ' + lote.dias_restantes + ' dia(s)';
  return { vencido: 'Vencido', em_dia: 'Em dia', sem_data: 'Sem data', esgotado: 'Esgotado' }[lote.situacao];
}

function mostrarLotes() {
  const busca = document.getElementById('busca-lote').value.toLowerCase();
  const situacao = document.getElementById('filtro-situacao').value;
  const soComSaldo = document.getElementById('filtro-com-saldo').checked;

  const lista = lotes.filter((l) =>
    (l.produto_nome.toLowerCase().includes(busca) || l.codigo.toLowerCase().includes(busca)) &&
    (!situacao || l.situacao === situacao) &&
    (!soComSaldo || l.quantidade > 0)
  );

  document.getElementById('lista-lotes').innerHTML = lista.length
    ? lista.map((l) => `
      <tr>
        <td>${seguro(l.produto_nome)}</td>
        <td>${seguro(l.codigo)}</td>
        <td>${dataCurta(l.validade)}</td>
        <td>${l.quantidade}</td>
        <td><span class="tag ${l.situacao}">${textoSituacao(l)}</span></td>
        <td class="acoes"><button type="button" onclick="abrirLote('${l.id}')">Editar validade</button></td>
      </tr>`).join('')
    : '<tr><td colspan="6">Nenhum lote encontrado.</td></tr>';
}

// MOVIMENTAÇÕES: as 25 mais recentes
function mostrarMovimentacoes() {
  const tipo = document.getElementById('filtro-movimentacao').value;
  const lista = movimentacoes.filter((m) => !tipo || m.tipo === tipo).slice(0, 25);
  document.getElementById('lista-movimentacoes').innerHTML = lista.length
    ? lista.map((m) => linhaMovimentacao(m, m.produto_nome)).join('')
    : '<li>Nenhuma movimentação encontrada.</li>';
}

// Uma linha do histórico, por exemplo: "-3 Arroz - saída em 28/11/2026 21:30 - lotes: LOTE-A (3)"
function linhaMovimentacao(m, nomeProduto) {
  const sinal = m.tipo === 'entrada' ? '+' : '-';
  let texto = `<strong>${sinal}${m.quantidade}</strong> ${seguro(nomeProduto)} - ${m.tipo === 'entrada' ? 'entrada' : 'saída'} em ${dataHora(m.data)}`;
  if (m.detalhe_lotes.length) texto += ' - lotes: ' + m.detalhe_lotes.map((l) => seguro(l.codigo) + ' (' + l.quantidade + ')').join(', ');
  if (m.observacao) texto += ' - ' + seguro(m.observacao);
  return `<li class="${m.tipo}">${texto}</li>`;
}

// CATEGORIAS: lista com a quantidade de produtos de cada uma
function mostrarCategorias() {
  document.getElementById('lista-categorias').innerHTML = categorias.length
    ? categorias.map((c) => `
      <li>
        <span><strong>${seguro(c.nome)}</strong> - ${seguro(c.descricao || 'sem descrição')} (${produtos.filter((p) => p.categoria_id === c.id).length} produto(s))</span>
        <span class="acoes">
          <button type="button" onclick="abrirCategoria('${c.id}')">Editar</button>
          <button type="button" onclick="excluirCategoria('${c.id}')">Excluir</button>
        </span>
      </li>`).join('')
    : '<li>Nenhuma categoria cadastrada.</li>';
}

// JANELAS DE CADASTRO E EDIÇÃO

// Envia os campos do formulário para a API. Se der certo, fecha a janela e atualiza a tela.
// Se der erro, mostra a mensagem do servidor e a janela continua aberta para corrigir.
async function enviarFormulario(evento, metodo, caminho, mensagem) {
  evento.preventDefault(); // não deixa a página recarregar
  const formulario = evento.target;
  const botao = formulario.querySelector('button[type="submit"]');
  const dados = Object.fromEntries(new FormData(formulario));
  botao.disabled = true; // evita enviar duas vezes
  try {
    await api(caminho, metodo, dados);
    formulario.closest('dialog').close();
    avisar(mensagem);
    carregarTudo();
  } catch (erro) {
    alert(erro.message);
  } finally {
    botao.disabled = false;
  }
}

// Esconde um grupo de campos. Campo desligado (disabled) não é conferido nem enviado.
function esconderCampos(id, esconder) {
  const campos = document.getElementById(id);
  campos.hidden = esconder;
  campos.disabled = esconder;
}

// Categoria: sem id abre vazia (cadastro), com id abre preenchida (edição)
function abrirCategoria(id) {
  const janela = document.getElementById('janela-categoria');
  const formulario = janela.querySelector('form');
  const categoria = categorias.find((c) => c.id === id);
  formulario.reset();
  idEditando = categoria ? id : null;
  document.getElementById('titulo-categoria').textContent = categoria ? 'Editar categoria' : 'Nova categoria';
  if (categoria) {
    formulario.nome.value = categoria.nome;
    formulario.descricao.value = categoria.descricao;
  }
  janela.showModal();
}

function salvarCategoria(evento) {
  if (idEditando) enviarFormulario(evento, 'PUT', '/categorias/' + idEditando, 'Categoria alterada.');
  else enviarFormulario(evento, 'POST', '/categorias', 'Categoria cadastrada.');
}

// Produto: a quantidade inicial e o lote só aparecem no cadastro
function abrirProduto(id) {
  const janela = document.getElementById('janela-produto');
  const formulario = janela.querySelector('form');
  const produto = produtos.find((p) => p.id === id);
  formulario.reset();
  idEditando = produto ? id : null;
  document.getElementById('titulo-produto').textContent = produto ? 'Editar produto' : 'Novo produto';
  esconderCampos('campos-estoque-inicial', Boolean(produto));
  document.getElementById('aviso-edicao').hidden = !produto;
  if (produto) {
    formulario.nome.value = produto.nome;
    formulario.categoria_id.value = produto.categoria_id;
    formulario.preco.value = produto.preco;
    formulario.estoque_minimo.value = produto.estoque_minimo;
  }
  janela.showModal();
}

function salvarProduto(evento) {
  if (idEditando) enviarFormulario(evento, 'PUT', '/produtos/' + idEditando, 'Produto alterado.');
  else enviarFormulario(evento, 'POST', '/produtos', 'Produto cadastrado.');
}

// Movimentação: abre como entrada
function abrirMovimentacao() {
  const janela = document.getElementById('janela-movimentacao');
  janela.querySelector('form').reset();
  trocarTipo();
  janela.showModal();
}

// Na saída não se escolhe lote: o servidor tira primeiro do lote que vence antes
function trocarTipo() {
  esconderCampos('campos-lote', document.getElementById('movimentacao-tipo').value === 'saida');
}

function salvarMovimentacao(evento) {
  enviarFormulario(evento, 'POST', '/movimentacoes', 'Movimentação registrada.');
}

// Lote: muda o código e a validade
function abrirLote(id) {
  const janela = document.getElementById('janela-lote');
  const formulario = janela.querySelector('form');
  const lote = lotes.find((l) => l.id === id);
  idEditando = id;
  document.getElementById('lote-info').textContent = lote.produto_nome + ' - saldo: ' + lote.quantidade;
  formulario.codigo.value = lote.codigo;
  formulario.validade.value = lote.validade || '';
  janela.showModal();
}

function salvarLote(evento) {
  enviarFormulario(evento, 'PATCH', '/lotes/' + idEditando, 'Lote alterado.');
}

// Histórico de entradas e saídas de um produto
async function verHistorico(id) {
  const produto = produtos.find((p) => p.id === id);
  try {
    const lista = await api('/produtos/' + id + '/movimentacoes');
    document.getElementById('titulo-historico').textContent = 'Histórico de ' + produto.nome;
    document.getElementById('lista-historico').innerHTML = lista.length
      ? lista.map((m) => linhaMovimentacao(m, produto.nome)).join('')
      : '<li>Este produto ainda não tem movimentações.</li>';
    document.getElementById('janela-historico').showModal();
  } catch (erro) {
    alert(erro.message);
  }
}

// EXCLUSÕES (pedem confirmação antes)
async function excluir(caminho, pergunta, mensagem) {
  if (!confirm(pergunta)) return;
  try {
    await api(caminho, 'DELETE');
    avisar(mensagem);
    carregarTudo();
  } catch (erro) {
    alert(erro.message);
  }
}

function excluirProduto(id) {
  const produto = produtos.find((p) => p.id === id);
  excluir('/produtos/' + id, `Excluir o produto "${produto.nome}"? Produto que já teve movimentação ou venda não pode ser excluído.`, 'Produto excluído.');
}

function excluirCategoria(id) {
  const categoria = categorias.find((c) => c.id === id);
  excluir('/categorias/' + id, `Excluir a categoria "${categoria.nome}"? Categoria com produtos não pode ser excluída.`, 'Categoria excluída.');
}

// Botão do painel: mostra só os produtos com estoque baixo
function verSoEstoqueBaixo() {
  document.getElementById('filtro-baixo').checked = true;
  mostrarProdutos();
  document.getElementById('produtos').scrollIntoView();
}

// RELATÓRIO: baixa a lista de produtos em CSV (abre no Excel)
function exportarCSV() {
  const linhas = [['Produto', 'Categoria', 'Preço', 'Quantidade', 'Estoque mínimo', 'Situação']];
  for (const p of produtos) {
    linhas.push([p.nome, p.categoria_nome, p.preco.toFixed(2).replace('.', ','), p.quantidade, p.estoque_minimo, p.estoque_baixo ? 'Estoque baixo' : 'Em dia']);
  }
  // Cada valor fica entre aspas e separado por ponto e vírgula, como o Excel em português espera
  const csv = linhas.map((linha) => linha.map((valor) => '"' + String(valor).replace(/"/g, '""') + '"').join(';')).join('\r\n');
  // O \uFEFF no começo (BOM) faz o Excel mostrar os acentos certos
  const arquivo = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(arquivo);
  link.download = 'estoque-produtos.csv';
  link.click();
  avisar('Lista de produtos exportada.');
}
