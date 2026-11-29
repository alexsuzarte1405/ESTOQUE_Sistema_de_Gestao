'use strict';
// Consulta os endpoints REST da propria aplicacao e converte respostas JSON.
const api = async (url, options = {}) => {
  const response = await fetch('/api' + url, { headers: { 'Content-Type': 'application/json' }, ...options });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.erro || `Falha na requisicao (${response.status}).`);
  return data;
};
const $ = (s) => document.querySelector(s);
const esc = (str) => String(str ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const currency = v => Number(v || 0).toLocaleString('pt-BR', { style:'currency', currency:'BRL' });
const dateStr = v => new Date(v).toLocaleString('pt-BR', {dateStyle:'short',timeStyle:'short'});
const parseDateOnly = value => { if (!value) return null; const s = String(value).slice(0,10); const [y,m,d] = s.split('-').map(Number); if(!y||!m||!d) return null; return new Date(y, m-1, d); };
const startOfToday = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
const diffDays = (future, base = startOfToday()) => Math.floor((future - base) / 86400000);
const classifyLot = (lot, alertDays = 30) => { const qty = Number(lot.quantidade || 0); if (qty <= 0) return { situacao:'esgotado', dias_restantes:null, validadeDate: parseDateOnly(lot.validade) }; const vd = parseDateOnly(lot.validade); if (!vd) return { situacao:'sem_data', dias_restantes:null, validadeDate:null }; const days = diffDays(vd); if (days < 0) return { situacao:'vencido', dias_restantes:days, validadeDate:vd }; if (days <= alertDays) return { situacao:'proximo', dias_restantes:days, validadeDate:vd }; return { situacao:'em_dia', dias_restantes:days, validadeDate:vd }; };
const formatDateOnly = value => { const d = parseDateOnly(value); return d ? d.toLocaleDateString('pt-BR') : 'Não informada'; };
const state = { produtos:[], categorias:[], movimentos:[], lotes:[], modalType:null, editing:null, busy:false };
let toastTimer;
function toast(message, bad = false) { const el=$('#toast'); el.textContent=message; el.classList.toggle('bad',bad); el.classList.add('visible'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('visible'),4300); }
async function refresh() {
  let result;
  try {
    result = await Promise.all([api('/categorias'),api('/produtos'),api('/movimentacoes'),api('/lotes')]);
    $('#db-pill').textContent='● Banco conectado';
    $('#db-pill').className='status-pill online';
  } catch (err) {
    $('#db-pill').textContent='● Consulta indisponível';
    $('#db-pill').className='status-pill offline';
    toast('Não foi possível carregar os dados: ' + err.message,true);
    return;
  }
  Object.assign(state,{categorias:result[0],produtos:result[1],movimentos:result[2],lotes:result[3]});
  try {
    render();
  } catch (err) {
    console.error('Falha ao atualizar o painel:',err);
    toast('Falha de exibição no painel: ' + err.message,true);
  }
}
function render() {
  const {produtos,categorias,movimentos,lotes}=state;
  const normalizedLotes = lotes.map(l => ({ ...l, ...classifyLot(l) }));
  const activeLotes = normalizedLotes.filter(l => Number(l.quantidade || 0) > 0);
  const expiringLotes = activeLotes.filter(l => l.situacao === 'proximo');
  const expiredLotes = activeLotes.filter(l => l.situacao === 'vencido');
  $('#m-products').textContent=produtos.length;
  $('#m-low').textContent=produtos.filter(p=>p.estoque_baixo).length;
  $('#m-moves').textContent=movimentos.length;
  $('#m-expired').textContent=expiredLotes.length;
  $('#m-soon').textContent=expiringLotes.length;
  $('#m-value').textContent=currency(produtos.reduce((a,p)=>a+p.preco*p.quantidade,0));
  const low = produtos.filter(p=>p.estoque_baixo);
  const good = produtos.length - low.length;
  const goodPercent = produtos.length ? good / produtos.length * 100 : 0;
  $('#stock-donut').style.background = `conic-gradient(#2ca98c 0% ${goodPercent}%, #efa950 ${goodPercent}% 100%)`;
  $('#donut-total').innerHTML = `${produtos.length}<small>produtos</small>`;
  $('#legend-good').textContent = good;
  $('#legend-low').textContent = low.length;
  $('#low-stock-list').innerHTML = low.length ? low.slice(0,5).map(p=>`<div class="alert-item"><span class="alert-symbol">!</span><span class="alert-info"><strong>${esc(p.nome)}</strong><small>Mínimo: ${Number(p.estoque_minimo)} unidade(s)</small></span><span class="alert-number">Saldo: ${Number(p.quantidade)}</span></div>`).join('') : '<div class="all-clear">✓ Nenhum produto abaixo do estoque mínimo.</div>';
  const validityAlerts = [...expiredLotes, ...expiringLotes].sort((a,b) => {
    const ad = a.validadeDate ? a.validadeDate.getTime() : Number.MAX_SAFE_INTEGER;
    const bd = b.validadeDate ? b.validadeDate.getTime() : Number.MAX_SAFE_INTEGER;
    return ad - bd || String(a.produto_nome).localeCompare(String(b.produto_nome), 'pt-BR');
  }).slice(0,5);
  const validityInfo = lot => lot.situacao === 'vencido'
    ? `Venceu em ${formatDateOnly(lot.validade)} · saldo ${Number(lot.quantidade)}`
    : `${lot.dias_restantes === 0 ? 'Vence hoje' : lot.dias_restantes === 1 ? 'Vence em 1 dia' : `Vence em ${lot.dias_restantes} dias`} · ${formatDateOnly(lot.validade)} · saldo ${Number(lot.quantidade)}`;
  $('#validity-alert-list').innerHTML = validityAlerts.length
    ? validityAlerts.map(lot => `<div class="alert-item ${lot.situacao==='vencido'?'expired':''}"><span class="alert-symbol ${lot.situacao==='vencido'?'expired':''}">${lot.situacao==='vencido'?'◷':'◴'}</span><span class="alert-info"><strong>${esc(lot.produto_nome)} · ${esc(lot.codigo)}</strong><small>${validityInfo(lot)}</small></span><span class="alert-number ${lot.situacao==='vencido'?'expired':''}">${lot.situacao==='vencido'?'Vencido':'Próximo'}</span></div>`).join('')
    : '<div class="all-clear">✓ Nenhum lote vencido ou próximo do vencimento.</div>';

  const categorySelect=$('#filter-category'); const old=categorySelect.value;
  categorySelect.innerHTML='<option value="">Todas as categorias</option>'+categorias.map(c=>`<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join(''); categorySelect.value=old;
  const busca=$('#product-search').value.toLocaleLowerCase('pt-BR'); const baixo=$('#filter-low').checked;
  const filtered=produtos.filter(p=>(!busca||p.nome.toLocaleLowerCase('pt-BR').includes(busca))&&(!old||p.categoria_id===old)&&(!baixo||p.estoque_baixo));
  $('#product-rows').innerHTML=filtered.length ? filtered.map(p=>`<tr><td>${esc(p.nome)}</td><td>${esc(p.categoria_nome)}</td><td>${currency(p.preco)}</td><td>${p.quantidade}</td><td>${p.estoque_minimo}</td><td><span class="tag ${p.estoque_baixo?'low':''}">${p.estoque_baixo?'Estoque baixo':'Em dia'}</span></td><td><div class="actions"><button class="tiny" data-action="history" data-id="${p.id}" title="Ver histórico">Histórico</button><button class="tiny" data-action="edit-product" data-id="${p.id}" title="Editar produto">Editar</button><button class="tiny danger" data-action="delete-product" data-id="${p.id}" title="Excluir">Excluir</button></div></td></tr>`).join('') : '<tr><td colspan="7" class="empty">Nenhum produto encontrado. Cadastre seu primeiro produto.</td></tr>';
  const lotTerm=$('#lot-search').value.toLocaleLowerCase('pt-BR'); const lotStatus=$('#filter-expiry').value;const onlyStock=$('#filter-available').checked;
  const loteLabel = l => l.situacao==='vencido' ? `Vencido em ${formatDateOnly(l.validade)}` : l.situacao==='proximo' ? `${l.dias_restantes===0?'Vence hoje':l.dias_restantes===1?'Vence em 1 dia':`Vence em ${l.dias_restantes} dias`}` : ({em_dia:'Em dia',sem_data:'Sem data',esgotado:'Esgotado'})[l.situacao] || esc(l.situacao);
  const shownLotes=normalizedLotes.filter(l=>(!lotTerm||l.produto_nome.toLocaleLowerCase('pt-BR').includes(lotTerm)||l.codigo.toLocaleLowerCase('pt-BR').includes(lotTerm))&&(lotStatus==='todos'||l.situacao===lotStatus)&&(!onlyStock||l.quantidade>0));
  $('#lot-rows').innerHTML=shownLotes.length?shownLotes.map(l=>`<tr><td>${esc(l.produto_nome)}</td><td><strong>${esc(l.codigo)}</strong></td><td>${formatDateOnly(l.validade)}</td><td>${Number(l.quantidade)}</td><td><span class="tag ${l.situacao==='vencido'?'expired':l.situacao==='proximo'?'low':''}">${loteLabel(l)}</span></td><td><button class="tiny" data-action="edit-lot" data-id="${l.id}">Editar validade</button></td></tr>`).join(''):'<tr><td colspan="6" class="empty">Nenhum lote encontrado.</td></tr>';
  $('#category-list').innerHTML=categorias.length ? categorias.map(c=>`<div class="category-item"><div><strong><span class="category-dot"></span>${esc(c.nome)}</strong><small>${esc(c.descricao||'Sem descrição')} · ${produtos.filter(p=>p.categoria_id===c.id).length} produto(s)</small></div><div class="actions"><button class="tiny" data-action="edit-category" data-id="${c.id}">Editar</button><button class="tiny danger" data-action="delete-category" data-id="${c.id}">Excluir</button></div></div>`).join('') : '<div class="empty">Nenhuma categoria cadastrada.</div>';
  const tipo=$('#filter-movement').value; const movements=movimentos.filter(m=>!tipo||m.tipo===tipo).slice(0,25);
  $('#movement-list').innerHTML=movements.length ? movements.map(m=>`<div class="move-item"><span class="move-symbol ${m.tipo==='saida'?'out':''}">${m.tipo==='entrada'?'↗':'↘'}</span><div class="move-info"><strong>${esc(m.produto_nome)}</strong><small>${m.tipo==='entrada'?'Entrada':'Saída'} · ${dateStr(m.data)}${m.observacao?' · '+esc(m.observacao):''}</small></div><span class="move-amount ${m.tipo==='saida'?'out':''}">${m.tipo==='entrada'?'+':'−'}${m.quantidade}</span></div>`).join('') : '<div class="empty">Nenhuma movimentação encontrada.</div>';
}
const field=(label,name,type='text',value='',additional='')=>`<div class="form-field"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${additional} required /></div>`;
const categoryOptions = selected=>'<option value="">Selecione uma categoria</option>'+state.categorias.map(c=>`<option value="${esc(c.id)}" ${c.id===selected?'selected':''}>${esc(c.nome)}</option>`).join('');
function openModal(type, item = null) {
  state.modalType=type; state.editing=item; $('#modal').hidden=false; document.body.style.overflow='hidden';
  const cap=$('#modal-caption'); const title=$('#modal-title'); const fields=$('#modal-fields'); const submit=$('#modal-submit');
  cap.textContent=item?'EDIÇÃO':'NOVO CADASTRO'; submit.textContent=item?'Salvar alterações':'Salvar';
  if(type==='categoria') {title.textContent=item?'Editar categoria':'Nova categoria'; fields.innerHTML=field('Nome da categoria','nome','text',item?.nome||'','maxlength="100"')+`<div class="form-field"><label for="f-descricao">Descrição (opcional)</label><textarea id="f-descricao" name="descricao" rows="3" maxlength="1000">${esc(item?.descricao||'')}</textarea></div>`;}
  if(type==='produto') {title.textContent=item?'Editar produto':'Novo produto';fields.innerHTML=field('Nome do produto','nome','text',item?.nome||'','maxlength="160"')+`<div class="form-field"><label for="f-categoria_id">Categoria</label><select id="f-categoria_id" name="categoria_id" required>${categoryOptions(item?.categoria_id)}</select></div>`+`<div class="form-grid">${field('Preço (R$)','preco','number',item?.preco??'','min="0" step="0.01"')}${field('Estoque mínimo','estoque_minimo','number',item?.estoque_minimo??0,'min="0" step="1"')}</div>`+(item?'<p class="hint">Para alterar o saldo, registre uma entrada ou saída em Movimentações.</p>':field('Quantidade inicial','quantidade','number',0,'min="0" step="1"')+field('Código do lote inicial','lote_codigo','text','SALDO-INICIAL','maxlength="80"')+`<div class="form-field"><label for="f-validade">Validade inicial (opcional)</label><input id="f-validade" name="validade" type="date" /></div>`);}
  if(type==='movimentacao') {title.textContent='Registrar movimentação';cap.textContent='ATUALIZAÇÃO DE ESTOQUE';submit.textContent='Confirmar';fields.innerHTML=`<div class="form-field"><label for="f-produto_id">Produto</label><select id="f-produto_id" name="produto_id" required><option value="">Selecione um produto</option>${state.produtos.map(p=>`<option value="${esc(p.id)}">${esc(p.nome)} (saldo: ${p.quantidade})</option>`).join('')}</select></div><div class="form-grid"><div class="form-field"><label for="f-tipo">Operação</label><select id="f-tipo" name="tipo"><option value="entrada">Entrada</option><option value="saida">Saída</option></select></div>${field('Quantidade','quantidade','number',1,'min="1" step="1"')}</div>`+`<div id="movement-lot-fields">${field('Código do lote','lote_codigo','text','LOTE-001','maxlength="80"')}<div class="form-field"><label for="f-validade">Data de validade (opcional)</label><input id="f-validade" name="validade" type="date" /></div></div>`+field('Observação (opcional)','observacao','text','','maxlength="240" required="false"').replace(' required />',' />'); fields.querySelector('#f-tipo').addEventListener('change',updateMovementFields);updateMovementFields();}
  if(type==='lote'){title.textContent='Editar validade do lote';cap.textContent='CONTROLE DE VALIDADE';fields.innerHTML=`<p class="hint">${esc(item.produto_nome)} · Saldo: ${item.quantidade}</p>`+field('Código do lote','codigo','text',item.codigo,'maxlength="80"')+`<div class="form-field"><label for="f-validade">Data de validade (vazio = sem data)</label><input id="f-validade" name="validade" type="date" value="${item.validade?item.validade.slice(0,10):''}" /></div>`;}
  fields.querySelector('input, select')?.focus();
}
function updateMovementFields(){const kind=$('#f-tipo')?.value;const wrapper=$('#movement-lot-fields');if(wrapper){wrapper.hidden=kind==='saida';wrapper.querySelectorAll('input').forEach(inp=>inp.disabled=kind==='saida');}}
function closeModal(){ $('#modal').hidden=true;document.body.style.overflow='';state.modalType=null;state.editing=null;}
async function onSubmit(e){e.preventDefault();if(state.busy)return;const f=new FormData(e.currentTarget);const data=Object.fromEntries(f.entries());const type=state.modalType,item=state.editing;let url='/'+(type==='categoria'?'categorias':type==='produto'?'produtos':type==='lote'?'lotes':'movimentacoes'); if(item)url+='/'+item.id; const method=item?(type==='lote'?'PATCH':'PUT'):'POST';state.busy=true;$('#modal-submit').disabled=true;
  try {await api(url,{method,body:JSON.stringify(data)});closeModal();toast(item?'Cadastro atualizado com sucesso.':type==='movimentacao'?'Movimentação registrada.':'Cadastro realizado com sucesso.');await refresh();}
  catch(err){toast(err.message,true);}finally{state.busy=false;$('#modal-submit').disabled=false;}
}
async function action(type,id){
  const product=state.produtos.find(p=>p.id===id);const category=state.categorias.find(c=>c.id===id);
  if(type==='edit-lot'){const lot=state.lotes.find(l=>l.id===id);if(lot)return openModal('lote',lot);}
  if(type==='edit-product'&&product)return openModal('produto',product);
  if(type==='edit-category'&&category)return openModal('categoria',category);
  if(type==='history'&&product){try{const hist=await api(`/produtos/${id}/movimentacoes`);toast(hist.length?`Histórico de ${product.nome}: ${hist.map(m=>(m.tipo==='entrada'?'+':'−')+m.quantidade).join(' | ')}`:`${product.nome} ainda não possui movimentações.`);}catch(e){toast(e.message,true);}return;}
  if(type==='delete-product'&&product){if(!confirm(`Excluir o produto "${product.nome}"? Produtos com movimentações não podem ser excluídos para preservar o histórico.`))return;try{await api(`/produtos/${id}`,{method:'DELETE'});toast('Produto excluído.');await refresh();}catch(e){toast(e.message,true);}}
  if(type==='delete-category'&&category){if(!confirm(`Excluir a categoria "${category.nome}"? Categorias com produtos não podem ser excluídas.`))return;try{await api(`/categorias/${id}`,{method:'DELETE'});toast('Categoria excluída.');await refresh();}catch(e){toast(e.message,true);}}
}
document.addEventListener('click',e=>{
  const open=e.target.closest('[data-open]');if(open)return openModal(open.dataset.open);
  const act=e.target.closest('[data-action]');if(act)return action(act.dataset.action,act.dataset.id);
  const nav=e.target.closest('.nav-link');if(nav){document.querySelectorAll('.nav-link').forEach(n=>n.classList.toggle('active',n===nav));$('#page-title').textContent=nav.textContent.trim();}
});
$('#modal-form').addEventListener('submit',onSubmit);
$('#close-modal').addEventListener('click',closeModal);
$('#cancel-modal').addEventListener('click',closeModal);
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
$('#refresh').addEventListener('click',refresh);
$('#product-search').addEventListener('input',render);
$('#filter-low').addEventListener('change',render);
$('#filter-category').addEventListener('change',render);
$('#filter-movement').addEventListener('change',render);
$('#lot-search').addEventListener('input',render);
$('#filter-expiry').addEventListener('change',render);
$('#filter-available').addEventListener('change',render);
refresh();

// Acoes da nova central de gestao: exportacao de dados e acesso aos produtos em alerta.
$('#export-csv').addEventListener('click', () => {
  const headers = ['Produto','Categoria','Preço','Quantidade','Estoque mínimo','Situação'];
  const rows = state.produtos.map(p => [p.nome, p.categoria_nome, Number(p.preco).toFixed(2).replace('.',','), p.quantidade, p.estoque_minimo, p.estoque_baixo ? 'Estoque baixo' : 'Em dia']);
  const csv = [headers, ...rows].map(row => row.map(value => '"' + String(value ?? '').replace(/"/g,'""') + '"').join(';')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type:'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = 'estoque-produtos.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Relação de produtos exportada.');
});
$('#show-low').addEventListener('click', () => {
  $('#filter-low').checked = true;
  render();
  document.querySelector('#produtos').scrollIntoView({behavior:'smooth'});
  document.querySelectorAll('.nav-link').forEach(n=>n.classList.toggle('active',n.dataset.section==='produtos'));
  $('#page-title').textContent = 'Produtos';
});
