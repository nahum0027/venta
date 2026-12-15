"""
Importa el catálogo desde la lista de precios en Excel.

    python manage.py importar_excel data/lista_precios.xlsx [--actualizar-precios]

El archivo tiene secciones (TABIQUE, PANEL Y SONOTUBO, BULTOS, ACERO, ARENAS, OTROS),
cada una con su propio renglón de encabezados. Las equivalencias de carretilla, bote,
costal y rollo de malla son aproximadas y se pueden corregir después en el sistema.
"""
import re
from decimal import Decimal

import openpyxl
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from tienda.models import Categoria, Presentacion, Producto
from tienda.services import cambiar_precio

SECCIONES = {
    'TABIQUE': 'Tabique y block', 'PANEL Y SONOTUBO': 'Panel y sonotubo', 'BULTOS': 'Cementos y bultos',
    'ACERO': 'Acero', 'ARENAS': 'Arenas y agregados', 'OTROS': 'Otros',
}
FRACCIONES = {0.375: '3/8"', 0.5: '1/2"', 0.625: '5/8"', 0.75: '3/4"'}
ARENAS = [('m³', 1), ('½ m³', 0.5), ('carretilla', 0.06), ('bote', 0.019), ('costal', 0.04), ('viaje 6 m³', 6)]
CORRECCIONES = {'PAGAPISO': 'PEGAPISO', 'ARAMADURA': 'ARMADURA'}


def limpio(v):
    return re.sub(r'\s+', ' ', str(v)).strip() if v is not None else ''


def interpretar(fila, seccion):
    nombre = limpio(fila[0])
    for mal, bien in CORRECCIONES.items():
        nombre = nombre.replace(mal, bien)
    p = {'nombre': nombre, 'medida': '', 'unidad': 'pieza', 'servicio': False, 'pres': []}
    c = fila
    if seccion == 'TABIQUE':
        p['medida'] = limpio(c[1]) + ' cm'
        if 'ADOCRETO' in nombre:
            p.update(nombre='ADOCRETO', unidad='m²', pres=[('m²', 1, c[2])])
        elif 'SEMIVIGUETA' in nombre:
            p.update(unidad='metro', medida=limpio(c[1]).lower(), pres=[('metro', 1, c[2])])
        else:
            p['pres'] = [('pieza', 1, c[2])] + ([('millar', 1000, c[3])] if c[3] else [])
    elif seccion == 'PANEL Y SONOTUBO':
        p.update(medida=limpio(c[1]) + ' m', pres=[('pieza', 1, c[2])])
    elif seccion == 'BULTOS':
        kg = c[1]
        p.update(unidad='bulto', medida=f'{kg} kg', pres=[('bulto', 1, c[2])])
        if c[3]:
            p['pres'].append(('tonelada', round(1000 / kg, 2), c[3]))
    elif seccion == 'ACERO':
        m = c[1]
        if isinstance(m, float):
            p.update(medida=FRACCIONES.get(m, str(m)), pres=[('pieza', 1, c[2])])
        elif limpio(m) == 'KG':
            p.update(unidad='kg', pres=[('kg', 1, c[2])])
        elif 'MALLA PISO' in nombre:
            p.update(unidad='metro', medida='6x6 10/10', pres=[('metro', 1, c[2]), ('rollo (40 m)', 40, c[3])])
        elif 'MALLA PLAFON' in nombre:
            p.update(unidad='rollo', pres=[('rollo', 1, c[3])])
        else:
            p.update(medida=limpio(m).lower() + ' cm', pres=[('pieza', 1, c[2])])
    elif seccion == 'ARENAS':
        p['unidad'] = 'm³'
        if 'ESCOMBRO' in nombre:
            p.update(servicio=True, pres=[('m³', 1, c[1])])
        elif 'COSTAL DE PIEDRA' in nombre:
            p.update(unidad='costal', pres=[('costal', 1, c[5])])
        else:
            p['pres'] = [(n, f, v) for (n, f), v in zip(ARENAS, c[1:7]) if v]
            if not p['pres']:
                p['pres'] = [('m³', 1, None)]
    else:
        if 'RESINA LITRO' in nombre:
            p.update(unidad='litro', pres=[('litro', 1, c[1])])
        else:
            p['pres'] = [('pieza', 1, c[1])]
    return p


class Command(BaseCommand):
    help = 'Importa productos y precios desde la lista de precios en Excel.'

    def add_arguments(self, parser):
        parser.add_argument('archivo')
        parser.add_argument('--actualizar-precios', action='store_true',
                            help='Si el producto ya existe, actualiza los precios de sus presentaciones.')

    @transaction.atomic
    def handle(self, archivo, actualizar_precios=False, **kw):
        try:
            ws = openpyxl.load_workbook(archivo, data_only=True).active
        except Exception as e:
            raise CommandError(f'No se pudo abrir {archivo}: {e}')

        seccion, creados, actualizados, n = None, 0, 0, Producto.objects.count()
        for fila in ws.iter_rows(values_only=True):
            fila = list(fila) + [None] * 8
            if fila[0] is None and limpio(fila[1]) in SECCIONES:
                seccion = limpio(fila[1]); continue
            if fila[0] == 'OTROS':
                seccion = 'OTROS'; continue
            if fila[0] == 'PRODUCTO' or not fila[0] or not seccion:
                continue
            d = interpretar(fila, seccion)
            cat, _ = Categoria.objects.get_or_create(
                nombre=SECCIONES[seccion], defaults={'orden': list(SECCIONES).index(seccion)})
            prod = Producto.objects.filter(nombre=d['nombre'], medida=d['medida']).first()
            if prod:
                if actualizar_precios:
                    for i, (nom, fac, precio) in enumerate(d['pres']):
                        pres = Presentacion.objects.filter(producto=prod, nombre=nom).first()
                        if pres is None:
                            Presentacion.objects.create(producto=prod, nombre=nom, factor=Decimal(str(fac)),
                                                        precio=Decimal(str(precio or 0)), orden=i)
                            actualizados += 1
                        elif precio and cambiar_precio(pres, Decimal(str(precio)), 'excel'):
                            actualizados += 1
                continue
            n += 1
            prod = Producto.objects.create(
                codigo=f'P{n:03d}', nombre=d['nombre'], categoria=cat, medida=d['medida'],
                unidad=d['unidad'], es_servicio=d['servicio'])
            for i, (nom, fac, precio) in enumerate(d['pres']):
                Presentacion.objects.create(producto=prod, nombre=nom, factor=Decimal(str(fac)),
                                            precio=Decimal(str(precio or 0)), orden=i)
            creados += 1

        self.stdout.write(self.style.SUCCESS(f'Productos nuevos: {creados}. Precios actualizados: {actualizados}.'))
        sin = [p.nombre for p in Producto.objects.prefetch_related('presentaciones') if p.sin_precio]
        if sin:
            self.stdout.write(self.style.WARNING('Sin precio: ' + ', '.join(sin)))
