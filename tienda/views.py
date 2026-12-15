import csv
import json
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.db.models import Count, F, Prefetch, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.http import require_POST

from . import services
from .forms import (AbonoForm, AjusteForm, ClienteForm, ConfiguracionForm, EntradaForm, PresentacionFormSet,
                    ProductoForm)
from .models import Abono, Categoria, Cliente, Configuracion, Movimiento, Presentacion, Producto, Venta, VentaItem

D0 = Decimal('0')
UNIDADES = ['pieza', 'm³', 'm²', 'metro', 'bulto', 'kg', 'rollo', 'litro', 'costal', 'viaje']


# ---------------------------------------------------------------- utilidades
def _rango(request, defecto='mes'):
    """Lee ?desde=&hasta= (YYYY-MM-DD). Devuelve (desde, hasta, inicio_dt, fin_dt)."""
    hoy = timezone.localdate()
    ini = hoy.replace(day=1) if defecto == 'mes' else hoy
    try:
        desde = date.fromisoformat(request.GET.get('desde', '')) if request.GET.get('desde') else ini
        hasta = date.fromisoformat(request.GET.get('hasta', '')) if request.GET.get('hasta') else hoy
    except ValueError:
        desde, hasta = ini, hoy
    tz = timezone.get_current_timezone()
    return desde, hasta, datetime.combine(desde, time.min, tz), datetime.combine(hasta, time.max, tz)


def _csv(nombre, filas):
    resp = HttpResponse(content_type='text/csv; charset=utf-8')
    resp['Content-Disposition'] = f'attachment; filename="{nombre}"'
    resp.write('﻿')
    w = csv.writer(resp)
    for f in filas:
        w.writerow(f)
    return resp


def _productos_qs():
    return Producto.objects.select_related('categoria').prefetch_related('presentaciones')


def _filtrar_productos(qs, request):
    q = request.GET.get('q', '').strip()
    cat = request.GET.get('cat', '')
    if q:
        qs = qs.filter(Q(nombre__icontains=q) | Q(medida__icontains=q) | Q(codigo__icontains=q))
    if cat:
        qs = qs.filter(categoria_id=cat)
    return qs, q, cat


def _por_surtir():
    return Producto.objects.filter(activo=True, es_servicio=False).filter(
        Q(stock__lte=0) | Q(stock_minimo__gt=0, stock__lte=F('stock_minimo')))


# ---------------------------------------------------------------- inicio
@login_required
def inicio(request):
    hoy = timezone.localdate()
    tz = timezone.get_current_timezone()
    ventas = Venta.objects.filter(tipo='venta').exclude(estado='cancelada')
    v_hoy = ventas.filter(fecha__gte=datetime.combine(hoy, time.min, tz))
    v_mes = ventas.filter(fecha__gte=datetime.combine(hoy.replace(day=1), time.min, tz))

    hace7 = hoy - timedelta(days=6)
    por_dia = dict(ventas.filter(fecha__gte=datetime.combine(hace7, time.min, tz))
                   .annotate(d=TruncDate('fecha', tzinfo=tz)).values('d').annotate(t=Sum('total')).values_list('d', 't'))
    dias = [{'fecha': hace7 + timedelta(days=i), 'total': por_dia.get(hace7 + timedelta(days=i), D0)} for i in range(7)]

    top = (VentaItem.objects.filter(venta__in=v_mes).values('descripcion')
           .annotate(t=Sum('importe')).order_by('-t')[:6])

    bajos = _por_surtir()
    ctx = {
        'total_hoy': v_hoy.aggregate(s=Sum('total'))['s'] or D0, 'n_hoy': v_hoy.count(),
        'total_mes': v_mes.aggregate(s=Sum('total'))['s'] or D0, 'n_mes': v_mes.count(),
        'por_cobrar': Cliente.objects.filter(saldo__gt=0).aggregate(s=Sum('saldo'))['s'] or D0,
        'n_deudores': Cliente.objects.filter(saldo__gt=0).count(),
        'bajos': bajos.select_related('categoria')[:40], 'n_bajos': bajos.count(),
        'dias': dias, 'max_dia': max([d['total'] for d in dias] + [Decimal(1)]),
        'top': top, 'max_top': max([t['t'] for t in top] + [Decimal(1)]),
        'ultimas': ventas.select_related('cliente')[:8],
        'sin_precio': [p for p in _productos_qs().filter(activo=True) if p.sin_precio],
        'sin_inventario': not Movimiento.objects.exists(),
    }
    return render(request, 'tienda/inicio.html', ctx)


