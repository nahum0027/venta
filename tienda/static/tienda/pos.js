(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const CFG = window.POS_CFG;
  const PRODUCTOS = JSON.parse($('#data-productos').textContent);
  const CLIENTES = JSON.parse($('#data-clientes').textContent);
  const COT = JSON.parse($('#data-cotizacion').textContent);
  const METODOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', credito: 'Crédito' };
  const presIndex = {};
  const ICON_TRASH = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>';
  const ICON_PLUS = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  PRODUCTOS.forEach(p => p.pres.forEach(x => (presIndex[x.id] = { p, x })));

  const money = n => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  const qty = n => (Number(n) || 0).toLocaleString('es-MX', { maximumFractionDigits: 3 });
  const r = (n, d = 3) => Math.round((Number(n) || 0) * 10 ** d) / 10 ** d;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const label = p => p.nombre + (p.medida ? ' ' + p.medida : '');

  function toast(msg, err) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2800);
  }
  function modal(title, body, foot) {
    $('#modalTitle').textContent = title; $('#modalBody').innerHTML = body; $('#modalFoot').innerHTML = foot || ''; $('#modal').hidden = false;
  }
  const closeModal = () => ($('#modal').hidden = true);
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  function stockBadge(p) {
    if (p.servicio) return '<span class="badge b-info">Servicio</span>';
    const c = { agotado: 'b-bad', bajo: 'b-warn', ok: 'b-ok' }[p.estado] || 'b-ok';
    return `<span class="badge ${c}">${qty(p.stock)} ${esc(p.unidad)}</span>`;
  }

  // ------------- carrito (se conserva si se recarga la página)
  const KEY = 'pos_carrito';
  let cart = { items: [], cliente_id: '', metodo: 'efectivo', descuento: '', flete: '', paga_con: '', nota: '', origen_id: null };
  try { const s = JSON.parse(sessionStorage.getItem(KEY)); if (s) cart = Object.assign(cart, s); } catch (e) {}
  cart.items = cart.items.filter(i => presIndex[i.presentacion_id]);
  if (COT) {
    cart = { items: COT.items.filter(i => presIndex[i.presentacion_id]), cliente_id: COT.cliente_id, metodo: 'efectivo',
      descuento: COT.descuento || '', flete: COT.flete || '', paga_con: '', nota: COT.nota || '', origen_id: COT.id };
    history.replaceState(null, '', location.pathname);
    setTimeout(() => toast('Cotización ' + COT.folio + ' cargada'), 100);
  }
  const persist = () => { try { sessionStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {} };
  const enCarrito = pid => cart.items.reduce((a, i) => { const d = presIndex[i.presentacion_id]; return a + (d.p.id === pid ? i.cantidad * d.x.factor : 0); }, 0);

  // ------------- catálogo
  let cat = '', q = '';
  function drawGrid() {
    const nq = norm(q);
    const list = PRODUCTOS.filter(p => (!cat || p.categoria === cat) && (!nq || norm(p.nombre + ' ' + p.medida + ' ' + p.codigo).includes(nq)));
    $('#posGrid').innerHTML = list.length ? list.map(p => {
      const pr = p.pres.filter(x => x.precio > 0);
      return `<button class="prod-card" data-pid="${p.id}"><span class="pn">${esc(p.nombre)}</span><span class="pm">${esc(p.medida || p.categoria)}</span>
        <span class="pp">${pr.length ? money(pr[0].precio) + ' <span class="muted small" style="font-weight:400">/ ' + esc(pr[0].nombre) + '</span>' : '<span class="muted small">Sin precio</span>'}</span>
        <span class="ps">${p.servicio ? 'Servicio' : stockBadge(p)}</span></button>`;
    }).join('') : '<div class="empty" style="grid-column:1/-1">No se encontraron productos.</div>';
    $$('#posGrid [data-pid]').forEach(b => (b.onclick = () => elegir(PRODUCTOS.find(p => p.id == b.dataset.pid))));
  }
  const s = $('#posSearch');
  s.oninput = () => { q = s.value; drawGrid(); };
  s.onkeydown = e => { if (e.key === 'Enter') { const f = $('#posGrid .prod-card'); if (f) f.click(); } };
  $$('#posCats [data-cat]').forEach(b => (b.onclick = () => { cat = b.dataset.cat; $$('#posCats .chip').forEach(x => x.classList.toggle('active', x === b)); drawGrid(); }));

  function elegir(p) {
    let sel = p.pres.find(x => x.precio > 0) || p.pres[0];
    modal(label(p), `
      <div class="small muted" style="margin-bottom:12px">Existencia ${stockBadge(p)}</div>
      <div class="field" style="margin-bottom:12px"><label>Presentación</label><div class="pres-list">${p.pres.map(x => `
        <button class="pres-opt ${x === sel ? 'active' : ''}" data-pres="${x.id}"><span>${esc(x.nombre)} ${x.factor !== 1 ? `<span class="muted small">(${qty(x.factor)} ${esc(p.unidad)})</span>` : ''}</span>
        <b>${x.precio ? money(x.precio) : '<span class="muted">sin precio</span>'}</b></button>`).join('')}</div></div>
      <div class="form-grid"><div class="field"><label>Cantidad</label><input class="input" id="mQty" type="number" min="0" step="any" value="1"></div>
        <div class="field"><label>Precio unitario</label><input class="input" id="mPrice" type="number" min="0" step="any" value="${sel.precio}"></div></div>
      <div id="mWarn" class="mt"></div><div class="totals"><div class="row"><span>Importe</span><b id="mTotal" class="grand"></b></div></div>`,
      '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="mAdd">Agregar a la venta</button>');
    const upd = () => {
      const c = parseFloat($('#mQty').value) || 0, pr = parseFloat($('#mPrice').value) || 0;
      $('#mTotal').textContent = money(c * pr);
      const req = c * sel.factor + enCarrito(p.id);
      $('#mWarn').innerHTML = !p.servicio && req > p.stock ? `<div class="alert alert-warn">La existencia registrada (${qty(p.stock)} ${esc(p.unidad)}) no alcanza para ${qty(req)} ${esc(p.unidad)}.${CFG.permitirSinExistencia ? ' Se permitirá la venta y el inventario quedará en negativo.' : ' No se podrá cobrar.'}</div>` : '';
    };
    $$('[data-pres]').forEach(b => (b.onclick = () => {
      sel = p.pres.find(x => x.id == b.dataset.pres); $$('[data-pres]').forEach(x => x.classList.toggle('active', x === b));
      $('#mPrice').value = sel.precio; upd(); $('#mQty').select();
    }));
    $('#mQty').oninput = $('#mPrice').oninput = upd;
    $('#mQty').onkeydown = $('#mPrice').onkeydown = e => { if (e.key === 'Enter') $('#mAdd').click(); };
    setTimeout(() => $('#mQty').select(), 40); upd();
    $('#mAdd').onclick = () => {
      const c = parseFloat($('#mQty').value) || 0, pr = parseFloat($('#mPrice').value) || 0;
      if (c <= 0) return toast('Indica una cantidad mayor a 0', true);
      const ex = cart.items.find(i => i.presentacion_id === sel.id && i.precio === pr);
      if (ex) ex.cantidad = r(ex.cantidad + c); else cart.items.push({ presentacion_id: sel.id, cantidad: c, precio: pr });
      closeModal(); drawCart(); toast('Agregado: ' + p.nombre); s.select();
    };
  }

  // ------------- carrito
  function totales() {
    const sub = r(cart.items.reduce((a, i) => a + i.cantidad * i.precio, 0), 2);
    const desc = Math.min(sub, parseFloat(cart.descuento) || 0), flete = parseFloat(cart.flete) || 0;
    return { sub, desc, flete, total: r(sub - desc + flete, 2) };
  }
  function drawCart() {
    persist();
    const t = totales(), el = $('#cart');
    const cambio = (parseFloat(cart.paga_con) || 0) - t.total;
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">${cart.origen_id ? 'Venta desde cotización' : 'Venta actual'}</h2>
        ${cart.items.length ? '<button class="btn btn-sm btn-danger" id="cClear">Vaciar</button>' : ''}</div>
      <div class="cart-items">${cart.items.length ? cart.items.map((i, ix) => { const d = presIndex[i.presentacion_id]; return `
        <div class="cart-item"><div><div class="ci-name">${esc(label(d.p))}</div><div class="ci-sub">${money(i.precio)} por ${esc(d.x.nombre)}</div></div>
          <div class="ci-total">${money(i.cantidad * i.precio)}</div>
          <div class="qty"><button data-dec="${ix}" aria-label="Uno menos">−</button><input data-q="${ix}" type="number" step="any" value="${i.cantidad}"><button data-inc="${ix}" aria-label="Uno más">+</button></div>
          <div style="text-align:right"><button class="btn-icon" data-del="${ix}" title="Quitar" aria-label="Quitar">${ICON_TRASH}</button></div></div>`; }).join('') : '<div class="empty">Agrega productos desde el catálogo.</div>'}</div>
      <div class="totals">
        <div class="row"><span>Subtotal</span><span class="num">${money(t.sub)}</span></div>
        <div class="row"><span>Descuento $</span><input class="input" style="width:110px;text-align:right" id="cDesc" type="number" min="0" step="any" value="${cart.descuento}" placeholder="0"></div>
        <div class="row"><span>Flete / envío $</span><input class="input" style="width:110px;text-align:right" id="cFlete" type="number" min="0" step="any" value="${cart.flete}" placeholder="0"></div>
        <div class="row grand"><span>Total</span><span class="num">${money(t.total)}</span></div></div>
      <div class="field mt"><label>Cliente</label><select class="input" id="cCli"><option value="">Público general</option>
        ${CLIENTES.map(c => `<option value="${c.id}" ${String(c.id) === String(cart.cliente_id) ? 'selected' : ''}>${esc(c.nombre)}${c.saldo > 0 ? ' (debe ' + money(c.saldo) + ')' : ''}</option>`).join('')}</select>
        <button class="btn btn-sm" id="cNewCli" style="align-self:flex-start">${ICON_PLUS}Cliente nuevo</button></div>
      <div class="field mt"><label>Forma de pago</label><div class="pay-methods">${Object.entries(METODOS).map(([k, v]) => `<button data-met="${k}" class="${cart.metodo === k ? 'active' : ''}">${v}</button>`).join('')}</div></div>
      ${cart.metodo === 'efectivo' ? `<div class="form-grid mt"><div class="field"><label>Paga con</label><input class="input" id="cPaga" type="number" min="0" step="any" value="${cart.paga_con}"></div>
        <div class="field"><label>Cambio</label><div class="input" style="background:#faf7f3;font-weight:700" id="cCambio">${cart.paga_con ? (cambio < 0 ? 'Faltan ' + money(-cambio) : money(cambio)) : '—'}</div></div></div>` : ''}
      ${cart.metodo === 'credito' && !cart.cliente_id ? '<div class="alert alert-warn mt">Para vender a crédito selecciona un cliente.</div>' : ''}
      <div class="field mt"><label>Dirección de entrega / notas</label><input class="input" id="cNota" value="${esc(cart.nota)}" placeholder="Opcional"></div>
      <div class="grid mt" style="grid-template-columns:1fr 2fr;gap:8px">
        <button class="btn btn-lg btn-block" id="cCot" ${cart.items.length ? '' : 'disabled'}>Cotizar</button>
        <button class="btn btn-ok btn-lg btn-block" id="cCobrar" ${cart.items.length ? '' : 'disabled'}>Cobrar ${money(t.total)}</button></div>`;

    $$('[data-dec]', el).forEach(b => (b.onclick = () => { const i = cart.items[b.dataset.dec]; i.cantidad = r(i.cantidad - 1); if (i.cantidad <= 0) cart.items.splice(b.dataset.dec, 1); drawCart(); }));
    $$('[data-inc]', el).forEach(b => (b.onclick = () => { cart.items[b.dataset.inc].cantidad = r(cart.items[b.dataset.inc].cantidad + 1); drawCart(); }));
    $$('[data-q]', el).forEach(i => (i.onchange = () => { const v = parseFloat(i.value) || 0; if (v <= 0) cart.items.splice(i.dataset.q, 1); else cart.items[i.dataset.q].cantidad = v; drawCart(); }));
    $$('[data-del]', el).forEach(b => (b.onclick = () => { cart.items.splice(b.dataset.del, 1); drawCart(); }));
    $$('[data-met]', el).forEach(b => (b.onclick = () => { cart.metodo = b.dataset.met; drawCart(); }));
    $('#cDesc', el).onchange = e => { cart.descuento = e.target.value; drawCart(); };
    $('#cFlete', el).onchange = e => { cart.flete = e.target.value; drawCart(); };
    const paga = $('#cPaga', el);
    if (paga) paga.oninput = () => { cart.paga_con = paga.value; persist(); const c = (parseFloat(paga.value) || 0) - totales().total; $('#cCambio').textContent = paga.value ? (c < 0 ? 'Faltan ' + money(-c) : money(c)) : '—'; };
    $('#cNota', el).oninput = e => { cart.nota = e.target.value; persist(); };
    $('#cCli', el).onchange = e => { cart.cliente_id = e.target.value; drawCart(); };
    $('#cNewCli', el).onclick = nuevoCliente;
    const clr = $('#cClear', el); if (clr) clr.onclick = () => { if (confirm('¿Vaciar la venta?')) { reset(); drawCart(); } };
    $('#cCobrar', el).onclick = () => enviar('venta');
    $('#cCot', el).onclick = () => enviar('cotizacion');
  }
  function reset() { cart = { items: [], cliente_id: '', metodo: 'efectivo', descuento: '', flete: '', paga_con: '', nota: '', origen_id: null }; }

  function post(url, data) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRFToken': CFG.csrf }, body: JSON.stringify(data) })
      .then(async res => { const j = await res.json().catch(() => ({ ok: false, error: 'Error del servidor' })); if (!j.ok) throw new Error(j.error); return j; });
  }

  let enviando = false;
  function enviar(tipo) {
    if (enviando || !cart.items.length) return;
    const t = totales();
    if (tipo === 'venta' && cart.metodo === 'credito' && !cart.cliente_id) return toast('Selecciona un cliente para vender a crédito', true);
    if (tipo === 'venta' && cart.metodo === 'efectivo' && cart.paga_con && parseFloat(cart.paga_con) < t.total) return toast('El pago es menor al total', true);
    enviando = true;
    post(CFG.registrar, { ...cart, tipo, origen_id: tipo === 'venta' ? cart.origen_id : null })
      .then(j => { reset(); persist(); location.href = j.url; })
      .catch(e => { toast(e.message, true); enviando = false; });
  }

  function nuevoCliente() {
    modal('Cliente nuevo', `<div class="form-grid"><div class="field full"><label>Nombre</label><input class="input" id="kNom"></div>
      <div class="field"><label>Teléfono</label><input class="input" id="kTel"></div><div class="field"><label>Dirección / obra</label><input class="input" id="kDir"></div></div>`,
      '<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="kSave">Guardar</button>');
    setTimeout(() => $('#kNom').focus(), 30);
    $('#kSave').onclick = () => post(CFG.clienteRapido, { nombre: $('#kNom').value, telefono: $('#kTel').value, direccion: $('#kDir').value })
      .then(j => { CLIENTES.push(j.cliente); cart.cliente_id = j.cliente.id; closeModal(); drawCart(); toast('Cliente guardado'); })
      .catch(e => toast(e.message, true));
  }

  drawGrid(); drawCart(); s.focus();
})();
