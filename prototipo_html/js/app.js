(function () {
  const S = window.Store;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const app = $('#app');

  // ---------- Utilidades ----------
  const money = n => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  const qty = n => (Number(n) || 0).toLocaleString('es-MX', { maximumFractionDigits: 3 });
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fdate = iso => new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
  const ftime = iso => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  const fdt = iso => fdate(iso) + ' ' + ftime(iso);
  const dayKey = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const todayKey = () => dayKey(new Date());
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const METODOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', credito: 'Crédito' };
  const TIPOS_MOV = { venta: 'Venta', entrada: 'Entrada', ajuste: 'Ajuste', cancelacion: 'Cancelación', merma: 'Merma' };

  function toast(msg, err = false) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
  }

  function modal(title, body, foot = '', wide = false) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = body;
    $('#modalFoot').innerHTML = foot;
    $('#modal .modal').classList.toggle('wide', wide);
    $('#modal').hidden = false;
    const first = $('#modalBody input:not([type=hidden]), #modalBody select');
    if (first) setTimeout(() => first.focus(), 30);
    return $('#modal');
  }
  function closeModal() { $('#modal').hidden = true; }
  $('#modal').addEventListener('click', e => {
    if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

  function confirmar(title, msg, okLabel = 'Confirmar', danger = false) {
    return new Promise(res => {
      modal(title, `<p>${msg}</p>`,
        `<button class="btn" data-close>Cancelar</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="cfOk">${okLabel}</button>`);
      $('#cfOk').onclick = () => { closeModal(); res(true); };
      $$('#modal [data-close]').forEach(b => b.addEventListener('click', () => res(false), { once: true }));
    });
  }

  function stockBadge(p) {
    if (p.servicio) return '<span class="badge b-info">Servicio</span>';
    if (p.stock <= 0) return `<span class="badge b-bad">${qty(p.stock)} ${esc(p.unidad)}</span>`;
    if (p.stockMin > 0 && p.stock <= p.stockMin) return `<span class="badge b-warn">${qty(p.stock)} ${esc(p.unidad)}</span>`;
    return `<span class="badge b-ok">${qty(p.stock)} ${esc(p.unidad)}</span>`;
  }
  const precioBase = p => (p.presentaciones[0] || {}).precio || 0;
  const productoLabel = p => p.nombre + (p.medida ? ' · ' + p.medida : '');

  function downloadFile(name, content, type = 'text/plain') {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function toCSV(rows) {
    return '﻿' + rows.map(r => r.map(v => {
      const s = String(v ?? '');
      return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',')).join('\n');
  }

  // ---------- Router ----------
  const routes = {};
  function render() {
    const [route, param] = (location.hash.replace('#/', '') || 'inicio').split('/');
    $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.route === route));
    $('#brandName').textContent = S.db.config.negocio;
    (routes[route] || routes.inicio)(param);
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);
  const go = r => { if (location.hash === '#/' + r) render(); else location.hash = '#/' + r; };

  // =====================================================================
  // INICIO
  // =====================================================================
  routes.inicio = () => {
    const ventas = S.db.ventas.filter(v => v.tipo === 'venta' && v.estado !== 'cancelada');
    const hoy = ventas.filter(v => dayKey(v.fecha) === todayKey());
    const mes = ventas.filter(v => { const d = new Date(v.fecha), n = new Date(); return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear(); });
    const sum = arr => arr.reduce((a, v) => a + v.total, 0);
    const bajos = S.db.productos.filter(p => p.activo && !p.servicio && (p.stock <= 0 || (p.stockMin > 0 && p.stock <= p.stockMin)));
    const porCobrar = S.db.clientes.reduce((a, c) => a + Math.max(0, c.saldo || 0), 0);
    const sinPrecio = S.db.productos.filter(p => p.activo && p.presentaciones.every(x => !x.precio));

    // últimos 7 días
    const dias = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = dayKey(d);
      dias.push({ k, label: d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' }), total: sum(ventas.filter(v => dayKey(v.fecha) === k)) });
    }
    const maxD = Math.max(1, ...dias.map(d => d.total));

    // top productos del mes
    const top = {};
    mes.forEach(v => v.items.forEach(it => { top[it.nombre] = (top[it.nombre] || 0) + it.importe; }));
    const topArr = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxT = Math.max(1, ...topArr.map(t => t[1]));

    const sinInventario = S.db.productos.every(p => p.stock === 0) && S.db.movimientos.length === 0;

    app.innerHTML = `
      <div class="page-head">
        <div><h1>Inicio</h1><p>${new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
        <div class="actions"><a class="btn btn-primary btn-lg" href="#/venta">＋ Nueva venta</a></div>
      </div>
      ${sinInventario ? `<div class="alert alert-info" style="margin-bottom:16px">
        <b>Primer paso:</b> captura la existencia actual de cada producto en
        <a href="#/inventario/conteo">Inventario → Conteo físico</a> para que el sistema empiece a llevar el control.</div>` : ''}
      <div class="grid g-4">
        <div class="card kpi"><div class="label">Ventas de hoy</div><div class="value">${money(sum(hoy))}</div><div class="sub">${hoy.length} venta(s)</div></div>
        <div class="card kpi"><div class="label">Ventas del mes</div><div class="value">${money(sum(mes))}</div><div class="sub">${mes.length} venta(s)</div></div>
        <div class="card kpi"><div class="label">Por cobrar (crédito)</div><div class="value">${money(porCobrar)}</div><div class="sub">${S.db.clientes.filter(c => c.saldo > 0).length} cliente(s) con saldo</div></div>
        <div class="card kpi"><div class="label">Productos por surtir</div><div class="value" style="color:${bajos.length ? 'var(--bad)' : 'inherit'}">${bajos.length}</div><div class="sub">sin existencia o bajo mínimo</div></div>
      </div>
      <div class="grid g-2 mt">
        <div class="card card-pad">
          <h2>Ventas últimos 7 días</h2>
          <div style="display:grid;gap:8px">
            ${dias.map(d => `<div style="display:grid;grid-template-columns:70px 1fr 100px;gap:10px;align-items:center;font-size:13px">
              <span class="muted">${d.label}</span><div class="bar"><span style="width:${(d.total / maxD) * 100}%"></span></div><span class="num">${money(d.total)}</span></div>`).join('')}
          </div>
        </div>
        <div class="card card-pad">
          <h2>Lo más vendido este mes</h2>
          ${topArr.length ? `<div style="display:grid;gap:8px">${topArr.map(([n, t]) => `
            <div style="display:grid;grid-template-columns:1fr 100px;gap:10px;font-size:13px"><div><div>${esc(n)}</div><div class="bar" style="margin-top:4px"><span style="width:${(t / maxT) * 100}%"></span></div></div><span class="num">${money(t)}</span></div>`).join('')}</div>`
        : '<div class="empty">Aún no hay ventas este mes.</div>'}
        </div>
      </div>
      <div class="grid g-2 mt">
        <div class="card">
          <div class="card-pad" style="padding-bottom:0"><h2>Por surtir</h2></div>
          ${bajos.length ? `<div class="table-wrap" style="max-height:320px"><table><thead><tr><th>Producto</th><th class="num">Existencia</th><th class="num">Mínimo</th></tr></thead><tbody>
            ${bajos.slice(0, 40).map(p => `<tr><td>${esc(productoLabel(p))}</td><td class="num">${stockBadge(p)}</td><td class="num muted">${qty(p.stockMin)}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty">Todo en orden 👍</div>'}
        </div>
        <div class="card">
          <div class="card-pad" style="padding-bottom:0"><h2>Últimas ventas</h2></div>
          ${ventas.length ? `<div class="table-wrap"><table><thead><tr><th>Folio</th><th>Cliente</th><th>Hora</th><th class="num">Total</th></tr></thead><tbody>
            ${ventas.slice(-8).reverse().map(v => `<tr style="cursor:pointer" data-venta="${v.id}"><td>${v.folio}</td><td>${esc(v.clienteNombre || 'Público general')}</td><td class="muted small">${fdt(v.fecha)}</td><td class="num">${money(v.total)}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty">Sin ventas registradas.</div>'}
          ${sinPrecio.length ? `<div class="card-pad"><div class="alert alert-warn">${sinPrecio.length} producto(s) no tienen precio capturado: ${sinPrecio.slice(0, 5).map(p => esc(p.nombre)).join(', ')}${sinPrecio.length > 5 ? '…' : ''}. <a href="#/productos">Completar precios</a></div></div>` : ''}
        </div>
      </div>`;
    $$('[data-venta]').forEach(r => r.onclick = () => verVenta(r.dataset.venta));
  };

  // =====================================================================
  // PUNTO DE VENTA
  // =====================================================================
  const cart = { items: [], clienteId: '', clienteNombre: '', metodo: 'efectivo', descuento: 0, flete: 0, pagaCon: '', nota: '', entrega: '' };
  let posCat = 'Todas', posQ = '';

  routes.venta = (param) => {
    if (param && param.startsWith('cot-')) cargarCotizacion(param.slice(4));
    const cats = ['Todas', ...S.categorias()];
    app.innerHTML = `
      <div class="page-head"><div><h1>Punto de venta</h1><p>Elige productos, ajusta cantidades y cobra.</p></div></div>
      <div class="pos">
        <div>
          <div class="card card-pad">
            <div class="search"><input class="input" id="posSearch" placeholder="Buscar producto (nombre, medida o código)…" value="${esc(posQ)}" autocomplete="off"></div>
            <div class="chips" style="margin:12px 0 14px">${cats.map(c => `<button class="chip ${c === posCat ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
            <div class="prod-grid" id="posGrid"></div>
          </div>
        </div>
        <div class="card card-pad cart" id="cart"></div>
      </div>`;
    const s = $('#posSearch');
    s.oninput = () => { posQ = s.value; drawGrid(); };
    s.onkeydown = e => {
      if (e.key === 'Enter') { const f = $('#posGrid .prod-card'); if (f) f.click(); }
    };
    $$('[data-cat]').forEach(b => b.onclick = () => { posCat = b.dataset.cat; $$('[data-cat]').forEach(x => x.classList.toggle('active', x === b)); drawGrid(); });
    drawGrid(); drawCart(); s.focus();
  };

  function drawGrid() {
    const q = norm(posQ);
    const list = S.db.productos.filter(p => p.activo &&
      (posCat === 'Todas' || p.categoria === posCat) &&
      (!q || norm(p.nombre + ' ' + p.medida + ' ' + p.codigo).includes(q)));
    $('#posGrid').innerHTML = list.length ? list.map(p => {
      const pr = p.presentaciones.filter(x => x.precio > 0);
      return `<button class="prod-card" data-pid="${p.id}">
        <span class="pn">${esc(p.nombre)}</span>
        <span class="pm">${esc(p.medida || p.categoria)}</span>
        <span class="pp">${pr.length ? money(pr[0].precio) + ' <span class="muted small" style="font-weight:400">/ ' + esc(pr[0].nombre) + '</span>' : '<span class="muted small">Sin precio</span>'}</span>
        <span class="ps">${p.servicio ? '<span class="muted">Servicio</span>' : 'Exist.: ' + stockBadge(p)}${pr.length > 1 ? ' <span class="muted">· ' + pr.length + ' presentaciones</span>' : ''}</span>
      </button>`;
    }).join('') : '<div class="empty" style="grid-column:1/-1">No se encontraron productos.</div>';
    $$('#posGrid [data-pid]').forEach(b => b.onclick = () => elegirPresentacion(b.dataset.pid));
  }

  function elegirPresentacion(pid) {
    const p = S.producto(pid);
    const pres = p.presentaciones;
    let sel = pres.find(x => x.precio > 0) || pres[0];
    modal(productoLabel(p), `
      <div class="small muted" style="margin-bottom:10px">${esc(p.categoria)} · Existencia: ${stockBadge(p)}</div>
      <div class="field" style="margin-bottom:12px"><label>Presentación</label>
        <div class="pres-list">${pres.map(x => `<button class="pres-opt ${x === sel ? 'active' : ''}" data-pres="${x.id}">
          <span>${esc(x.nombre)} ${x.factor !== 1 ? `<span class="muted small">(${qty(x.factor)} ${esc(p.unidad)})</span>` : ''}</span><b>${x.precio ? money(x.precio) : '<span class="muted">sin precio</span>'}</b></button>`).join('')}</div>
      </div>
      <div class="form-grid">
        <div class="field"><label>Cantidad</label><input class="input" id="mQty" type="number" min="0" step="any" value="1"></div>
        <div class="field"><label>Precio unitario</label><input class="input" id="mPrice" type="number" min="0" step="any" value="${sel.precio}"></div>
      </div>
      <div id="mWarn" class="mt"></div>
      <div class="totals"><div class="row"><span>Importe</span><b id="mTotal" class="grand"></b></div></div>`,
      `<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="mAdd">Agregar a la venta</button>`);
    const upd = () => {
      const q = parseFloat($('#mQty').value) || 0, pr = parseFloat($('#mPrice').value) || 0;
      $('#mTotal').textContent = money(q * pr);
      const req = q * sel.factor + enCarrito(p.id);
      $('#mWarn').innerHTML = !p.servicio && req > p.stock
        ? `<div class="alert alert-warn">La existencia registrada (${qty(p.stock)} ${esc(p.unidad)}) no alcanza para ${qty(req)} ${esc(p.unidad)}.${S.db.config.permitirSinExistencia ? ' Se permitirá la venta y el inventario quedará en negativo.' : ''}</div>` : '';
    };
    $$('[data-pres]').forEach(b => b.onclick = () => {
      sel = pres.find(x => x.id === b.dataset.pres);
      $$('[data-pres]').forEach(x => x.classList.toggle('active', x === b));
      $('#mPrice').value = sel.precio; upd(); $('#mQty').select();
    });
    $('#mQty').oninput = upd; $('#mPrice').oninput = upd;
    $('#mQty').onkeydown = $('#mPrice').onkeydown = e => { if (e.key === 'Enter') $('#mAdd').click(); };
    setTimeout(() => $('#mQty').select(), 40);
    upd();
    $('#mAdd').onclick = () => {
      const q = parseFloat($('#mQty').value) || 0, pr = parseFloat($('#mPrice').value) || 0;
      if (q <= 0) return toast('Indica una cantidad mayor a 0', true);
      if (!S.db.config.permitirSinExistencia && !p.servicio && q * sel.factor + enCarrito(p.id) > p.stock)
        return toast('No hay existencia suficiente', true);
      const ex = cart.items.find(i => i.productoId === p.id && i.presId === sel.id && i.precio === pr);
      if (ex) ex.cantidad = S.round(ex.cantidad + q);
      else cart.items.push({ productoId: p.id, presId: sel.id, nombre: productoLabel(p), presentacion: sel.nombre, factor: sel.factor, unidad: p.unidad, cantidad: q, precio: pr });
      closeModal(); drawCart(); toast('Agregado: ' + p.nombre);
      const s = $('#posSearch'); if (s) { s.select(); }
    };
  }
  const enCarrito = pid => cart.items.filter(i => i.productoId === pid).reduce((a, i) => a + i.cantidad * i.factor, 0);

  function cartTotals() {
    const subtotal = cart.items.reduce((a, i) => a + i.cantidad * i.precio, 0);
    const descuento = Math.min(subtotal, parseFloat(cart.descuento) || 0);
    const flete = parseFloat(cart.flete) || 0;
    return { subtotal: S.round(subtotal, 2), descuento: S.round(descuento, 2), flete: S.round(flete, 2), total: S.round(subtotal - descuento + flete, 2) };
  }

  function drawCart() {
    const el = $('#cart'); if (!el) return;
    const t = cartTotals();
    const clientes = [...S.db.clientes].sort((a, b) => a.nombre.localeCompare(b.nombre));
    const cambio = (parseFloat(cart.pagaCon) || 0) - t.total;
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Venta actual</h2>
        ${cart.items.length ? '<button class="btn btn-sm btn-danger" id="cClear">Vaciar</button>' : ''}</div>
      <div class="cart-items">
        ${cart.items.length ? cart.items.map((i, ix) => `
          <div class="cart-item">
            <div><div class="ci-name">${esc(i.nombre)}</div><div class="ci-sub">${esc(i.presentacion)} · ${money(i.precio)}</div></div>
            <div class="ci-total">${money(i.cantidad * i.precio)}</div>
            <div class="qty"><button data-dec="${ix}">−</button><input data-q="${ix}" type="number" step="any" value="${i.cantidad}"><button data-inc="${ix}">＋</button></div>
            <div style="text-align:right"><button class="btn-icon" data-del="${ix}" title="Quitar">🗑</button></div>
          </div>`).join('') : '<div class="empty">Agrega productos desde el catálogo.</div>'}
      </div>
      <div class="totals">
        <div class="row"><span>Subtotal</span><span class="num">${money(t.subtotal)}</span></div>
        <div class="row"><span>Descuento $</span><input class="input" style="width:110px;text-align:right" id="cDesc" type="number" min="0" step="any" value="${cart.descuento || ''}" placeholder="0"></div>
        <div class="row"><span>Flete / envío $</span><input class="input" style="width:110px;text-align:right" id="cFlete" type="number" min="0" step="any" value="${cart.flete || ''}" placeholder="0"></div>
        <div class="row grand"><span>Total</span><span class="num">${money(t.total)}</span></div>
      </div>
      <div class="field mt"><label>Cliente</label>
        <select class="input" id="cCli"><option value="">Público general</option>${clientes.map(c => `<option value="${c.id}" ${c.id === cart.clienteId ? 'selected' : ''}>${esc(c.nombre)}${c.saldo > 0 ? ' (debe ' + money(c.saldo) + ')' : ''}</option>`).join('')}</select>
        <button class="btn btn-sm" id="cNewCli" style="align-self:flex-start">＋ Cliente nuevo</button>
      </div>
      <div class="field mt"><label>Forma de pago</label>
        <div class="pay-methods">${Object.entries(METODOS).map(([k, v]) => `<button data-met="${k}" class="${cart.metodo === k ? 'active' : ''}">${v}</button>`).join('')}</div>
      </div>
      ${cart.metodo === 'efectivo' ? `<div class="form-grid mt">
        <div class="field"><label>Paga con</label><input class="input" id="cPaga" type="number" min="0" step="any" value="${cart.pagaCon}"></div>
        <div class="field"><label>Cambio</label><div class="input" style="background:#faf7f3;font-weight:700" id="cCambio">${cart.pagaCon ? money(Math.max(0, cambio)) : '—'}</div></div></div>` : ''}
      ${cart.metodo === 'credito' && !cart.clienteId ? '<div class="alert alert-warn mt">Para vender a crédito selecciona un cliente.</div>' : ''}
      <div class="field mt"><label>Dirección de entrega / notas</label><input class="input" id="cNota" value="${esc(cart.nota)}" placeholder="Opcional"></div>
      <div class="grid mt" style="grid-template-columns:1fr 2fr;gap:8px">
        <button class="btn btn-lg btn-block" id="cCot" ${cart.items.length ? '' : 'disabled'}>Cotizar</button>
        <button class="btn btn-ok btn-lg btn-block" id="cCobrar" ${cart.items.length ? '' : 'disabled'}>Cobrar ${money(t.total)}</button>
      </div>`;

    $$('[data-dec]', el).forEach(b => b.onclick = () => { const i = cart.items[b.dataset.dec]; i.cantidad = Math.max(0, S.round(i.cantidad - 1)); if (!i.cantidad) cart.items.splice(b.dataset.dec, 1); drawCart(); });
    $$('[data-inc]', el).forEach(b => b.onclick = () => { cart.items[b.dataset.inc].cantidad = S.round(cart.items[b.dataset.inc].cantidad + 1); drawCart(); });
    $$('[data-q]', el).forEach(inp => inp.onchange = () => { const v = parseFloat(inp.value) || 0; if (v <= 0) cart.items.splice(inp.dataset.q, 1); else cart.items[inp.dataset.q].cantidad = v; drawCart(); });
    $$('[data-del]', el).forEach(b => b.onclick = () => { cart.items.splice(b.dataset.del, 1); drawCart(); });
    $$('[data-met]', el).forEach(b => b.onclick = () => { cart.metodo = b.dataset.met; drawCart(); });
    const live = (id, key) => { const i = $(id, el); if (i) i.onchange = () => { cart[key] = i.value; drawCart(); }; };
    live('#cDesc', 'descuento'); live('#cFlete', 'flete');
    const paga = $('#cPaga', el);
    if (paga) paga.oninput = () => { cart.pagaCon = paga.value; const c = (parseFloat(paga.value) || 0) - cartTotals().total; $('#cCambio').textContent = paga.value ? (c < 0 ? 'Faltan ' + money(-c) : money(c)) : '—'; };
    $('#cNota', el).oninput = e => (cart.nota = e.target.value);
    $('#cCli', el).onchange = e => { cart.clienteId = e.target.value; drawCart(); };
    $('#cNewCli', el).onclick = () => editarCliente(null, c => { cart.clienteId = c.id; drawCart(); });
    const clr = $('#cClear', el); if (clr) clr.onclick = () => { resetCart(); drawCart(); };
    $('#cCobrar', el).onclick = () => cobrar(false);
    $('#cCot', el).onclick = () => cobrar(true);
  }

  function resetCart() { Object.assign(cart, { items: [], clienteId: '', metodo: 'efectivo', descuento: 0, flete: 0, pagaCon: '', nota: '', cotizacionId: null }); }

  function cobrar(esCot) {
    if (!cart.items.length) return;
    const t = cartTotals();
    if (!esCot && cart.metodo === 'credito' && !cart.clienteId) return toast('Selecciona un cliente para vender a crédito', true);
    if (!esCot && cart.metodo === 'efectivo' && cart.pagaCon && parseFloat(cart.pagaCon) < t.total) return toast('El pago es menor al total', true);
    const cli = S.cliente(cart.clienteId);
    const venta = S.registrarVenta({
      clienteId: cart.clienteId || null,
      clienteNombre: cli ? cli.nombre : 'Público general',
      items: cart.items.map(i => ({ ...i, importe: S.round(i.cantidad * i.precio, 2) })),
      ...t,
      metodo: esCot ? null : cart.metodo,
      pagaCon: !esCot && cart.metodo === 'efectivo' ? (parseFloat(cart.pagaCon) || t.total) : null,
      nota: cart.nota,
    }, esCot);
    if (!esCot && cart.cotizacionId) {
      const c = S.db.ventas.find(v => v.id === cart.cotizacionId);
      if (c) { c.estado = 'convertida'; c.ventaFolio = venta.folio; S.save(); }
    }
    resetCart();
    drawCart(); drawGrid();
    verVenta(venta.id, true);
  }

  function cargarCotizacion(id) {
    const c = S.db.ventas.find(v => v.id === id);
    if (!c) return;
    resetCart();
    cart.items = c.items.map(i => ({ ...i }));
    cart.clienteId = c.clienteId || '';
    cart.descuento = c.descuento; cart.flete = c.flete; cart.nota = c.nota || '';
    cart.cotizacionId = c.id;
    history.replaceState(null, '', '#/venta');
    toast('Cotización ' + c.folio + ' cargada');
  }

  // =====================================================================
  // DETALLE / TICKET
  // =====================================================================
  function ticketHTML(v) {
    const c = S.db.config;
    return `<div class="ticket">
      <h4>${esc(c.negocio)}</h4>
      ${c.direccion ? `<div class="c">${esc(c.direccion)}</div>` : ''}
      ${c.telefono ? `<div class="c">Tel. ${esc(c.telefono)}</div>` : ''}
      ${c.rfc ? `<div class="c">RFC ${esc(c.rfc)}</div>` : ''}
      <hr>
      <div><b>${v.tipo === 'cotizacion' ? 'COTIZACIÓN' : 'NOTA DE VENTA'}</b> ${v.folio}</div>
      <div>${fdt(v.fecha)}</div>
      <div>Cliente: ${esc(v.clienteNombre)}</div>
      ${v.nota ? `<div>Entrega/nota: ${esc(v.nota)}</div>` : ''}
      <hr>
      <table><tbody>
        ${v.items.map(i => `<tr><td colspan="2">${esc(i.nombre)}</td></tr>
          <tr><td>${qty(i.cantidad)} ${esc(i.presentacion)} x ${money(i.precio)}</td><td class="num">${money(i.importe)}</td></tr>`).join('')}
      </tbody></table>
      <hr>
      <table><tbody>
        <tr><td>Subtotal</td><td class="num">${money(v.subtotal)}</td></tr>
        ${v.descuento ? `<tr><td>Descuento</td><td class="num">-${money(v.descuento)}</td></tr>` : ''}
        ${v.flete ? `<tr><td>Flete</td><td class="num">${money(v.flete)}</td></tr>` : ''}
        <tr><td><b>TOTAL</b></td><td class="num"><b>${money(v.total)}</b></td></tr>
        ${v.metodo ? `<tr><td>Pago</td><td class="num">${METODOS[v.metodo]}</td></tr>` : ''}
        ${v.metodo === 'efectivo' && v.pagaCon ? `<tr><td>Recibido</td><td class="num">${money(v.pagaCon)}</td></tr><tr><td>Cambio</td><td class="num">${money(v.pagaCon - v.total)}</td></tr>` : ''}
      </tbody></table>
      <hr>
      ${v.tipo === 'cotizacion' ? '<div class="c">Precios sujetos a cambio sin previo aviso.</div>' : ''}
      ${v.estado === 'cancelada' ? '<div class="c"><b>*** CANCELADA ***</b></div>' : ''}
      <div class="c">${esc(c.piePagina)}</div>
    </div>`;
  }
  function imprimir(v) {
    $('#printArea').innerHTML = ticketHTML(v);
    setTimeout(() => window.print(), 50);
  }

  function estadoBadge(v) {
    const m = { pagada: 'b-ok', credito: 'b-warn', cancelada: 'b-bad', abierta: 'b-info', convertida: 'b-accent' };
    const t = { pagada: 'Pagada', credito: 'A crédito', cancelada: 'Cancelada', abierta: 'Cotización', convertida: 'Convertida en venta' };
    return `<span class="badge ${m[v.estado] || ''}">${t[v.estado] || v.estado}</span>`;
  }

  function verVenta(id, recien = false) {
    const v = S.db.ventas.find(x => x.id === id);
    if (!v) return;
    const esCot = v.tipo === 'cotizacion';
    modal((esCot ? 'Cotización ' : 'Venta ') + v.folio, `
      ${recien ? `<div class="alert ${esCot ? 'alert-info' : 'alert-info'}" style="margin-bottom:12px">${esCot ? 'Cotización guardada. No se descontó inventario.' : '✔ Venta registrada y descontada del inventario.'}
        ${!esCot && v.metodo === 'efectivo' && v.pagaCon > v.total ? `<div style="font-size:20px;font-weight:800;margin-top:4px">Cambio: ${money(v.pagaCon - v.total)}</div>` : ''}</div>` : ''}
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div><div><b>${esc(v.clienteNombre)}</b></div><div class="small muted">${fdt(v.fecha)}${v.metodo ? ' · ' + METODOS[v.metodo] : ''}</div>
        ${v.nota ? `<div class="small">Nota: ${esc(v.nota)}</div>` : ''}</div>
        <div>${estadoBadge(v)}</div>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Producto</th><th>Presentación</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">Importe</th></tr></thead><tbody>
        ${v.items.map(i => `<tr><td>${esc(i.nombre)}</td><td>${esc(i.presentacion)}</td><td class="num">${qty(i.cantidad)}</td><td class="num">${money(i.precio)}</td><td class="num">${money(i.importe)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="totals" style="max-width:280px;margin-left:auto">
        <div class="row"><span>Subtotal</span><span>${money(v.subtotal)}</span></div>
        ${v.descuento ? `<div class="row"><span>Descuento</span><span>-${money(v.descuento)}</span></div>` : ''}
        ${v.flete ? `<div class="row"><span>Flete</span><span>${money(v.flete)}</span></div>` : ''}
        <div class="row grand"><span>Total</span><span>${money(v.total)}</span></div>
      </div>
      ${v.estado === 'cancelada' ? `<div class="alert alert-warn mt">Cancelada el ${fdt(v.fechaCancelacion)}${v.motivoCancelacion ? ': ' + esc(v.motivoCancelacion) : ''}</div>` : ''}
      ${v.estado === 'convertida' ? `<div class="alert alert-info mt">Convertida en la venta ${v.ventaFolio}</div>` : ''}`,
      `${v.estado !== 'cancelada' && v.estado !== 'convertida' ? `<button class="btn btn-danger" id="vCancel" style="margin-right:auto">${esCot ? 'Descartar' : 'Cancelar venta'}</button>` : ''}
       ${esCot && v.estado === 'abierta' ? '<button class="btn btn-primary" id="vConv">Convertir en venta</button>' : ''}
       <button class="btn" id="vPrint">🖨 Imprimir</button><button class="btn" data-close>Cerrar</button>`, true);
    $('#vPrint').onclick = () => imprimir(v);
    const conv = $('#vConv'); if (conv) conv.onclick = () => { closeModal(); location.hash = '#/venta/cot-' + v.id; };
    const can = $('#vCancel');
    if (can) can.onclick = () => {
      modal('Cancelar ' + v.folio, `<p>${esCot ? 'La cotización se marcará como descartada.' : 'Se regresará la mercancía al inventario' + (v.metodo === 'credito' ? ' y se descontará del saldo del cliente' : '') + '.'}</p>
        <div class="field"><label>Motivo</label><input class="input" id="motivo" placeholder="Ej. el cliente devolvió el material"></div>`,
        `<button class="btn" data-close>Volver</button><button class="btn btn-danger" id="okCancel">Confirmar cancelación</button>`);
      $('#okCancel').onclick = () => { S.cancelarVenta(v.id, $('#motivo').value); closeModal(); toast(v.folio + ' cancelada'); render(); };
    };
  }

  // =====================================================================
  // VENTAS Y COTIZACIONES
  // =====================================================================
  let ventasTab = 'venta', ventasDesde = '', ventasHasta = '', ventasQ = '';
  routes.ventas = () => {
    if (!ventasDesde) { const d = new Date(); d.setDate(1); ventasDesde = dayKey(d); ventasHasta = todayKey(); }
    app.innerHTML = `
      <div class="page-head"><div><h1>Ventas y cotizaciones</h1><p>Consulta, reimprime o cancela notas.</p></div>
        <div class="actions"><button class="btn" id="vExport">⇩ Exportar a Excel (CSV)</button><a class="btn btn-primary" href="#/venta">＋ Nueva venta</a></div></div>
      <div class="tabs"><button class="tab ${ventasTab === 'venta' ? 'active' : ''}" data-t="venta">Ventas</button><button class="tab ${ventasTab === 'cotizacion' ? 'active' : ''}" data-t="cotizacion">Cotizaciones</button></div>
      <div class="actions" style="margin-bottom:12px">
        <div class="field"><label>Desde</label><input type="date" class="input" id="vDesde" value="${ventasDesde}"></div>
        <div class="field"><label>Hasta</label><input type="date" class="input" id="vHasta" value="${ventasHasta}"></div>
        <div class="field" style="flex:1;min-width:200px"><label>Buscar</label><div class="search"><input class="input" id="vQ" placeholder="Folio, cliente o producto" value="${esc(ventasQ)}"></div></div>
      </div>
      <div class="card" id="vList"></div>`;
    $$('[data-t]').forEach(b => b.onclick = () => { ventasTab = b.dataset.t; render(); });
    $('#vDesde').onchange = e => { ventasDesde = e.target.value; drawVentas(); };
    $('#vHasta').onchange = e => { ventasHasta = e.target.value; drawVentas(); };
    $('#vQ').oninput = e => { ventasQ = e.target.value; drawVentas(); };
    $('#vExport').onclick = () => {
      const rows = [['Folio', 'Fecha', 'Cliente', 'Estado', 'Forma de pago', 'Producto', 'Presentación', 'Cantidad', 'Precio', 'Importe', 'Descuento venta', 'Flete venta', 'Total venta']];
      filtrarVentas().forEach(v => v.items.forEach(i => rows.push([v.folio, fdt(v.fecha), v.clienteNombre, v.estado, METODOS[v.metodo] || '', i.nombre, i.presentacion, i.cantidad, i.precio, i.importe, v.descuento, v.flete, v.total])));
      downloadFile(`ventas_${ventasDesde}_${ventasHasta}.csv`, toCSV(rows), 'text/csv');
    };
    drawVentas();
  };
  function filtrarVentas() {
    const q = norm(ventasQ);
    return S.db.ventas.filter(v => v.tipo === ventasTab &&
      (!ventasDesde || dayKey(v.fecha) >= ventasDesde) && (!ventasHasta || dayKey(v.fecha) <= ventasHasta) &&
      (!q || norm(v.folio + ' ' + v.clienteNombre + ' ' + v.items.map(i => i.nombre).join(' ')).includes(q))).reverse();
  }
  function drawVentas() {
    const list = filtrarVentas();
    const total = list.filter(v => v.estado !== 'cancelada' && v.estado !== 'convertida').reduce((a, v) => a + v.total, 0);
    $('#vList').innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>Folio</th><th>Fecha</th><th>Cliente</th><th>Productos</th><th>Pago</th><th>Estado</th><th class="num">Total</th></tr></thead><tbody>
      ${list.map(v => `<tr style="cursor:pointer" data-v="${v.id}"><td><b>${v.folio}</b></td><td class="small">${fdt(v.fecha)}</td><td>${esc(v.clienteNombre)}</td>
        <td class="small muted">${esc(v.items.map(i => i.nombre).slice(0, 2).join(', '))}${v.items.length > 2 ? ` +${v.items.length - 2}` : ''}</td>
        <td class="small">${METODOS[v.metodo] || '—'}</td><td>${estadoBadge(v)}</td><td class="num">${money(v.total)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="6" style="text-align:right"><b>Total (sin canceladas)</b></td><td class="num"><b>${money(total)}</b></td></tr></tfoot></table></div>`
      : `<div class="empty">No hay ${ventasTab === 'venta' ? 'ventas' : 'cotizaciones'} en este periodo.</div>`;
    $$('[data-v]').forEach(r => r.onclick = () => verVenta(r.dataset.v));
  }

  // =====================================================================
  // PRODUCTOS Y PRECIOS
  // =====================================================================
  let prodQ = '', prodCat = 'Todas';
  routes.productos = () => {
    const cats = ['Todas', ...S.categorias()];
    app.innerHTML = `
      <div class="page-head"><div><h1>Productos y precios</h1><p>${S.db.productos.length} productos en catálogo. Cada producto puede venderse en varias presentaciones (pieza, millar, m³, carretilla, bulto, tonelada…).</p></div>
        <div class="actions"><button class="btn" id="pExport">⇩ Lista de precios (CSV)</button><button class="btn btn-primary" id="pNew">＋ Nuevo producto</button></div></div>
      <div class="actions" style="margin-bottom:12px">
        <div class="search" style="flex:1;min-width:220px"><input class="input" id="pQ" placeholder="Buscar producto…" value="${esc(prodQ)}"></div>
        <select class="input" id="pCat" style="width:auto">${cats.map(c => `<option ${c === prodCat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      </div>
      <div class="card" id="pList"></div>`;
    $('#pQ').oninput = e => { prodQ = e.target.value; drawProductos(); };
    $('#pCat').onchange = e => { prodCat = e.target.value; drawProductos(); };
    $('#pNew').onclick = () => editarProducto(null);
    $('#pExport').onclick = () => {
      const rows = [['Código', 'Categoría', 'Producto', 'Medida', 'Unidad base', 'Presentación', 'Equivale a (unidad base)', 'Precio']];
      S.db.productos.forEach(p => p.presentaciones.forEach(x => rows.push([p.codigo, p.categoria, p.nombre, p.medida, p.unidad, x.nombre, x.factor, x.precio])));
      downloadFile('lista_de_precios.csv', toCSV(rows), 'text/csv');
    };
    drawProductos();
  };
  function drawProductos() {
    const q = norm(prodQ);
    const list = S.db.productos.filter(p => (prodCat === 'Todas' || p.categoria === prodCat) && (!q || norm(p.nombre + ' ' + p.medida + ' ' + p.codigo).includes(q)));
    let lastCat = null;
    $('#pList').innerHTML = list.length ? `<div class="table-wrap"><table><thead><tr><th>Código</th><th>Producto</th><th>Medida</th><th>Precios</th><th class="num">Existencia</th><th></th></tr></thead><tbody>
      ${list.map(p => {
      const head = p.categoria !== lastCat ? `<tr class="cat-row"><td colspan="6">${esc(p.categoria)}</td></tr>` : '';
      lastCat = p.categoria;
      return head + `<tr style="${p.activo ? '' : 'opacity:.5'}"><td class="small muted">${esc(p.codigo)}</td>
        <td><b>${esc(p.nombre)}</b>${p.activo ? '' : ' <span class="badge">Inactivo</span>'}</td><td class="small">${esc(p.medida)}</td>
        <td class="small">${p.presentaciones.map(x => `<span style="white-space:nowrap">${esc(x.nombre)}: <b>${x.precio ? money(x.precio) : '<span class="badge b-warn">sin precio</span>'}</b></span>`).join(' &nbsp;·&nbsp; ')}</td>
        <td class="num">${stockBadge(p)}</td><td class="num"><button class="btn btn-sm" data-edit="${p.id}">Editar</button></td></tr>`;
    }).join('')}</tbody></table></div>` : '<div class="empty">Sin resultados.</div>';
    $$('[data-edit]').forEach(b => b.onclick = () => editarProducto(b.dataset.edit));
  }

  function editarProducto(id) {
    const p = id ? JSON.parse(JSON.stringify(S.producto(id))) : {
      id: null, codigo: 'P' + String(S.db.productos.length + 1).padStart(3, '0'), nombre: '', categoria: prodCat !== 'Todas' ? prodCat : '', medida: '',
      unidad: 'pieza', servicio: false, stock: 0, stockMin: 0, costo: 0, activo: true,
      presentaciones: [{ id: S.uid(), nombre: 'pieza', factor: 1, precio: 0 }],
    };
    const cats = S.categorias();
    const presRows = () => p.presentaciones.map((x, i) => `<tr>
        <td><input class="input" data-pn="${i}" value="${esc(x.nombre)}" placeholder="p. ej. carretilla"></td>
        <td><input class="input" data-pf="${i}" type="number" step="any" min="0" value="${x.factor}"></td>
        <td><input class="input" data-pp="${i}" type="number" step="any" min="0" value="${x.precio}"></td>
        <td><button class="btn-icon" data-pdel="${i}" ${p.presentaciones.length < 2 ? 'disabled' : ''}>🗑</button></td></tr>`).join('');
    modal(id ? 'Editar producto' : 'Nuevo producto', `
      <div class="form-grid">
        <div class="field full"><label>Nombre</label><input class="input" id="fNombre" value="${esc(p.nombre)}"></div>
        <div class="field"><label>Categoría</label><input class="input" id="fCat" list="catList" value="${esc(p.categoria)}"><datalist id="catList">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
        <div class="field"><label>Medida / descripción</label><input class="input" id="fMed" value="${esc(p.medida)}"></div>
        <div class="field"><label>Código</label><input class="input" id="fCod" value="${esc(p.codigo)}"></div>
        <div class="field"><label>Unidad base de inventario</label><input class="input" id="fUni" value="${esc(p.unidad)}" list="uniList">
          <datalist id="uniList">${['pieza', 'm³', 'm²', 'metro', 'bulto', 'kg', 'rollo', 'litro', 'costal', 'viaje'].map(u => `<option value="${u}">`).join('')}</datalist>
          <span class="hint">El inventario se cuenta en esta unidad.</span></div>
        <div class="field"><label>Existencia mínima (alerta)</label><input class="input" id="fMin" type="number" step="any" min="0" value="${p.stockMin}"></div>
        <div class="field"><label>Costo de compra por unidad base</label><input class="input" id="fCosto" type="number" step="any" min="0" value="${p.costo}"><span class="hint">Opcional, para calcular utilidad.</span></div>
        <div class="field full" style="flex-direction:row;gap:18px">
          <label style="display:flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" id="fServ" ${p.servicio ? 'checked' : ''}> Es un servicio (no lleva inventario)</label>
          <label style="display:flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" id="fAct" ${p.activo ? 'checked' : ''}> Activo (aparece en ventas)</label>
        </div>
      </div>
      <h4 style="margin:18px 0 6px">Presentaciones y precios de venta</h4>
      <p class="small muted" style="margin:0 0 8px">“Equivale a” = cuántas unidades base contiene. Ej.: millar = 1000 piezas; ½ m³ = 0.5; carretilla ≈ 0.06 m³; tonelada de bulto de 25 kg = 40.</p>
      <table><thead><tr><th>Presentación</th><th>Equivale a (<span id="uLbl">${esc(p.unidad)}</span>)</th><th>Precio de venta</th><th></th></tr></thead><tbody id="presBody">${presRows()}</tbody></table>
      <button class="btn btn-sm mt" id="addPres">＋ Agregar presentación</button>`,
      `${id ? '<button class="btn btn-danger" id="fDel" style="margin-right:auto">Eliminar</button>' : ''}<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="fSave">Guardar</button>`, true);

    const syncPres = () => {
      $$('[data-pn]').forEach(i => p.presentaciones[i.dataset.pn].nombre = i.value.trim());
      $$('[data-pf]').forEach(i => p.presentaciones[i.dataset.pf].factor = parseFloat(i.value) || 0);
      $$('[data-pp]').forEach(i => p.presentaciones[i.dataset.pp].precio = parseFloat(i.value) || 0);
    };
    const bindPres = () => {
      $$('[data-pdel]').forEach(b => b.onclick = () => { syncPres(); p.presentaciones.splice(b.dataset.pdel, 1); $('#presBody').innerHTML = presRows(); bindPres(); });
    };
    bindPres();
    $('#fUni').oninput = e => ($('#uLbl').textContent = e.target.value);
    $('#addPres').onclick = () => { syncPres(); p.presentaciones.push({ id: S.uid(), nombre: '', factor: 1, precio: 0 }); $('#presBody').innerHTML = presRows(); bindPres(); };
    $('#fSave').onclick = () => {
      syncPres();
      const data = {
        nombre: $('#fNombre').value.trim(), categoria: $('#fCat').value.trim() || 'Otros', medida: $('#fMed').value.trim(),
        codigo: $('#fCod').value.trim(), unidad: $('#fUni').value.trim() || 'pieza', stockMin: parseFloat($('#fMin').value) || 0,
        costo: parseFloat($('#fCosto').value) || 0, servicio: $('#fServ').checked, activo: $('#fAct').checked,
        presentaciones: p.presentaciones.filter(x => x.nombre),
      };
      if (!data.nombre) return toast('Escribe el nombre del producto', true);
      if (!data.presentaciones.length) return toast('Agrega al menos una presentación', true);
      if (data.presentaciones.some(x => x.factor <= 0)) return toast('La equivalencia debe ser mayor a 0', true);
      if (id) Object.assign(S.producto(id), data);
      else S.db.productos.push({ id: S.uid(), stock: 0, ...data });
      S.save(); closeModal(); toast('Producto guardado'); render();
    };
    const del = $('#fDel');
    if (del) del.onclick = async () => {
      const usado = S.db.ventas.some(v => v.items.some(i => i.productoId === id));
      if (usado) {
        if (await confirmar('No se puede eliminar', 'Este producto ya tiene ventas registradas. ¿Quieres marcarlo como inactivo para que ya no aparezca en ventas?', 'Marcar inactivo')) {
          S.producto(id).activo = false; S.save(); render();
        }
        return;
      }
      if (await confirmar('Eliminar producto', `¿Eliminar <b>${esc(p.nombre)}</b> del catálogo? Esta acción no se puede deshacer.`, 'Eliminar', true)) {
        S.db.productos = S.db.productos.filter(x => x.id !== id); S.save(); toast('Producto eliminado'); render();
      }
    };
  }

  // =====================================================================
  // INVENTARIO
  // =====================================================================
  let invTab = 'existencias', invQ = '', invCat = 'Todas', kardexProd = '';
  routes.inventario = (param) => {
    if (param) invTab = param;
    const cats = ['Todas', ...S.categorias()];
    const fisicos = S.db.productos.filter(p => !p.servicio);
    const valor = fisicos.reduce((a, p) => a + Math.max(0, p.stock) * (p.costo || 0), 0);
    const valorVenta = fisicos.reduce((a, p) => a + Math.max(0, p.stock) * precioBase(p) / ((p.presentaciones[0] || {}).factor || 1), 0);
    app.innerHTML = `
      <div class="page-head"><div><h1>Inventario</h1><p>Existencias en unidad base. Registra entradas de mercancía, ajustes y conteos físicos.</p></div>
        <div class="actions"><button class="btn" id="iExport">⇩ Exportar (CSV)</button><button class="btn btn-primary" id="iEntrada">＋ Entrada de mercancía</button></div></div>
      <div class="grid g-3" style="margin-bottom:16px">
        <div class="card kpi"><div class="label">Productos con existencia</div><div class="value">${fisicos.filter(p => p.stock > 0).length} / ${fisicos.length}</div></div>
        <div class="card kpi"><div class="label">Valor a precio de venta</div><div class="value">${money(valorVenta)}</div><div class="sub">existencia × precio de la 1ª presentación</div></div>
        <div class="card kpi"><div class="label">Valor a costo</div><div class="value">${money(valor)}</div><div class="sub">${fisicos.some(p => p.costo) ? 'según costo de compra capturado' : 'captura costos en Productos'}</div></div>
      </div>
      <div class="tabs">
        <button class="tab ${invTab === 'existencias' ? 'active' : ''}" data-t="existencias">Existencias</button>
        <button class="tab ${invTab === 'conteo' ? 'active' : ''}" data-t="conteo">Conteo físico</button>
        <button class="tab ${invTab === 'movimientos' ? 'active' : ''}" data-t="movimientos">Movimientos (kardex)</button>
      </div>
      <div class="actions" style="margin-bottom:12px">
        ${invTab === 'movimientos' ? `<select class="input" id="iProd" style="max-width:420px"><option value="">Todos los productos</option>${S.db.productos.filter(p => !p.servicio).map(p => `<option value="${p.id}" ${p.id === kardexProd ? 'selected' : ''}>${esc(productoLabel(p))}</option>`).join('')}</select>`
        : `<div class="search" style="flex:1;min-width:220px"><input class="input" id="iQ" placeholder="Buscar producto…" value="${esc(invQ)}"></div>
           <select class="input" id="iCat" style="width:auto">${cats.map(c => `<option ${c === invCat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`}
      </div>
      <div class="card" id="iBody"></div>`;
    $$('[data-t]').forEach(b => b.onclick = () => go('inventario/' + b.dataset.t));
    const iq = $('#iQ'); if (iq) iq.oninput = e => { invQ = e.target.value; drawInv(); };
    const ic = $('#iCat'); if (ic) ic.onchange = e => { invCat = e.target.value; drawInv(); };
    const ip = $('#iProd'); if (ip) ip.onchange = e => { kardexProd = e.target.value; drawInv(); };
    $('#iEntrada').onclick = () => entradaMercancia();
    $('#iExport').onclick = () => {
      const rows = [['Código', 'Categoría', 'Producto', 'Medida', 'Unidad', 'Existencia', 'Mínimo', 'Costo unitario', 'Valor a costo']];
      fisicos.forEach(p => rows.push([p.codigo, p.categoria, p.nombre, p.medida, p.unidad, p.stock, p.stockMin, p.costo, S.round(p.stock * p.costo, 2)]));
      downloadFile('inventario_' + todayKey() + '.csv', toCSV(rows), 'text/csv');
    };
    drawInv();
  };

  function invFiltrados() {
    const q = norm(invQ);
    return S.db.productos.filter(p => !p.servicio && (invCat === 'Todas' || p.categoria === invCat) && (!q || norm(p.nombre + ' ' + p.medida + ' ' + p.codigo).includes(q)));
  }

  function drawInv() {
    const body = $('#iBody');
    if (invTab === 'existencias') {
      const list = invFiltrados(); let lastCat = null;
      body.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Producto</th><th>Unidad</th><th class="num">Existencia</th><th class="num">Mínimo</th><th class="num">Equivale a</th><th></th></tr></thead><tbody>
        ${list.map(p => {
        const head = p.categoria !== lastCat ? `<tr class="cat-row"><td colspan="6">${esc(p.categoria)}</td></tr>` : ''; lastCat = p.categoria;
        const eq = p.presentaciones.filter(x => x.factor > 1 && p.stock > 0).map(x => `${qty(S.round(p.stock / x.factor, 2))} ${esc(x.nombre)}`).join(' · ');
        return head + `<tr><td><b>${esc(p.nombre)}</b> <span class="muted small">${esc(p.medida)}</span></td><td class="small">${esc(p.unidad)}</td>
          <td class="num">${stockBadge(p)}</td><td class="num muted">${qty(p.stockMin)}</td><td class="num small muted">${eq}</td>
          <td class="num" style="white-space:nowrap"><button class="btn btn-sm" data-in="${p.id}">＋ Entrada</button> <button class="btn btn-sm" data-aj="${p.id}">Ajustar</button> <button class="btn btn-sm" data-kx="${p.id}">Kardex</button></td></tr>`;
      }).join('')}</tbody></table></div>`;
      $$('[data-in]').forEach(b => b.onclick = () => entradaMercancia(b.dataset.in));
      $$('[data-aj]').forEach(b => b.onclick = () => ajustar(b.dataset.aj));
      $$('[data-kx]').forEach(b => b.onclick = () => { kardexProd = b.dataset.kx; go('inventario/movimientos'); });
    } else if (invTab === 'conteo') {
      const list = invFiltrados(); let lastCat = null;
      body.innerHTML = `<div class="card-pad" style="padding-bottom:6px"><div class="alert alert-info">Escribe la cantidad que contaste físicamente en el patio/bodega. Solo se ajustan los productos donde captures un número. Cada diferencia queda registrada como movimiento de “Ajuste”.</div></div>
        <div class="table-wrap"><table><thead><tr><th>Producto</th><th>Unidad</th><th class="num">En sistema</th><th class="num" style="width:160px">Conteo físico</th><th class="num">Diferencia</th></tr></thead><tbody>
        ${list.map(p => {
        const head = p.categoria !== lastCat ? `<tr class="cat-row"><td colspan="5">${esc(p.categoria)}</td></tr>` : ''; lastCat = p.categoria;
        return head + `<tr><td>${esc(p.nombre)} <span class="muted small">${esc(p.medida)}</span></td><td class="small">${esc(p.unidad)}</td><td class="num">${qty(p.stock)}</td>
          <td class="num"><input class="input" style="text-align:right" type="number" step="any" min="0" data-cnt="${p.id}"></td><td class="num" data-dif="${p.id}"></td></tr>`;
      }).join('')}</tbody></table></div>
        <div class="card-pad" style="display:flex;justify-content:flex-end;gap:8px"><button class="btn btn-primary" id="cntSave">Aplicar conteo</button></div>`;
      $$('[data-cnt]').forEach(i => i.oninput = () => {
        const p = S.producto(i.dataset.cnt), d = i.value === '' ? null : S.round(parseFloat(i.value) - p.stock);
        $(`[data-dif="${p.id}"]`).innerHTML = d === null ? '' : `<span class="badge ${d === 0 ? '' : d > 0 ? 'b-ok' : 'b-bad'}">${d > 0 ? '+' : ''}${qty(d)}</span>`;
      });
      $('#cntSave').onclick = async () => {
        const cambios = $$('[data-cnt]').filter(i => i.value !== '').map(i => ({ p: S.producto(i.dataset.cnt), v: parseFloat(i.value) })).filter(c => !isNaN(c.v) && c.v !== c.p.stock);
        if (!cambios.length) return toast('No capturaste cambios', true);
        if (!(await confirmar('Aplicar conteo', `Se ajustará la existencia de <b>${cambios.length}</b> producto(s).`))) return;
        cambios.forEach(c => S.mover(c.p.id, S.round(c.v - c.p.stock), 'ajuste', 'Conteo físico', 'Conteo ' + fdate(S.nowISO())));
        S.save(); toast('Conteo aplicado'); go('inventario/existencias');
      };
    } else {
      const movs = S.db.movimientos.filter(m => !kardexProd || m.productoId === kardexProd).slice().reverse().slice(0, 500);
      body.innerHTML = movs.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th>Referencia</th><th class="num">Cantidad</th><th class="num">Existencia</th><th>Nota</th></tr></thead><tbody>
        ${movs.map(m => { const p = S.producto(m.productoId); return `<tr><td class="small">${fdt(m.fecha)}</td><td>${p ? esc(productoLabel(p)) : '<span class="muted">(eliminado)</span>'}</td>
          <td><span class="badge ${m.cantidad >= 0 ? 'b-ok' : 'b-bad'}">${TIPOS_MOV[m.tipo] || m.tipo}</span></td><td class="small">${esc(m.referencia)}</td>
          <td class="num">${m.cantidad > 0 ? '+' : ''}${qty(m.cantidad)} ${p ? esc(p.unidad) : ''}</td><td class="num muted">${qty(m.antes)} → <b>${qty(m.despues)}</b></td><td class="small muted">${esc(m.nota || '')}</td></tr>`; }).join('')}
        </tbody></table></div>` : '<div class="empty">Sin movimientos registrados.</div>';
    }
  }

  function selectorProducto(selId) {
    return `<select class="input" id="eProd">${S.db.productos.filter(p => !p.servicio).map(p => `<option value="${p.id}" ${p.id === selId ? 'selected' : ''}>${esc(productoLabel(p))}</option>`).join('')}</select>`;
  }

  function entradaMercancia(pid) {
    modal('Entrada de mercancía', `
      <div class="form-grid">
        <div class="field full"><label>Producto</label>${selectorProducto(pid)}</div>
        <div class="field"><label>Presentación recibida</label><select class="input" id="ePres"></select></div>
        <div class="field"><label>Cantidad</label><input class="input" id="eQty" type="number" step="any" min="0"></div>
        <div class="field"><label>Costo total de la compra $</label><input class="input" id="eCosto" type="number" step="any" min="0" placeholder="Opcional"></div>
        <div class="field"><label>Proveedor / nota</label><input class="input" id="eNota" placeholder="Opcional"></div>
        <div class="field full"><div class="alert alert-info" id="eRes"></div></div>
      </div>`, `<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="eSave">Registrar entrada</button>`);
    const fill = () => {
      const p = S.producto($('#eProd').value);
      $('#ePres').innerHTML = p.presentaciones.map(x => `<option value="${x.id}">${esc(x.nombre)}${x.factor !== 1 ? ` (${qty(x.factor)} ${esc(p.unidad)})` : ''}</option>`).join('');
      res();
    };
    const res = () => {
      const p = S.producto($('#eProd').value), x = p.presentaciones.find(y => y.id === $('#ePres').value);
      const q = (parseFloat($('#eQty').value) || 0) * (x ? x.factor : 1);
      $('#eRes').innerHTML = `Existencia actual: <b>${qty(p.stock)} ${esc(p.unidad)}</b> → quedará en <b>${qty(S.round(p.stock + q))} ${esc(p.unidad)}</b>`;
    };
    $('#eProd').onchange = fill; $('#ePres').onchange = res; $('#eQty').oninput = res;
    fill();
    $('#eSave').onclick = () => {
      const p = S.producto($('#eProd').value), x = p.presentaciones.find(y => y.id === $('#ePres').value);
      const q = S.round((parseFloat($('#eQty').value) || 0) * x.factor);
      if (q <= 0) return toast('Indica la cantidad', true);
      const costo = parseFloat($('#eCosto').value) || 0;
      if (costo > 0) p.costo = S.round(costo / q, 4);
      S.mover(p.id, q, 'entrada', 'Compra', $('#eNota').value, costo ? S.round(costo / q, 4) : null);
      S.save(); closeModal(); toast('Entrada registrada'); render();
    };
  }

  function ajustar(pid) {
    const p = S.producto(pid);
    modal('Ajustar existencia', `
      <p><b>${esc(productoLabel(p))}</b><br><span class="muted small">Existencia actual: ${qty(p.stock)} ${esc(p.unidad)}</span></p>
      <div class="form-grid">
        <div class="field"><label>Tipo</label><select class="input" id="aTipo"><option value="ajuste">Ajuste (corrección)</option><option value="merma">Merma / pérdida / daño</option></select></div>
        <div class="field"><label>Nueva existencia (${esc(p.unidad)})</label><input class="input" id="aVal" type="number" step="any" value="${p.stock}"></div>
        <div class="field full"><label>Motivo</label><input class="input" id="aNota" placeholder="Ej. piezas rotas, conteo, se mojó el cemento…"></div>
      </div>`, `<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="aSave">Guardar</button>`);
    $('#aSave').onclick = () => {
      const v = parseFloat($('#aVal').value);
      if (isNaN(v)) return toast('Valor no válido', true);
      const d = S.round(v - p.stock);
      if (d === 0) return closeModal();
      S.mover(p.id, d, $('#aTipo').value, 'Manual', $('#aNota').value);
      S.save(); closeModal(); toast('Existencia actualizada'); render();
    };
  }

  // =====================================================================
  // CLIENTES
  // =====================================================================
  routes.clientes = () => {
    const list = [...S.db.clientes].sort((a, b) => (b.saldo || 0) - (a.saldo || 0) || a.nombre.localeCompare(b.nombre));
    app.innerHTML = `
      <div class="page-head"><div><h1>Clientes y crédito</h1><p>Lleva el control de clientes frecuentes, ventas a crédito (fiado) y abonos.</p></div>
        <div class="actions"><button class="btn btn-primary" id="cNew">＋ Nuevo cliente</button></div></div>
      <div class="card">${list.length ? `<div class="table-wrap"><table><thead><tr><th>Cliente</th><th>Teléfono</th><th>Dirección / obra</th><th class="num">Compras</th><th class="num">Saldo pendiente</th><th></th></tr></thead><tbody>
        ${list.map(c => {
      const compras = S.db.ventas.filter(v => v.clienteId === c.id && v.tipo === 'venta' && v.estado !== 'cancelada');
      return `<tr><td><b>${esc(c.nombre)}</b></td><td class="small">${esc(c.telefono)}</td><td class="small muted">${esc(c.direccion)}</td>
          <td class="num">${money(compras.reduce((a, v) => a + v.total, 0))} <span class="muted small">(${compras.length})</span></td>
          <td class="num">${c.saldo > 0 ? `<span class="badge b-warn">${money(c.saldo)}</span>` : '<span class="muted">$0.00</span>'}</td>
          <td class="num" style="white-space:nowrap">${c.saldo > 0 ? `<button class="btn btn-sm btn-ok" data-ab="${c.id}">Abonar</button> ` : ''}<button class="btn btn-sm" data-ec="${c.id}">Estado de cuenta</button> <button class="btn btn-sm" data-ed="${c.id}">Editar</button></td></tr>`;
    }).join('')}</tbody></table></div>` : '<div class="empty">Aún no hay clientes. Puedes darlos de alta aquí o desde el punto de venta.</div>'}</div>`;
    $('#cNew').onclick = () => editarCliente(null, () => render());
    $$('[data-ed]').forEach(b => b.onclick = () => editarCliente(b.dataset.ed, () => render()));
    $$('[data-ab]').forEach(b => b.onclick = () => abonar(b.dataset.ab));
    $$('[data-ec]').forEach(b => b.onclick = () => estadoCuenta(b.dataset.ec));
  };

  function editarCliente(id, cb) {
    const c = id ? S.cliente(id) : { nombre: '', telefono: '', direccion: '', notas: '' };
    modal(id ? 'Editar cliente' : 'Nuevo cliente', `<div class="form-grid">
      <div class="field full"><label>Nombre</label><input class="input" id="kNom" value="${esc(c.nombre)}"></div>
      <div class="field"><label>Teléfono</label><input class="input" id="kTel" value="${esc(c.telefono)}"></div>
      <div class="field"><label>Dirección / obra</label><input class="input" id="kDir" value="${esc(c.direccion)}"></div>
      <div class="field full"><label>Notas</label><input class="input" id="kNot" value="${esc(c.notas || '')}"></div></div>`,
      `<button class="btn" data-close>Cancelar</button><button class="btn btn-primary" id="kSave">Guardar</button>`);
    $('#kSave').onclick = () => {
      const d = { nombre: $('#kNom').value.trim(), telefono: $('#kTel').value.trim(), direccion: $('#kDir').value.trim(), notas: $('#kNot').value.trim() };
      if (!d.nombre) return toast('Escribe el nombre', true);
      let cli;
      if (id) { cli = Object.assign(S.cliente(id), d); S.db.ventas.forEach(v => { if (v.clienteId === id) v.clienteNombre = d.nombre; }); }
      else { cli = { id: S.uid(), saldo: 0, creado: S.nowISO(), ...d }; S.db.clientes.push(cli); }
      S.save(); closeModal(); toast('Cliente guardado'); cb && cb(cli);
    };
  }

  function abonar(id) {
    const c = S.cliente(id);
    modal('Registrar abono · ' + c.nombre, `<p>Saldo pendiente: <b>${money(c.saldo)}</b></p>
      <div class="form-grid">
        <div class="field"><label>Monto</label><input class="input" id="abM" type="number" step="any" min="0" value="${c.saldo}"></div>
        <div class="field"><label>Forma de pago</label><select class="input" id="abMet">${['efectivo', 'transferencia', 'tarjeta'].map(k => `<option value="${k}">${METODOS[k]}</option>`).join('')}</select></div>
        <div class="field full"><label>Nota</label><input class="input" id="abN"></div></div>`,
      `<button class="btn" data-close>Cancelar</button><button class="btn btn-ok" id="abSave">Registrar abono</button>`);
    $('#abSave').onclick = () => {
      const m = parseFloat($('#abM').value) || 0;
      if (m <= 0) return toast('Monto no válido', true);
      if (m > c.saldo + 0.001) return toast('El abono es mayor al saldo', true);
      S.abonar(id, m, $('#abMet').value, $('#abN').value);
      if (c.saldo <= 0.001) S.db.ventas.forEach(v => { if (v.clienteId === id && v.estado === 'credito') v.estado = 'pagada'; });
      S.save(); closeModal(); toast('Abono registrado'); render();
    };
  }

  function estadoCuenta(id) {
    const c = S.cliente(id);
    const mov = [
      ...S.db.ventas.filter(v => v.clienteId === id && v.tipo === 'venta' && v.metodo === 'credito').map(v => ({ f: v.fecha, d: 'Venta a crédito ' + v.folio + (v.estado === 'cancelada' ? ' (cancelada)' : ''), cargo: v.estado === 'cancelada' ? 0 : v.total, abono: 0 })),
      ...S.db.abonos.filter(a => a.clienteId === id).map(a => ({ f: a.fecha, d: 'Abono · ' + METODOS[a.metodo] + (a.nota ? ' · ' + a.nota : ''), cargo: 0, abono: a.monto })),
    ].sort((a, b) => a.f.localeCompare(b.f));
    let s = 0;
    modal('Estado de cuenta · ' + c.nombre, mov.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Concepto</th><th class="num">Cargo</th><th class="num">Abono</th><th class="num">Saldo</th></tr></thead><tbody>
      ${mov.map(m => { s += m.cargo - m.abono; return `<tr><td class="small">${fdt(m.f)}</td><td>${esc(m.d)}</td><td class="num">${m.cargo ? money(m.cargo) : ''}</td><td class="num">${m.abono ? money(m.abono) : ''}</td><td class="num"><b>${money(s)}</b></td></tr>`; }).join('')}
      </tbody></table></div>` : '<div class="empty">Sin movimientos de crédito.</div>', '<button class="btn" data-close>Cerrar</button>', true);
  }

  // =====================================================================
  // REPORTES
  // =====================================================================
  let repDesde = '', repHasta = '';
  routes.reportes = () => {
    if (!repDesde) { const d = new Date(); d.setDate(1); repDesde = dayKey(d); repHasta = todayKey(); }
    const ventas = S.db.ventas.filter(v => v.tipo === 'venta' && v.estado !== 'cancelada' && dayKey(v.fecha) >= repDesde && dayKey(v.fecha) <= repHasta);
    const total = ventas.reduce((a, v) => a + v.total, 0);
    const porMetodo = {}; ventas.forEach(v => porMetodo[v.metodo] = (porMetodo[v.metodo] || 0) + v.total);
    const abonos = S.db.abonos.filter(a => dayKey(a.fecha) >= repDesde && dayKey(a.fecha) <= repHasta);
    const porProd = {};
    let costoTotal = 0, conCosto = true;
    ventas.forEach(v => v.items.forEach(i => {
      const k = i.productoId; const p = S.producto(k);
      const r = porProd[k] || (porProd[k] = { nombre: i.nombre, unidad: i.unidad, cant: 0, imp: 0, costo: 0, cat: p ? p.categoria : '' });
      r.cant += i.cantidad * i.factor; r.imp += i.importe;
      if (p && p.costo) { const c = p.costo * i.cantidad * i.factor; r.costo += c; costoTotal += c; } else if (p && !p.servicio) conCosto = false;
    }));
    const prods = Object.values(porProd).sort((a, b) => b.imp - a.imp);
    const porCat = {}; prods.forEach(p => porCat[p.cat] = (porCat[p.cat] || 0) + p.imp);
    const maxCat = Math.max(1, ...Object.values(porCat));
    const efectivoCaja = (porMetodo.efectivo || 0) + abonos.filter(a => a.metodo === 'efectivo').reduce((a, x) => a + x.monto, 0);

    app.innerHTML = `
      <div class="page-head"><div><h1>Reportes</h1><p>Resumen de ventas, corte de caja y productos más vendidos.</p></div>
        <div class="actions">
          <div class="field"><label>Desde</label><input type="date" class="input" id="rDesde" value="${repDesde}"></div>
          <div class="field"><label>Hasta</label><input type="date" class="input" id="rHasta" value="${repHasta}"></div>
          <div class="field"><label>&nbsp;</label><div class="actions"><button class="btn btn-sm" data-r="hoy">Hoy</button><button class="btn btn-sm" data-r="semana">7 días</button><button class="btn btn-sm" data-r="mes">Este mes</button></div></div>
        </div></div>
      <div class="grid g-4">
        <div class="card kpi"><div class="label">Ventas</div><div class="value">${money(total)}</div><div class="sub">${ventas.length} nota(s)</div></div>
        <div class="card kpi"><div class="label">Ticket promedio</div><div class="value">${money(ventas.length ? total / ventas.length : 0)}</div></div>
        <div class="card kpi"><div class="label">Efectivo en caja</div><div class="value">${money(efectivoCaja)}</div><div class="sub">ventas en efectivo + abonos en efectivo</div></div>
        <div class="card kpi"><div class="label">Utilidad estimada</div><div class="value">${costoTotal ? money(total - costoTotal) : '—'}</div><div class="sub">${conCosto ? 'con costos capturados' : 'faltan costos de algunos productos'}</div></div>
      </div>
      <div class="grid g-2 mt">
        <div class="card card-pad"><h2>Corte por forma de pago</h2>
          <table><tbody>${Object.entries(METODOS).map(([k, n]) => `<tr><td>${n}</td><td class="num">${money(porMetodo[k] || 0)}</td></tr>`).join('')}
            <tr><td>Abonos recibidos de clientes</td><td class="num">${money(abonos.reduce((a, x) => a + x.monto, 0))}</td></tr>
            <tr><td><b>Total vendido</b></td><td class="num"><b>${money(total)}</b></td></tr></tbody></table></div>
        <div class="card card-pad"><h2>Ventas por categoría</h2>
          ${Object.keys(porCat).length ? `<div style="display:grid;gap:10px">${Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([c, t]) => `
            <div style="display:grid;grid-template-columns:150px 1fr 100px;gap:10px;align-items:center;font-size:13px"><span>${esc(c)}</span><div class="bar"><span style="width:${(t / maxCat) * 100}%"></span></div><span class="num">${money(t)}</span></div>`).join('')}</div>`
        : '<div class="empty">Sin ventas en el periodo.</div>'}</div>
      </div>
      <div class="card mt"><div class="card-pad" style="display:flex;justify-content:space-between;align-items:center;padding-bottom:8px"><h2 style="margin:0">Ventas por producto</h2><button class="btn btn-sm" id="rExport">⇩ CSV</button></div>
        ${prods.length ? `<div class="table-wrap"><table><thead><tr><th>Producto</th><th class="num">Cantidad vendida</th><th class="num">Importe</th><th class="num">Utilidad est.</th></tr></thead><tbody>
          ${prods.map(p => `<tr><td>${esc(p.nombre)}</td><td class="num">${qty(p.cant)} ${esc(p.unidad)}</td><td class="num">${money(p.imp)}</td><td class="num">${p.costo ? money(p.imp - p.costo) : '<span class="muted">—</span>'}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">Sin ventas en el periodo.</div>'}</div>`;
    $('#rDesde').onchange = e => { repDesde = e.target.value; render(); };
    $('#rHasta').onchange = e => { repHasta = e.target.value; render(); };
    $$('[data-r]').forEach(b => b.onclick = () => {
      const d = new Date();
      if (b.dataset.r === 'semana') d.setDate(d.getDate() - 6);
      if (b.dataset.r === 'mes') d.setDate(1);
      repDesde = dayKey(d); repHasta = todayKey(); render();
    });
    $('#rExport').onclick = () => downloadFile(`ventas_por_producto_${repDesde}_${repHasta}.csv`,
      toCSV([['Producto', 'Cantidad', 'Unidad', 'Importe', 'Utilidad estimada'], ...prods.map(p => [p.nombre, S.round(p.cant, 3), p.unidad, S.round(p.imp, 2), p.costo ? S.round(p.imp - p.costo, 2) : ''])]), 'text/csv');
  };

  // =====================================================================
  // CONFIGURACIÓN
  // =====================================================================
  routes.config = () => {
    const c = S.db.config;
    const ultimoRespaldo = localStorage.getItem('materiales_ultimo_respaldo');
    app.innerHTML = `
      <div class="page-head"><div><h1>Configuración</h1><p>Datos del negocio para los tickets, respaldos y opciones generales.</p></div></div>
      <div class="grid g-2">
        <div class="card card-pad"><h2>Datos del negocio</h2>
          <div class="form-grid">
            <div class="field full"><label>Nombre del negocio</label><input class="input" id="cfNeg" value="${esc(c.negocio)}"></div>
            <div class="field full"><label>Dirección</label><input class="input" id="cfDir" value="${esc(c.direccion)}"></div>
            <div class="field"><label>Teléfono</label><input class="input" id="cfTel" value="${esc(c.telefono)}"></div>
            <div class="field"><label>RFC</label><input class="input" id="cfRfc" value="${esc(c.rfc)}"></div>
            <div class="field full"><label>Mensaje al pie del ticket</label><input class="input" id="cfPie" value="${esc(c.piePagina)}"></div>
            <div class="field full"><label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" id="cfNeg0" ${c.permitirSinExistencia ? 'checked' : ''}> Permitir vender aunque el sistema marque existencia insuficiente</label>
              <span class="hint">Recomendado para arena y grava, donde la existencia es aproximada.</span></div>
          </div>
          <div class="mt"><button class="btn btn-primary" id="cfSave">Guardar</button></div>
        </div>
        <div class="card card-pad"><h2>Respaldo de información</h2>
          <p class="small muted">La información se guarda en este equipo y navegador. Descarga un respaldo con frecuencia (por ejemplo, cada semana) y guárdalo en una USB o en la nube.</p>
          <p class="small">Último respaldo: <b>${ultimoRespaldo ? fdt(ultimoRespaldo) : 'nunca'}</b></p>
          <div class="actions"><button class="btn btn-primary" id="bkDown">⇩ Descargar respaldo</button>
            <label class="btn">⇧ Restaurar respaldo<input type="file" id="bkUp" accept=".json,application/json" hidden></label></div>
          <h2 class="mt" style="margin-top:24px">Zona de cuidado</h2>
          <p class="small muted">Borra todas las ventas, clientes y movimientos y vuelve a cargar el catálogo original del Excel.</p>
          <button class="btn btn-danger" id="reset">Reiniciar sistema</button>
          <div class="small muted mt">Registros: ${S.db.productos.length} productos · ${S.db.ventas.length} ventas/cotizaciones · ${S.db.clientes.length} clientes · ${S.db.movimientos.length} movimientos</div>
        </div>
      </div>`;
    $('#cfSave').onclick = () => {
      Object.assign(c, { negocio: $('#cfNeg').value.trim() || 'Mi negocio', direccion: $('#cfDir').value.trim(), telefono: $('#cfTel').value.trim(), rfc: $('#cfRfc').value.trim(), piePagina: $('#cfPie').value.trim(), permitirSinExistencia: $('#cfNeg0').checked });
      S.save(); toast('Configuración guardada'); render();
    };
    $('#bkDown').onclick = () => {
      downloadFile('respaldo_materiales_' + todayKey() + '.json', S.exportar(), 'application/json');
      localStorage.setItem('materiales_ultimo_respaldo', S.nowISO()); render();
    };
    $('#bkUp').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = async () => {
        if (!(await confirmar('Restaurar respaldo', 'Se reemplazará toda la información actual por la del archivo. ¿Continuar?', 'Restaurar', true))) return;
        try { S.importar(r.result); toast('Respaldo restaurado'); render(); } catch (err) { toast('El archivo no es un respaldo válido', true); }
      };
      r.readAsText(f);
    };
    $('#reset').onclick = async () => {
      if (await confirmar('Reiniciar sistema', 'Se borrarán <b>todas</b> las ventas, clientes, movimientos y cambios de precios. Descarga un respaldo antes si lo necesitas. Esta acción no se puede deshacer.', 'Borrar todo', true)) {
        S.reiniciar(true); resetCart(); toast('Sistema reiniciado'); go('inicio');
      }
    };
  };

  // ---------- Inicio ----------
  const tick = () => { $('#clock').textContent = new Date().toLocaleString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  tick(); setInterval(tick, 30000);
  render();
})();