# ---------------------------------------------------------------- punto de venta
@login_required
def punto_venta(request):
    productos = []
    for p in _productos_qs().filter(activo=True):
        productos.append({
            'id': p.id, 'codigo': p.codigo, 'nombre': p.nombre, 'medida': p.medida, 'categoria': p.categoria.nombre,
            'unidad': p.unidad, 'servicio': p.es_servicio, 'stock': float(p.stock), 'estado': p.estado_stock,
            'pres': [{'id': x.id, 'nombre': x.nombre, 'factor': float(x.factor), 'precio': float(x.precio)}
                     for x in p.presentaciones.all()],
        })
    cotizacion = None
    if request.GET.get('cotizacion'):
        c = get_object_or_404(Venta, pk=request.GET['cotizacion'], tipo='cotizacion', estado='abierta')
        cotizacion = {
            'id': c.id, 'folio': c.folio, 'cliente_id': c.cliente_id or '', 'descuento': float(c.descuento),
            'flete': float(c.flete), 'nota': c.nota,
            'items': [{'presentacion_id': i.presentacion_ref_id, 'cantidad': float(i.cantidad),
                       'precio': float(i.precio)} for i in c.items.all() if i.presentacion_ref_id],
        }
    ctx = {
        'productos': productos,
        'categorias': Categoria.objects.filter(productos__activo=True).distinct(),
        'clientes': [{'id': c.id, 'nombre': c.nombre, 'saldo': float(c.saldo)} for c in Cliente.objects.all()],
        'cotizacion': cotizacion,
        'permitir_sin_existencia': Configuracion.get().permitir_sin_existencia,
    }
    return render(request, 'tienda/punto_venta.html', ctx)


@login_required
@require_POST
def registrar_venta(request):
    try:
        datos = json.loads(request.body)
        venta = services.registrar_venta(datos, request.user)
    except (ValueError, services.ErrorVenta) as e:
        return JsonResponse({'ok': False, 'error': str(e)}, status=400)
    return JsonResponse({'ok': True, 'id': venta.id, 'folio': venta.folio,
                         'url': reverse('venta_detalle', args=[venta.id]) + '?nueva=1'})


@login_required
@require_POST
def cliente_rapido(request):
    form = ClienteForm(json.loads(request.body or '{}'))
    if not form.is_valid():
        return JsonResponse({'ok': False, 'error': 'Escribe el nombre del cliente.'}, status=400)
    c = form.save()
    return JsonResponse({'ok': True, 'cliente': {'id': c.id, 'nombre': c.nombre, 'saldo': 0}})


