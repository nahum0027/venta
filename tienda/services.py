"""Lógica de negocio: ventas, cancelaciones, inventario y crédito. Todo en transacciones."""
import uuid
from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.utils import timezone

from .models import Abono, Cliente, Configuracion, Movimiento, Presentacion, Producto, Venta, VentaItem

D0 = Decimal('0')


class ErrorVenta(Exception):
    pass


def dinero(x):
    return Decimal(x).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def a_decimal(valor, default=D0):
    try:
        if valor in (None, ''):
            return default
        return Decimal(str(valor))
    except Exception:
        return default


def mover(producto, cantidad, tipo, referencia='', nota='', usuario=None, costo_unitario=None):
    """Registra un movimiento y ajusta la existencia. cantidad en unidad base (+ entra, − sale)."""
    if producto.es_servicio or cantidad == 0:
        return None
    producto = Producto.objects.select_for_update().get(pk=producto.pk)
    antes = producto.stock
    producto.stock = antes + cantidad
    producto.save(update_fields=['stock'])
    return Movimiento.objects.create(
        producto=producto, tipo=tipo, cantidad=cantidad, antes=antes, despues=producto.stock,
        referencia=referencia, nota=nota, usuario=usuario, costo_unitario=costo_unitario)


def _asignar_folio(venta):
    prefijo = 'C' if venta.es_cotizacion else 'V'
    venta.folio = f'{prefijo}-{venta.pk:05d}'
    venta.save(update_fields=['folio'])


@transaction.atomic
def registrar_venta(datos, usuario=None):
    """
    datos = {
      tipo: 'venta'|'cotizacion', cliente_id, metodo, descuento, flete, paga_con, nota, origen_id,
      items: [{presentacion_id, cantidad, precio}]
    }
    """
    es_cot = datos.get('tipo') == Venta.TIPO_COTIZACION
    config = Configuracion.get()
    items = datos.get('items') or []
    if not items:
        raise ErrorVenta('La venta no tiene productos.')

    cliente = None
    if datos.get('cliente_id'):
        cliente = Cliente.objects.select_for_update().filter(pk=datos['cliente_id']).first()
        if not cliente:
            raise ErrorVenta('Cliente no encontrado.')

    metodo = '' if es_cot else (datos.get('metodo') or 'efectivo')
    if metodo not in dict(Venta.METODOS) and not es_cot:
        raise ErrorVenta('Forma de pago no válida.')
    if metodo == 'credito' and not cliente:
        raise ErrorVenta('Para vender a crédito selecciona un cliente.')

    lineas, subtotal, requerido = [], D0, {}
    for it in items:
        pres = Presentacion.objects.select_related('producto').filter(pk=it.get('presentacion_id')).first()
        if not pres:
            raise ErrorVenta('Presentación no encontrada.')
        cant = a_decimal(it.get('cantidad'))
        precio = a_decimal(it.get('precio'), pres.precio)
        if cant <= 0:
            raise ErrorVenta(f'Cantidad no válida para {pres.producto.nombre}.')
        if precio < 0:
            raise ErrorVenta('Precio no válido.')
        importe = dinero(cant * precio)
        subtotal += importe
        requerido[pres.producto_id] = requerido.get(pres.producto_id, D0) + cant * pres.factor
        lineas.append((pres, cant, precio, importe))

    if not es_cot and not config.permitir_sin_existencia:
        for pid, req in requerido.items():
            p = Producto.objects.get(pk=pid)
            if not p.es_servicio and req > p.stock:
                raise ErrorVenta(f'No hay existencia suficiente de {p.nombre} (hay {p.stock.normalize()} {p.unidad}).')

    subtotal = dinero(subtotal)
    descuento = min(subtotal, dinero(a_decimal(datos.get('descuento'))))
    flete = dinero(a_decimal(datos.get('flete')))
    total = subtotal - descuento + flete
    paga_con = None
    if metodo == 'efectivo':
        paga_con = dinero(a_decimal(datos.get('paga_con'), total)) or total
        if paga_con < total:
            raise ErrorVenta('El pago es menor al total.')

    venta = Venta.objects.create(
        folio=uuid.uuid4().hex[:20],
        tipo=Venta.TIPO_COTIZACION if es_cot else Venta.TIPO_VENTA,
        estado='abierta' if es_cot else ('credito' if metodo == 'credito' else 'pagada'),
        cliente=cliente, vendedor=usuario, metodo=metodo,
        subtotal=subtotal, descuento=descuento, flete=flete, total=total, paga_con=paga_con,
        nota=(datos.get('nota') or '')[:250])
    _asignar_folio(venta)

    for pres, cant, precio, importe in lineas:
        VentaItem.objects.create(
            venta=venta, producto=pres.producto, presentacion_ref=pres, descripcion=str(pres.producto), presentacion=pres.nombre,
            factor=pres.factor, cantidad=cant, precio=precio, importe=importe, costo_unitario=pres.producto.costo)
        if not es_cot:
            mover(pres.producto, -(cant * pres.factor), 'venta', venta.folio, usuario=usuario)

    if not es_cot:
        if metodo == 'credito':
            cliente.saldo += total
            cliente.save(update_fields=['saldo'])
        origen_id = datos.get('origen_id')
        if origen_id:
            Venta.objects.filter(pk=origen_id, tipo=Venta.TIPO_COTIZACION, estado='abierta').update(estado='convertida')
            venta.origen_id = origen_id
            venta.save(update_fields=['origen'])
    return venta


