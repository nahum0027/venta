/*
 * Capa de datos. Todo se guarda en el navegador (localStorage) bajo una sola llave.
 * Inventario: cada producto lleva su existencia en su "unidad base" (pieza, m³, bulto, kg...).
 * Cada presentación de venta tiene un "factor" = cuántas unidades base contiene
 * (p. ej. millar = 1000 piezas, ½ m³ = 0.5 m³, tonelada de cemento 25 kg = 40 bultos).
 */
(function () {
  const KEY = 'materiales_db_v1';

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const nowISO = () => new Date().toISOString();
  const round = (n, d = 4) => Math.round((Number(n) || 0) * 10 ** d) / 10 ** d;

  function emptyDB() {
    return {
      version: 1,
      config: {
        negocio: 'Materiales para Construcción',
        direccion: '',
        telefono: '',
        rfc: '',
        piePagina: '¡Gracias por su compra!',
        permitirSinExistencia: true,
        folioVenta: 1,
        folioCotizacion: 1,
        creado: nowISO(),
      },
      productos: [],
      ventas: [],
      movimientos: [],
      clientes: [],
      abonos: [],
    };
  }

  function seedProducts(db) {
    db.productos = (window.SEED_PRODUCTS || []).map((p, i) => ({
      id: uid(),
      codigo: 'P' + String(i + 1).padStart(3, '0'),
      nombre: p.nombre,
      categoria: p.categoria,
      medida: p.medida || '',
      unidad: p.unidad,
      servicio: !!p.servicio,
      stock: 0,
      stockMin: 0,
      costo: 0,
      activo: true,
      presentaciones: p.pres.map(x => ({ id: uid(), nombre: x.nombre, factor: x.factor, precio: x.precio })),
    }));
    return db;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { console.error(e); }
    const db = seedProducts(emptyDB());
    save(db);
    return db;
  }

  function save(db) {
    localStorage.setItem(KEY, JSON.stringify(db));
  }

  const Store = {
    db: load(),
    uid, round, nowISO,
    save() { save(this.db); },

    producto(id) { return this.db.productos.find(p => p.id === id); },
    cliente(id) { return this.db.clientes.find(c => c.id === id); },
    categorias() {
      const s = [];
      this.db.productos.forEach(p => { if (!s.includes(p.categoria)) s.push(p.categoria); });
      return s;
    },

    /** Registra un movimiento y ajusta la existencia. cantidad en unidad base (+ entra, - sale). */
    mover(productoId, cantidad, tipo, referencia = '', nota = '', costoUnit = null) {
      const p = this.producto(productoId);
      if (!p || p.servicio) return;
      const antes = p.stock;
      p.stock = round(p.stock + cantidad);
      this.db.movimientos.push({
        id: uid(), fecha: nowISO(), productoId, tipo,
        cantidad: round(cantidad), antes, despues: p.stock, referencia, nota, costoUnit,
      });
    },

    /** Crea una venta o cotización. */
    registrarVenta(data, esCotizacion = false) {
      const c = this.db.config;
      const folio = esCotizacion ? 'C-' + String(c.folioCotizacion++).padStart(5, '0')
        : 'V-' + String(c.folioVenta++).padStart(5, '0');
      const venta = {
        id: uid(), folio, fecha: nowISO(),
        tipo: esCotizacion ? 'cotizacion' : 'venta',
        estado: esCotizacion ? 'abierta' : 'pagada',
        ...data,
      };
      if (!esCotizacion) {
        venta.items.forEach(it => this.mover(it.productoId, -round(it.cantidad * it.factor), 'venta', folio));
        if (venta.metodo === 'credito') {
          venta.estado = 'credito';
          const cli = this.cliente(venta.clienteId);
          if (cli) cli.saldo = round((cli.saldo || 0) + venta.total, 2);
        }
      }
      this.db.ventas.push(venta);
      this.save();
      return venta;
    },

    cancelarVenta(id, motivo) {
      const v = this.db.ventas.find(x => x.id === id);
      if (!v || v.estado === 'cancelada') return;
      if (v.tipo === 'venta') {
        v.items.forEach(it => this.mover(it.productoId, round(it.cantidad * it.factor), 'cancelacion', v.folio, motivo));
        if (v.metodo === 'credito') {
          const cli = this.cliente(v.clienteId);
          if (cli) cli.saldo = round((cli.saldo || 0) - v.total, 2);
        }
      }
      v.estado = 'cancelada';
      v.motivoCancelacion = motivo;
      v.fechaCancelacion = nowISO();
      this.save();
    },

    abonar(clienteId, monto, metodo, nota) {
      const cli = this.cliente(clienteId);
      if (!cli) return;
      cli.saldo = round((cli.saldo || 0) - monto, 2);
      this.db.abonos.push({ id: uid(), fecha: nowISO(), clienteId, monto: round(monto, 2), metodo, nota });
      this.save();
    },

    exportar() { return JSON.stringify(this.db, null, 1); },
    importar(json) {
      const d = JSON.parse(json);
      if (!d || !Array.isArray(d.productos) || !d.config) throw new Error('Archivo no válido');
      this.db = d; this.save();
    },
    reiniciar(conProductos = true) {
      this.db = conProductos ? seedProducts(emptyDB()) : emptyDB();
      this.save();
    },
  };

  window.Store = Store;
})();