# ---------------------------------------------------------------- ventas
@login_required
def ventas(request):
    tipo = 'cotizacion' if request.GET.get('tipo') == 'cotizacion' else 'venta'
    desde, hasta, ini, fin = _rango(request)
    q = request.GET.get('q', '').strip()
    qs = (Venta.objects.filter(tipo=tipo, fecha__range=(ini, fin))
          .select_related('cliente', 'vendedor').prefetch_related('items'))
    if q:
        qs = qs.filter(Q(folio__icontains=q) | Q(cliente__nombre__icontains=q) | Q(items__descripcion__icontains=q)).distinct()
    if request.GET.get('exportar'):
        filas = [['Folio', 'Fecha', 'Cliente', 'Estado', 'Forma de pago', 'Vendedor', 'Producto', 'Presentación',
                  'Cantidad', 'Precio', 'Importe', 'Descuento venta', 'Flete venta', 'Total venta']]
        for v in qs:
            for i in v.items.all():
                filas.append([v.folio, timezone.localtime(v.fecha).strftime('%Y-%m-%d %H:%M'), v.cliente_nombre,
                              v.get_estado_display(), v.get_metodo_display(), v.vendedor or '', i.descripcion,
                              i.presentacion, i.cantidad, i.precio, i.importe, v.descuento, v.flete, v.total])
        return _csv(f'{tipo}s_{desde}_{hasta}.csv', filas)
    total = qs.exclude(estado__in=['cancelada', 'convertida']).aggregate(s=Sum('total'))['s'] or D0
    return render(request, 'tienda/ventas.html', {
        'ventas': qs, 'tipo': tipo, 'desde': desde, 'hasta': hasta, 'q': q, 'total': total})


@login_required
def venta_detalle(request, pk):
    v = get_object_or_404(Venta.objects.select_related('cliente', 'vendedor'), pk=pk)
    return render(request, 'tienda/venta_detalle.html', {'v': v, 'nueva': request.GET.get('nueva')})


@login_required
def venta_ticket(request, pk):
    v = get_object_or_404(Venta, pk=pk)
    return render(request, 'tienda/ticket.html', {'v': v})


@login_required
@require_POST
def venta_cancelar(request, pk):
    v = get_object_or_404(Venta, pk=pk)
    try:
        services.cancelar_venta(v, request.POST.get('motivo', ''), request.user)
        messages.success(request, f'{v.folio} cancelada.' + (' La mercancía regresó al inventario.' if v.tipo == 'venta' else ''))
    except services.ErrorVenta as e:
        messages.error(request, str(e))
    return redirect('venta_detalle', pk=pk)


# ---------------------------------------------------------------- productos
@login_required
def productos(request):
    qs, q, cat = _filtrar_productos(_productos_qs(), request)
    if request.GET.get('exportar'):
        filas = [['Código', 'Categoría', 'Producto', 'Medida', 'Unidad base', 'Presentación', 'Equivale a', 'Precio']]
        for p in qs:
            for x in p.presentaciones.all():
                filas.append([p.codigo, p.categoria, p.nombre, p.medida, p.unidad, x.nombre, x.factor, x.precio])
        return _csv('lista_de_precios.csv', filas)
    return render(request, 'tienda/productos.html', {
        'productos': qs, 'q': q, 'cat': cat, 'categorias': Categoria.objects.all(), 'total': Producto.objects.count()})


@login_required
def producto_editar(request, pk=None):
    prod = get_object_or_404(Producto, pk=pk) if pk else Producto(codigo=f'P{Producto.objects.count() + 1:03d}')
    if request.method == 'POST':
        if request.POST.get('accion') == 'eliminar' and pk:
            if VentaItem.objects.filter(producto=prod).exists():
                prod.activo = False
                prod.save(update_fields=['activo'])
                messages.warning(request, 'El producto tiene ventas registradas; se marcó como inactivo en lugar de eliminarlo.')
            else:
                prod.delete()
                messages.success(request, 'Producto eliminado.')
            return redirect('productos')
        form = ProductoForm(request.POST, instance=prod)
        fs = PresentacionFormSet(request.POST, instance=prod)
        if form.is_valid() and fs.is_valid():
            anteriores = dict(prod.presentaciones.values_list('id', 'precio')) if prod.pk else {}
            prod = form.save()
            fs.instance = prod
            for pres in fs.save():
                services.registrar_cambio(pres, anteriores.get(pres.pk), 'manual', request.user)
            messages.success(request, f'Producto «{prod.nombre}» guardado.')
            return redirect(f"{reverse('productos')}?cat={prod.categoria_id}")
    else:
        form = ProductoForm(instance=prod)
        fs = PresentacionFormSet(instance=prod)
    return render(request, 'tienda/producto_form.html', {
        'form': form, 'fs': fs, 'prod': prod, 'categorias': Categoria.objects.all(), 'unidades': UNIDADES})