@transaction.atomic
def cancelar_venta(venta, motivo='', usuario=None):
    venta = Venta.objects.select_for_update().get(pk=venta.pk)
    if venta.estado in ('cancelada', 'convertida'):
        raise ErrorVenta('Esta nota ya no se puede cancelar.')
    if venta.tipo == Venta.TIPO_VENTA:
        for it in venta.items.select_related('producto'):
            mover(it.producto, it.cantidad * it.factor, 'cancelacion', venta.folio, motivo, usuario)
        if venta.metodo == 'credito' and venta.cliente_id:
            cli = Cliente.objects.select_for_update().get(pk=venta.cliente_id)
            cli.saldo -= venta.total
            cli.save(update_fields=['saldo'])
    venta.estado = 'cancelada'
    venta.motivo_cancelacion = motivo[:200]
    venta.fecha_cancelacion = timezone.now()
    venta.save()
    return venta


@transaction.atomic
def registrar_abono(cliente, monto, metodo, nota='', usuario=None):
    cliente = Cliente.objects.select_for_update().get(pk=cliente.pk)
    monto = dinero(monto)
    if monto <= 0:
        raise ErrorVenta('Monto no válido.')
    if monto > cliente.saldo:
        raise ErrorVenta('El abono es mayor al saldo pendiente.')
    abono = Abono.objects.create(cliente=cliente, monto=monto, metodo=metodo, nota=nota[:200], usuario=usuario)
    cliente.saldo -= monto
    cliente.save(update_fields=['saldo'])
    if cliente.saldo <= 0:
        cliente.ventas.filter(estado='credito').update(estado='pagada')
    return abono


@transaction.atomic
def entrada_mercancia(presentacion, cantidad, costo_total=None, nota='', usuario=None):
    cant_base = cantidad * presentacion.factor
    if cant_base <= 0:
        raise ErrorVenta('Indica la cantidad.')
    producto = presentacion.producto
    costo_u = None
    if costo_total and costo_total > 0:
        costo_u = (costo_total / cant_base).quantize(Decimal('0.0001'))
        Producto.objects.filter(pk=producto.pk).update(costo=costo_u)
    return mover(producto, cant_base, 'entrada', 'Compra', nota, usuario, costo_u)


@transaction.atomic
def ajustar_existencia(producto, nueva, tipo='ajuste', referencia='Manual', nota='', usuario=None):
    producto.refresh_from_db()
    return mover(producto, nueva - producto.stock, tipo, referencia, nota, usuario)


# ---------------------------------------------------------------- precios
def cambiar_precio(presentacion, nuevo, origen='manual', usuario=None, guardar=True):
    """Cambia el precio de una presentación y deja registro en el historial. Devuelve True si cambió."""
    from .models import CambioPrecio
    nuevo = dinero(nuevo)
    anterior = presentacion.precio
    if nuevo < 0:
        raise ErrorVenta('El precio no puede ser negativo.')
    if nuevo == anterior:
        return False
    presentacion.precio = nuevo
    if guardar:
        presentacion.save(update_fields=['precio'])
    CambioPrecio.objects.create(
        producto_id=presentacion.producto_id, presentacion=presentacion, presentacion_nombre=presentacion.nombre,
        anterior=anterior, nuevo=nuevo, origen=origen, usuario=usuario)
    return True


def registrar_cambio(presentacion, anterior, origen='manual', usuario=None):
    """Para cuando el precio ya se guardó por otro medio (formularios): solo deja el registro."""
    from .models import CambioPrecio
    if anterior is None or dinero(anterior) == presentacion.precio:
        return False
    CambioPrecio.objects.create(
        producto_id=presentacion.producto_id, presentacion=presentacion, presentacion_nombre=presentacion.nombre,
        anterior=anterior, nuevo=presentacion.precio, origen=origen, usuario=usuario)
    return True


def redondear(valor, a):
    """Redondea hacia arriba al múltiplo indicado (0.5, 1, 5, 10). a=0 → centavos."""
    import math
    valor = Decimal(valor)
    if not a:
        return dinero(valor)
    a = Decimal(str(a))
    return dinero(Decimal(math.ceil(valor / a)) * a)


@transaction.atomic
def aplicar_precios(cambios, origen='masivo', usuario=None):
    """cambios = {presentacion_id: nuevo_precio}. Devuelve cuántos cambiaron."""
    n = 0
    for pres in Presentacion.objects.select_for_update().filter(pk__in=cambios.keys()):
        if cambiar_precio(pres, cambios[pres.pk], origen, usuario):
            n += 1
    return n
