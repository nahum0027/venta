from decimal import Decimal as D

from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import TestCase
from django.urls import reverse

from . import services
from .models import Cliente, Movimiento, Producto, Venta


class FlujoVentasTest(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('importar_excel', 'data/lista_precios.xlsx', stdout=open('/dev/null', 'w'))
        cls.user = User.objects.create_user('vendedor', password='x')

    def setUp(self):
        self.arena = Producto.objects.get(nombre='ARENA DE MINA')
        self.cemento = Producto.objects.get(nombre='CEMENTO CRUZ AZUL')
        services.ajustar_existencia(self.arena, D('10'))
        services.ajustar_existencia(self.cemento, D('100'))

    def pres(self, prod, nombre):
        return prod.presentaciones.get(nombre=nombre)

    def test_importacion(self):
        self.assertEqual(Producto.objects.count(), 84)
        self.assertEqual(self.pres(self.cemento, 'tonelada').factor, D('40'))

    def test_venta_descuenta_por_presentacion(self):
        v = services.registrar_venta({'tipo': 'venta', 'metodo': 'efectivo', 'paga_con': 1000, 'items': [
            {'presentacion_id': self.pres(self.arena, 'carretilla').id, 'cantidad': 3, 'precio': 85},
            {'presentacion_id': self.pres(self.cemento, 'bulto').id, 'cantidad': 5, 'precio': 140}]}, self.user)
        self.assertEqual(v.total, D('955.00'))
        self.assertEqual(v.cambio, D('45.00'))
        self.assertTrue(v.folio.startswith('V-'))
        self.arena.refresh_from_db(); self.cemento.refresh_from_db()
        self.assertEqual(self.arena.stock, D('9.82'))
        self.assertEqual(self.cemento.stock, D('95'))

    def test_credito_y_cancelacion(self):
        cli = Cliente.objects.create(nombre='Juan')
        v = services.registrar_venta({'tipo': 'venta', 'metodo': 'credito', 'cliente_id': cli.id, 'items': [
            {'presentacion_id': self.pres(self.cemento, 'tonelada').id, 'cantidad': 1, 'precio': 5300}]})
        cli.refresh_from_db(); self.cemento.refresh_from_db()
        self.assertEqual(cli.saldo, D('5300')); self.assertEqual(self.cemento.stock, D('60'))
        services.cancelar_venta(v, 'prueba')
        cli.refresh_from_db(); self.cemento.refresh_from_db()
        self.assertEqual(cli.saldo, D('0')); self.assertEqual(self.cemento.stock, D('100'))

    def test_abono_liquida(self):
        cli = Cliente.objects.create(nombre='Ana')
        services.registrar_venta({'tipo': 'venta', 'metodo': 'credito', 'cliente_id': cli.id, 'items': [
            {'presentacion_id': self.pres(self.cemento, 'bulto').id, 'cantidad': 2, 'precio': 140}]})
        services.registrar_abono(cli, D('100'), 'efectivo')
        cli.refresh_from_db(); self.assertEqual(cli.saldo, D('180'))
        with self.assertRaises(services.ErrorVenta):
            services.registrar_abono(cli, D('500'), 'efectivo')
        services.registrar_abono(cli, D('180'), 'efectivo')
        self.assertEqual(cli.ventas.get().estado, 'pagada')

    def test_cotizacion_no_mueve_inventario_y_se_convierte(self):
        n = Movimiento.objects.count()
        cot = services.registrar_venta({'tipo': 'cotizacion', 'items': [
            {'presentacion_id': self.pres(self.cemento, 'bulto').id, 'cantidad': 10, 'precio': 140}]})
        self.assertEqual(Movimiento.objects.count(), n)
        self.assertTrue(cot.folio.startswith('C-'))
        services.registrar_venta({'tipo': 'venta', 'metodo': 'tarjeta', 'origen_id': cot.id, 'items': [
            {'presentacion_id': self.pres(self.cemento, 'bulto').id, 'cantidad': 10, 'precio': 140}]})
        cot.refresh_from_db(); self.assertEqual(cot.estado, 'convertida')

    def test_validaciones(self):
        with self.assertRaises(services.ErrorVenta):
            services.registrar_venta({'tipo': 'venta', 'metodo': 'credito', 'items': [
                {'presentacion_id': self.pres(self.cemento, 'bulto').id, 'cantidad': 1}]})
        with self.assertRaises(services.ErrorVenta):
            services.registrar_venta({'tipo': 'venta', 'metodo': 'efectivo', 'paga_con': 10, 'items': [
                {'presentacion_id': self.pres(self.cemento, 'bulto').id, 'cantidad': 1}]})

    def test_paginas_cargan(self):
        self.client.force_login(self.user)
        services.registrar_venta({'tipo': 'venta', 'metodo': 'efectivo', 'items': [
            {'presentacion_id': self.pres(self.cemento, 'bulto').id, 'cantidad': 1}]})
        v = Venta.objects.first()
        for name, args in [('inicio', []), ('punto_venta', []), ('ventas', []), ('productos', []), ('inventario', []),
                           ('inventario_conteo', []), ('inventario_movimientos', []), ('inventario_entrada', []),
                           ('clientes', []), ('reportes', []), ('configuracion', []), ('venta_detalle', [v.id]),
                           ('venta_ticket', [v.id]), ('producto_editar', [self.cemento.id]), ('producto_nuevo', [])]:
            r = self.client.get(reverse(name, args=args))
            self.assertEqual(r.status_code, 200, name)
        self.assertEqual(self.client.get(reverse('ventas') + '?exportar=1').status_code, 200)

    def test_requiere_login(self):
        r = self.client.get(reverse('inicio'))
        self.assertEqual(r.status_code, 302)


class PreciosTest(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('importar_excel', 'data/lista_precios.xlsx', stdout=open('/dev/null', 'w'))
        cls.user = User.objects.create_user('dueno', password='x')

    def setUp(self):
        self.client.force_login(self.user)
        self.bulto = Producto.objects.get(nombre='CEMENTO CRUZ AZUL').presentaciones.get(nombre='bulto')

    def test_redondeo(self):
        self.assertEqual(services.redondear(D('147.02'), D('1')), D('147.00') + 1)
        self.assertEqual(services.redondear(D('147.02'), D('5')), D('150'))
        self.assertEqual(services.redondear(D('147.02'), D('0.5')), D('147.5'))
        self.assertEqual(services.redondear(D('147.023'), 0), D('147.02'))

    def test_vista_previa_porcentaje_no_guarda(self):
        from .models import CambioPrecio
        cat = self.bulto.producto.categoria_id
        r = self.client.get(reverse('precios') + f'?cat={cat}&pct=5&redondeo=1')
        self.assertEqual(r.status_code, 200)
        self.assertContains(r, 'value="147.00"')  # 140 * 1.05
        self.bulto.refresh_from_db()
        self.assertEqual(self.bulto.precio, D('140'))
        self.assertFalse(CambioPrecio.objects.exists())

    def test_guardar_en_bloque_registra_historial(self):
        from .models import CambioPrecio
        otra = Producto.objects.get(nombre='GRAVA 3/4').presentaciones.get(nombre='m³')
        r = self.client.post(reverse('precios'), {'pct': '5', f'precio_{self.bulto.pk}': '147',
                                                  f'precio_{otra.pk}': str(otra.precio)})
        self.assertEqual(r.status_code, 302)
        self.bulto.refresh_from_db()
        self.assertEqual(self.bulto.precio, D('147'))
        c = CambioPrecio.objects.get()
        self.assertEqual((c.anterior, c.nuevo, c.origen, c.usuario), (D('140'), D('147'), 'porcentaje', self.user))
        self.assertEqual(round(c.variacion, 1), D('5.0'))
        self.assertEqual(self.client.get(reverse('precios_historial')).status_code, 200)

    def test_precio_invalido_no_guarda_nada(self):
        self.client.post(reverse('precios'), {f'precio_{self.bulto.pk}': '-3'})
        self.bulto.refresh_from_db()
        self.assertEqual(self.bulto.precio, D('140'))

    def test_venta_conserva_precio_anterior(self):
        v = services.registrar_venta({'tipo': 'venta', 'metodo': 'tarjeta', 'items': [
            {'presentacion_id': self.bulto.pk, 'cantidad': 2}]})
        services.aplicar_precios({self.bulto.pk: D('160')})
        it = v.items.get()
        self.assertEqual((it.precio, it.importe), (D('140'), D('280')))

    def test_editar_producto_registra_historial(self):
        from .models import CambioPrecio
        p = self.bulto.producto
        data = {'nombre': p.nombre, 'codigo': p.codigo, 'medida': p.medida, 'unidad': p.unidad, 'stock_minimo': '0',
                'costo': '0', 'activo': 'on', 'categoria_nombre': p.categoria.nombre,
                'presentaciones-TOTAL_FORMS': '2', 'presentaciones-INITIAL_FORMS': '2',
                'presentaciones-MIN_NUM_FORMS': '1', 'presentaciones-MAX_NUM_FORMS': '1000'}
        for i, x in enumerate(p.presentaciones.all()):
            data.update({f'presentaciones-{i}-id': x.pk, f'presentaciones-{i}-producto': p.pk,
                         f'presentaciones-{i}-nombre': x.nombre, f'presentaciones-{i}-factor': x.factor,
                         f'presentaciones-{i}-precio': '150' if x.pk == self.bulto.pk else x.precio,
                         f'presentaciones-{i}-orden': x.orden})
        r = self.client.post(reverse('producto_editar', args=[p.pk]), data)
        self.assertEqual(r.status_code, 302)
        c = CambioPrecio.objects.get()
        self.assertEqual((c.anterior, c.nuevo, c.origen), (D('140'), D('150'), 'manual'))

    def test_importar_actualiza_y_registra(self):
        from .models import CambioPrecio
        services.aplicar_precios({self.bulto.pk: D('99')})
        call_command('importar_excel', 'data/lista_precios.xlsx', '--actualizar-precios', stdout=open('/dev/null', 'w'))
        self.bulto.refresh_from_db()
        self.assertEqual(self.bulto.precio, D('140'))
        self.assertEqual(CambioPrecio.objects.filter(origen='excel').count(), 1)