# ---------------------------------------------------------------- inventario
@login_required
def inventario(request):
    qs, q, cat = _filtrar_productos(_productos_qs().filter(es_servicio=False), request)
    fisicos = list(_productos_qs().filter(es_servicio=False))
    if request.GET.get('exportar'):
        filas = [['Código', 'Categoría', 'Producto', 'Medida', 'Unidad', 'Existencia', 'Mínimo', 'Costo unitario', 'Valor a costo']]
        for p in qs:
            filas.append([p.codigo, p.categoria, p.nombre, p.medida, p.unidad, p.stock, p.stock_minimo, p.costo,
                          round(p.stock * p.costo, 2)])
        return _csv(f'inventario_{timezone.localdate()}.csv', filas)

    valor_costo = sum((max(p.stock, D0) * p.costo for p in fisicos), D0)
    valor_venta = D0
    for p in fisicos:
        pres = p.presentaciones.all()
        if pres and p.stock > 0:
            valor_venta += p.stock * pres[0].precio / pres[0].factor
    filas = []
    for p in qs:
        eq = [f'{(p.stock / x.factor):.2f}'.rstrip('0').rstrip('.') + f' {x.nombre}'
              for x in p.presentaciones.all() if x.factor > 1 and p.stock > 0]
        filas.append((p, ', '.join(eq)))
    return render(request, 'tienda/inventario.html', {
        'filas': filas, 'q': q, 'cat': cat, 'categorias': Categoria.objects.all(), 'tab': 'existencias',
        'con_existencia': sum(1 for p in fisicos if p.stock > 0), 'n_fisicos': len(fisicos),
        'valor_costo': valor_costo, 'valor_venta': valor_venta, 'hay_costos': any(p.costo for p in fisicos)})


@login_required
def inventario_conteo(request):
    qs, q, cat = _filtrar_productos(Producto.objects.select_related('categoria').filter(es_servicio=False), request)
    if request.method == 'POST':
        n = 0
        for p in Producto.objects.filter(es_servicio=False):
            val = request.POST.get(f'conteo_{p.id}', '').strip()
            if val == '':
                continue
            nueva = services.a_decimal(val, None)
            if nueva is None or nueva == p.stock:
                continue
            services.ajustar_existencia(p, nueva, 'ajuste', 'Conteo físico',
                                        f'Conteo {timezone.localdate():%d/%m/%Y}', request.user)
            n += 1
        messages.success(request, f'Conteo aplicado: {n} producto(s) ajustado(s).' if n else 'No capturaste cambios.')
        return redirect('inventario')
    return render(request, 'tienda/inventario_conteo.html', {
        'productos': qs, 'q': q, 'cat': cat, 'categorias': Categoria.objects.all(), 'tab': 'conteo'})


@login_required
def inventario_movimientos(request):
    qs = Movimiento.objects.select_related('producto', 'usuario')
    prod = request.GET.get('producto', '')
    if prod:
        qs = qs.filter(producto_id=prod)
    return render(request, 'tienda/inventario_movimientos.html', {
        'movimientos': qs[:500], 'producto_sel': prod, 'tab': 'movimientos',
        'productos': Producto.objects.filter(es_servicio=False)})


