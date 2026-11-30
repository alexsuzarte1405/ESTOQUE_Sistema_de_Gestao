// Parte de vendas da tela: carrinho, finalizar venda, histórico, detalhes e cancelamento.
// Usa as funções api, dinheiro, dataHora, seguro e avisar, que estão no app.js.
// Deu certo: aviso no canto da tela. Deu erro: alert com a mensagem do servidor.

let vendas = [];
let carrinho = []; // cada item: { produto_id, nome, preco, quantidade }

const nomesPagamento = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão', outros: 'Outro' };

// Busca as vendas na API (é chamada pelo carregarTudo do app.js)
async function carregarVendas() {
  try {
    vendas = await api('/vendas');
  } catch (erro) {
    alert('Não foi possível carregar as vendas: ' + erro.message);
    return;
  }
  mostrarVendas();
  mostrarCarrinho();
}

// Histórico de vendas e o valor das vendas concluídas no painel
function mostrarVendas() {
  const filtro = document.getElementById('filtro-venda').value;
  const lista = vendas.filter((v) => !filtro || v.status === filtro);

  document.getElementById('lista-vendas').innerHTML = lista.length
    ? lista.map((v) => `
      <tr>
        <td>#${v.numero}</td>
        <td>${dataHora(v.criada_em)}</td>
        <td>${seguro(v.operador)}</td>
        <td>${nomesPagamento[v.forma_pagamento]}</td>
        <td>${v.unidades}</td>
        <td>${dinheiro(v.total)}</td>
        <td><span class="tag ${v.status}">${v.status === 'concluida' ? 'Concluída' : 'Cancelada'}</span></td>
        <td class="acoes">
          <button type="button" onclick="verDetalhes('${v.id}')">Detalhes</button>
          ${v.status === 'concluida' ? `<button type="button" onclick="cancelarVenda('${v.id}')">Cancelar</button>` : ''}
        </td>
      </tr>`).join('')
    : '<tr><td colspan="8">Nenhuma venda encontrada.</td></tr>';

  const faturamento = vendas.filter((v) => v.status === 'concluida').reduce((soma, v) => soma + v.total, 0);
  document.getElementById('i-vendas').textContent = dinheiro(faturamento);
}

// Coloca o produto escolhido no carrinho (se já estiver lá, soma a quantidade)
function adicionarAoCarrinho() {
  const produto = produtos.find((p) => p.id === document.getElementById('venda-produto').value);
  const quantidade = Number(document.getElementById('venda-quantidade').value);
  if (!produto) return alert('Escolha um produto.');
  if (!Number.isInteger(quantidade) || quantidade < 1) return alert('A quantidade deve ser um número inteiro maior que zero.');

  const item = carrinho.find((i) => i.produto_id === produto.id);
  const jaNoCarrinho = item ? item.quantidade : 0;
  if (jaNoCarrinho + quantidade > produto.quantidade) {
    return alert(`Só tem ${produto.quantidade} unidade(s) de ${produto.nome} no estoque.`);
  }

  if (item) item.quantidade += quantidade;
  else carrinho.push({ produto_id: produto.id, nome: produto.nome, preco: produto.preco, quantidade: quantidade });
  mostrarCarrinho();
}

function removerDoCarrinho(posicao) {
  carrinho.splice(posicao, 1);
  mostrarCarrinho();
}

// Tabela do carrinho e o total
function mostrarCarrinho() {
  document.getElementById('carrinho').innerHTML = carrinho.length
    ? carrinho.map((i, posicao) => `
      <tr>
        <td>${seguro(i.nome)}</td>
        <td>${i.quantidade}</td>
        <td>${dinheiro(i.preco)}</td>
        <td>${dinheiro(i.preco * i.quantidade)}</td>
        <td><button type="button" onclick="removerDoCarrinho(${posicao})">Remover</button></td>
      </tr>`).join('')
    : '<tr><td colspan="5">Carrinho vazio.</td></tr>';

  const total = carrinho.reduce((soma, i) => soma + i.preco * i.quantidade, 0);
  document.getElementById('venda-total').textContent = dinheiro(total);
}

// Envia o carrinho para a API. O servidor confere o saldo, grava a venda e dá baixa no estoque.
async function confirmarVenda() {
  if (carrinho.length === 0) return alert('Adicione pelo menos um produto ao carrinho.');
  const botao = document.getElementById('botao-venda');
  botao.disabled = true; // evita confirmar duas vezes
  try {
    const venda = await api('/vendas', 'POST', {
      itens: carrinho.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade })),
      operador: document.getElementById('venda-operador').value,
      forma_pagamento: document.getElementById('venda-pagamento').value,
      observacao: document.getElementById('venda-observacao').value
    });
    carrinho = [];
    document.getElementById('venda-observacao').value = '';
    avisar(`Venda #${venda.numero} confirmada. Estoque atualizado.`);
    carregarTudo(); // atualiza produtos, lotes, painel e vendas
  } catch (erro) {
    alert(erro.message);
  } finally {
    botao.disabled = false;
  }
}

// Mostra os itens da venda e de quais lotes saiu cada um
async function verDetalhes(id) {
  try {
    const venda = await api('/vendas/' + id);
    document.getElementById('titulo-venda').textContent = `Venda #${venda.numero} (${venda.status === 'concluida' ? 'concluída' : 'cancelada'})`;
    document.getElementById('info-venda').textContent = `${dataHora(venda.criada_em)} - ${venda.operador} - ${nomesPagamento[venda.forma_pagamento]}` +
      (venda.observacao ? ' - ' + venda.observacao : '');
    document.getElementById('itens-venda').innerHTML = venda.itens.map((i) => `
      <tr>
        <td>${seguro(i.nome_produto)}</td>
        <td>${i.quantidade}</td>
        <td>${dinheiro(i.preco_unitario)}</td>
        <td>${dinheiro(i.subtotal)}</td>
        <td>${i.lotes.map((l) => seguro(l.codigo) + ' (' + l.quantidade + ')').join(', ')}</td>
      </tr>`).join('');
    document.getElementById('total-venda').textContent = dinheiro(venda.total);
    document.getElementById('janela-venda').showModal();
  } catch (erro) {
    alert(erro.message);
  }
}

// Cancela a venda: o servidor devolve as unidades aos mesmos lotes (estorno)
async function cancelarVenda(id) {
  if (!confirm('Cancelar esta venda? As unidades voltam para o estoque e a venda fica no histórico como cancelada.')) return;
  try {
    await api('/vendas/' + id + '/cancelar', 'POST');
    avisar('Venda cancelada. As unidades voltaram para o estoque.');
    carregarTudo();
  } catch (erro) {
    alert(erro.message);
  }
}
