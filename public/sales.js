'use strict';
// PDV independente da tela de cadastro: todo valor e saldo e revalidado pelo servidor.
(() => {
  const el = id => document.getElementById(id);
  const safe = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const brl = n => Number(n || 0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const dt = v => new Date(v).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
  const cart = new Map();
  let products = [], sales = [], busy = false;
  async function request(path, options={}) {
    const res = await fetch('/api'+path,{headers:{'Content-Type':'application/json'},...options});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(data.erro || `Erro ${res.status}`);
    return data;
  }
  function feedback(message,error=false){el('sale-feedback').textContent=message;el('sale-feedback').className=error?'sale-feedback error':'sale-feedback';}
  function renderCart(){
    const entries=[...cart.values()];
    el('sale-cart').innerHTML=entries.length?entries.map(i=>`<tr><td>${safe(i.nome)}</td><td>${i.quantidade}</td><td>${brl(i.preco)}</td><td>${brl(i.preco*i.quantidade)}</td><td><button class="tiny danger" data-remove-sale="${i.id}" type="button">Remover</button></td></tr>`).join(''):'<tr><td colspan="5" class="empty">Adicione um produto para começar.</td></tr>';
    el('sale-total').textContent=brl(entries.reduce((sum,i)=>sum+i.preco*i.quantidade,0));
    el('sale-confirm').disabled=!entries.length||busy;
  }
  function renderProducts(){
    const current=el('sale-product').value;
    el('sale-product').innerHTML='<option value="">Selecione o produto</option>'+products.map(p=>`<option value="${p.id}">${safe(p.nome)} — ${brl(p.preco)} (saldo: ${p.quantidade})</option>`).join('');
    if(products.some(p=>p.id===current))el('sale-product').value=current;
  }
  function renderSales(){
    const filtered=sales.filter(s=>!el('sale-status-filter').value||s.status===el('sale-status-filter').value);
    el('sale-history').innerHTML=filtered.length?filtered.map(s=>`<tr><td>#${s.numero}</td><td>${dt(s.criada_em)}</td><td>${safe(s.operador)}</td><td>${safe(({pix:'Pix',dinheiro:'Dinheiro',cartao:'Cartão',outros:'Outro'})[s.forma_pagamento]||s.forma_pagamento)}</td><td>${s.unidades}</td><td>${brl(s.total)}</td><td><span class="tag ${s.status==='cancelada'?'low':''}">${s.status==='concluida'?'Concluída':'Cancelada'}</span></td><td><div class="actions"><button type="button" class="tiny" data-sale-detail="${s.id}">Detalhes</button>${s.status==='concluida'?`<button type="button" class="tiny danger" data-sale-cancel="${s.id}">Cancelar</button>`:''}</div></td></tr>`).join(''):'<tr><td colspan="8" class="empty">Nenhuma venda encontrada.</td></tr>';
    el('m-sales').textContent=brl(sales.filter(s=>s.status==='concluida').reduce((a,s)=>a+Number(s.total),0));
  }
  async function load(){
    try{
      const results=await Promise.all([request('/produtos'),request('/vendas')]);
      products=results[0];sales=results[1];renderProducts();renderSales();renderCart();
    }catch(e){feedback('Não foi possível carregar Vendas. Execute sql/03_vendas.sql no Supabase. '+e.message,true);el('sale-history').innerHTML='<tr><td colspan="8" class="empty">Não foi possível carregar vendas.</td></tr>';el('m-sales').textContent='—';}
  }
  function add(){
    const product=products.find(p=>p.id===el('sale-product').value),qty=Number(el('sale-qty').value);
    if(!product){feedback('Selecione um produto.',true);return;}
    if(!Number.isSafeInteger(qty)||qty<1){feedback('Informe uma quantidade inteira positiva.',true);return;}
    const previous=cart.get(product.id)?.quantidade||0;
    if(previous+qty>product.quantidade){feedback(`Quantidade maior que o saldo total (${product.quantidade}).`,true);return;}
    cart.set(product.id,{id:product.id,nome:product.nome,preco:Number(product.preco),quantidade:previous+qty});
    feedback('Produto adicionado. O saldo válido será conferido ao finalizar.');renderCart();
  }
  async function checkout(){
    if(busy||cart.size===0)return;
    const operador=el('sale-operator').value.trim();if(!operador){feedback('Informe o atendente.',true);return;}
    busy=true;renderCart();el('sale-confirm').textContent='Processando...';
    try{
      const sale=await request('/vendas',{method:'POST',body:JSON.stringify({itens:[...cart.values()].map(p=>({produto_id:p.id,quantidade:p.quantidade})),operador,forma_pagamento:el('sale-payment').value,observacao:el('sale-note').value})});
      cart.clear();el('sale-note').value='';feedback(`Venda #${sale.numero} confirmada! Estoque atualizado no banco.`);
      await load();
      // Atualiza tambem os indicadores e lotes da tela principal.
      document.getElementById('refresh')?.click();
    }catch(e){feedback(e.message,true);}finally{busy=false;el('sale-confirm').textContent='✓ Confirmar venda e baixar estoque';renderCart();}
  }
  async function showDetail(id){
    try{
      const sale=await request('/vendas/'+id);
      el('sale-detail').hidden=false;
      el('sale-detail').innerHTML=`<div class="section-head"><h3>Venda #${sale.numero} — ${sale.status==='cancelada'?'cancelada':'concluída'}</h3><button type="button" class="tiny" id="close-sale-detail">Fechar</button></div><p class="hint">${dt(sale.criada_em)} · ${safe(sale.operador)} · ${safe(sale.forma_pagamento)}</p><div class="table-wrap"><table class="sales-history-table"><thead><tr><th>PRODUTO</th><th>QTD.</th><th>PREÇO</th><th>SUBTOTAL</th><th>LOTES</th></tr></thead><tbody>${sale.itens.map(i=>`<tr><td>${safe(i.nome_produto)}</td><td>${i.quantidade}</td><td>${brl(i.preco_unitario)}</td><td>${brl(i.subtotal)}</td><td>${i.lotes.map(l=>safe(l.codigo)+' ('+l.quantidade+')').join(', ')}</td></tr>`).join('')}</tbody></table></div><div class="sales-total">Total: <strong>${brl(sale.total)}</strong></div>`;
      el('close-sale-detail').onclick=()=>{el('sale-detail').hidden=true;};
      el('sale-detail').scrollIntoView({behavior:'smooth',block:'nearest'});
    }catch(e){feedback(e.message,true);}
  }
  async function cancel(id){
    if(busy||!confirm('Cancelar esta venda e devolver as quantidades aos lotes originais? O histórico será mantido.'))return;
    busy=true;
    try{await request('/vendas/'+id+'/cancelar',{method:'POST',body:'{}'});feedback('Venda cancelada. Estoque estornado.');await load();document.getElementById('refresh')?.click();el('sale-detail').hidden=true;}
    catch(e){feedback(e.message,true);}finally{busy=false;renderCart();}
  }
  el('sale-add').addEventListener('click',add);
  el('sale-confirm').addEventListener('click',checkout);
  el('sale-status-filter').addEventListener('change',renderSales);
  document.addEventListener('click',e=>{
    const remove=e.target.closest('[data-remove-sale]');if(remove){cart.delete(remove.dataset.removeSale);renderCart();}
    const detail=e.target.closest('[data-sale-detail]');if(detail)showDetail(detail.dataset.saleDetail);
    const cancelBtn=e.target.closest('[data-sale-cancel]');if(cancelBtn)cancel(cancelBtn.dataset.saleCancel);
  });
  el('sidebar-new-sale').addEventListener('click',()=>{location.hash='vendas';el('vendas').scrollIntoView({behavior:'smooth'});});
  el('refresh').addEventListener('click',load);
  load();
})();