@login_required
def inventario_entrada(request):
    inicial = {}
    if request.GET.get('producto'):
        inicial['presentacion'] = Presentacion.objects.filter(producto_id=request.GET['producto']).first()
    form = EntradaForm(request.POST or None, initial=inicial)
    if request.method == 'POST' and form.is_valid():
        d = form.cleaned_data
        mov = services.entrada_mercancia(d['presentacion'], d['cantidad'], d['costo_total'], d['nota'], request.user)
        p = d['presentacion'].producto
        messages.success(request, f'Entrada registrada: {p}. Existencia ahora {mov.despues.normalize():f} {p.unidad}.')
        return redirect(request.POST.get('siguiente') or 'inventario')
    return render(request, 'tienda/form_simple.html', {
        'form': form, 'titulo': 'Entrada de mercancía',
        'subtitulo': 'Registra lo que llega del proveedor. Se suma a la existencia en la unidad base del producto.',
        'boton': 'Registrar entrada', 'volver': reverse('inventario'),
        'otra': True})


@login_required
def inventario_ajustar(request, pk):
    p = get_object_or_404(Producto, pk=pk, es_servicio=False)
    form = AjusteForm(request.POST or None, initial={'nueva': p.stock.normalize()})
    form.fields['nueva'].label = f'Nueva existencia ({p.unidad})'
    if request.method == 'POST' and form.is_valid():
        d = form.cleaned_data
        services.ajustar_existencia(p, d['nueva'], d['tipo'], 'Manual', d['nota'], request.user)
        messages.success(request, f'Existencia de {p} actualizada.')
        return redirect('inventario')
    return render(request, 'tienda/form_simple.html', {
        'form': form, 'titulo': 'Ajustar existencia',
        'subtitulo': f'{p} — existencia actual: {p.stock.normalize():f} {p.unidad}',
        'boton': 'Guardar', 'volver': reverse('inventario')})


# ---------------------------------------------------------------- clientes
@login_required
def clientes(request):
    qs = Cliente.objects.annotate(
        compras=Sum('ventas__total', filter=Q(ventas__tipo='venta') & ~Q(ventas__estado='cancelada')),
        n_compras=Count('ventas', filter=Q(ventas__tipo='venta') & ~Q(ventas__estado='cancelada')),
    ).order_by('-saldo', 'nombre')
    q = request.GET.get('q', '').strip()
    if q:
        qs = qs.filter(Q(nombre__icontains=q) | Q(telefono__icontains=q))
    return render(request, 'tienda/clientes.html', {'clientes': qs, 'q': q})


@login_required
def cliente_editar(request, pk=None):
    c = get_object_or_404(Cliente, pk=pk) if pk else None
    form = ClienteForm(request.POST or None, instance=c)
    if request.method == 'POST' and form.is_valid():
        c = form.save()
        messages.success(request, 'Cliente guardado.')
        return redirect('cliente_detalle', pk=c.pk)
    return render(request, 'tienda/form_simple.html', {
        'form': form, 'titulo': 'Editar cliente' if c else 'Nuevo cliente', 'boton': 'Guardar',
        'volver': reverse('clientes')})


@login_required
def cliente_detalle(request, pk):
    c = get_object_or_404(Cliente, pk=pk)
    mov = [{'fecha': v.fecha, 'concepto': f'Venta a crédito {v.folio}' + (' (cancelada)' if v.estado == 'cancelada' else ''),
            'cargo': D0 if v.estado == 'cancelada' else v.total, 'abono': D0, 'venta': v}
           for v in c.ventas.filter(tipo='venta', metodo='credito')]
    mov += [{'fecha': a.fecha, 'concepto': f'Abono en {a.get_metodo_display().lower()}' + (f', {a.nota}' if a.nota else ''),
             'cargo': D0, 'abono': a.monto} for a in c.abonos.all()]
    mov.sort(key=lambda m: m['fecha'])
    saldo = D0
    for m in mov:
        saldo += m['cargo'] - m['abono']
        m['saldo'] = saldo
    form = AbonoForm(initial={'monto': c.saldo})
    return render(request, 'tienda/cliente_detalle.html', {
        'c': c, 'movimientos': mov, 'form': form,
        'compras': c.ventas.filter(tipo='venta').order_by('-fecha')[:20]})


@login_required
@require_POST
def cliente_abonar(request, pk):
    c = get_object_or_404(Cliente, pk=pk)
    form = AbonoForm(request.POST)
    if form.is_valid():
        try:
            d = form.cleaned_data
            services.registrar_abono(c, d['monto'], d['metodo'], d['nota'], request.user)
            messages.success(request, 'Abono registrado.')
        except services.ErrorVenta as e:
            messages.error(request, str(e))
    else:
        messages.error(request, 'Revisa el monto del abono.')
    return redirect('cliente_detalle', pk=pk)


# ---------------------------------------------------------------- reportes
@login_required
def reportes(request):
    desde, hasta, ini, fin = _rango(request)
    ventas = Venta.objects.filter(tipo='venta', fecha__range=(ini, fin)).exclude(estado='cancelada')
    total = ventas.aggregate(s=Sum('total'))['s'] or D0
    n = ventas.count()
    por_metodo = dict(ventas.values('metodo').annotate(t=Sum('total')).values_list('metodo', 't'))
    abonos = Abono.objects.filter(fecha__range=(ini, fin))
    total_abonos = abonos.aggregate(s=Sum('monto'))['s'] or D0
    abonos_efectivo = abonos.filter(metodo='efectivo').aggregate(s=Sum('monto'))['s'] or D0

    items = VentaItem.objects.filter(venta__in=ventas).select_related('producto__categoria')
    prods, cats, costo_total, faltan_costos = {}, {}, D0, False
    for i in items:
        r = prods.setdefault(i.producto_id, {'nombre': i.descripcion, 'unidad': i.producto.unidad, 'cant': D0, 'imp': D0, 'costo': D0})
        r['cant'] += i.cantidad_base
        r['imp'] += i.importe
        if i.costo_unitario:
            c = i.costo_unitario * i.cantidad_base
            r['costo'] += c
            costo_total += c
        elif not i.producto.es_servicio:
            faltan_costos = True
        cats[i.producto.categoria.nombre] = cats.get(i.producto.categoria.nombre, D0) + i.importe
    prods = sorted(prods.values(), key=lambda r: -r['imp'])
    for r in prods:
        r['utilidad'] = r['imp'] - r['costo'] if r['costo'] else None

    if request.GET.get('exportar'):
        return _csv(f'ventas_por_producto_{desde}_{hasta}.csv',
                    [['Producto', 'Cantidad', 'Unidad', 'Importe', 'Utilidad estimada']] +
                    [[r['nombre'], round(r['cant'], 3), r['unidad'], r['imp'], r['utilidad'] or ''] for r in prods])

    hoy = timezone.localdate()
    return render(request, 'tienda/reportes.html', {
        'desde': desde, 'hasta': hasta, 'total': total, 'n': n, 'promedio': total / n if n else D0,
        'metodos': [(nombre, por_metodo.get(k, D0)) for k, nombre in Venta.METODOS],
        'total_abonos': total_abonos, 'efectivo_caja': por_metodo.get('efectivo', D0) + abonos_efectivo,
        'utilidad': total - costo_total if costo_total else None, 'faltan_costos': faltan_costos,
        'categorias': sorted(cats.items(), key=lambda x: -x[1]), 'max_cat': max(list(cats.values()) + [Decimal(1)]),
        'productos': prods,
        'atajos': {'hoy': (hoy, hoy), 'semana': (hoy - timedelta(days=6), hoy), 'mes': (hoy.replace(day=1), hoy)},
    })


# ---------------------------------------------------------------- configuración
@login_required
def configuracion(request):
    form = ConfiguracionForm(request.POST or None, instance=Configuracion.get())
    if request.method == 'POST' and form.is_valid():
        form.save()
        messages.success(request, 'Configuración guardada.')
        return redirect('configuracion')
    return render(request, 'tienda/form_simple.html', {
        'form': form, 'titulo': 'Configuración', 'boton': 'Guardar',
        'subtitulo': 'Datos del negocio que aparecen en los tickets y opciones generales.',
        'extra_admin': request.user.is_staff})


# ---------------------------------------------------------------- precios en bloque e historial
REDONDEOS = [('0', 'Sin redondear (centavos)'), ('0.5', 'A 50 centavos'), ('1', 'A peso cerrado'),
             ('5', 'A múltiplo de $5'), ('10', 'A múltiplo de $10')]


@login_required
def precios(request):
    if request.method == 'POST':
        cambios = {}
        for k, v in request.POST.items():
            if k.startswith('precio_') and v.strip() != '':
                nuevo = services.a_decimal(v, None)
                if nuevo is None or nuevo < 0:
                    messages.error(request, f'Precio no válido: «{v}». No se guardó nada.')
                    return redirect(request.get_full_path())
                cambios[int(k[7:])] = nuevo
        origen = 'porcentaje' if services.a_decimal(request.POST.get('pct')) else 'masivo'
        n = services.aplicar_precios(cambios, origen, request.user)
        messages.success(request, f'Se actualizaron {n} precio(s).' if n else 'No hubo cambios de precio.')
        siguiente = request.POST.get('volver') or reverse('precios')
        return redirect(siguiente)

    qs, q, cat = _filtrar_productos(_productos_qs().filter(activo=True), request)
    pct = services.a_decimal(request.GET.get('pct'))
    redondeo = request.GET.get('redondeo', '1')
    if redondeo not in dict(REDONDEOS):
        redondeo = '1'
    filas, n_sugeridos = [], 0
    for p in qs:
        pres = []
        for x in p.presentaciones.all():
            sugerido = None
            if pct and x.precio > 0:
                sugerido = services.redondear(x.precio * (1 + pct / 100), Decimal(redondeo))
                if sugerido != x.precio:
                    n_sugeridos += 1
                else:
                    sugerido = None
            pres.append({'x': x, 'sugerido': sugerido})
        filas.append({'p': p, 'pres': pres})
    filtro = request.GET.copy()
    for k in ('pct', 'redondeo'):
        filtro.pop(k, None)
    return render(request, 'tienda/precios.html', {
        'filas': filas, 'q': q, 'cat': cat, 'categorias': Categoria.objects.all(),
        'pct': request.GET.get('pct', ''), 'redondeo': redondeo, 'redondeos': REDONDEOS, 'n_sugeridos': n_sugeridos,
        'volver': f"{reverse('precios')}?{filtro.urlencode()}",
        'cat_nombre': Categoria.objects.filter(pk=cat).first() if cat else None})


@login_required
def precios_historial(request):
    from .models import CambioPrecio
    desde, hasta, ini, fin = _rango(request)
    qs = CambioPrecio.objects.select_related('producto', 'usuario').filter(fecha__range=(ini, fin))
    prod = request.GET.get('producto', '')
    if prod:
        qs = qs.filter(producto_id=prod)
    if request.GET.get('exportar'):
        return _csv(f'historial_precios_{desde}_{hasta}.csv',
                    [['Fecha', 'Producto', 'Presentación', 'Precio anterior', 'Precio nuevo', 'Variación %', 'Origen', 'Usuario']] +
                    [[timezone.localtime(c.fecha).strftime('%Y-%m-%d %H:%M'), c.producto, c.presentacion_nombre, c.anterior,
                      c.nuevo, round(c.variacion, 1) if c.variacion is not None else '', c.get_origen_display(), c.usuario or '']
                     for c in qs])
    return render(request, 'tienda/precios_historial.html', {
        'cambios': qs[:1000], 'desde': desde, 'hasta': hasta, 'producto_sel': prod,
        'productos': Producto.objects.all()})
