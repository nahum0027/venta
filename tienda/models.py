"""
Modelo de datos.

Inventario: cada producto lleva su existencia en su "unidad base" (pieza, m³, bulto, kg…).
Cada presentación de venta tiene un "factor" = cuántas unidades base contiene
(millar = 1000 piezas, ½ m³ = 0.5 m³, tonelada de cemento de 25 kg = 40 bultos…).
"""
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import Sum

D0 = Decimal('0')


class Configuracion(models.Model):
    negocio = models.CharField(max_length=120, default='Materiales para Construcción')
    direccion = models.CharField(max_length=200, blank=True)
    telefono = models.CharField(max_length=40, blank=True)
    rfc = models.CharField(max_length=20, blank=True)
    pie_ticket = models.CharField('Mensaje al pie del ticket', max_length=200, default='¡Gracias por su compra!')
    permitir_sin_existencia = models.BooleanField(
        'Permitir vender sin existencia suficiente', default=True,
        help_text='Recomendado para arena y grava, donde la existencia es aproximada.')

    class Meta:
        verbose_name = 'configuración'
        verbose_name_plural = 'configuración'

    def __str__(self):
        return self.negocio

    @classmethod
    def get(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class Categoria(models.Model):
    nombre = models.CharField(max_length=80, unique=True)
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['orden', 'nombre']

    def __str__(self):
        return self.nombre


class Producto(models.Model):
    codigo = models.CharField(max_length=20, unique=True)
    nombre = models.CharField(max_length=120)
    categoria = models.ForeignKey(Categoria, on_delete=models.PROTECT, related_name='productos')
    medida = models.CharField('Medida / descripción', max_length=80, blank=True)
    unidad = models.CharField('Unidad base de inventario', max_length=20, default='pieza',
                              help_text='El inventario se cuenta en esta unidad (pieza, m³, bulto, kg…).')
    es_servicio = models.BooleanField('Es servicio (sin inventario)', default=False)
    stock = models.DecimalField('Existencia', max_digits=14, decimal_places=4, default=0)
    stock_minimo = models.DecimalField('Existencia mínima', max_digits=14, decimal_places=4, default=0)
    costo = models.DecimalField('Costo de compra por unidad base', max_digits=12, decimal_places=4, default=0)
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ['categoria__orden', 'categoria__nombre', 'codigo']

    def __str__(self):
        return f'{self.nombre} · {self.medida}' if self.medida else self.nombre

    @property
    def etiqueta(self):
        return str(self)

    @property
    def estado_stock(self):
        """ok | bajo | agotado | servicio"""
        if self.es_servicio:
            return 'servicio'
        if self.stock <= 0:
            return 'agotado'
        if self.stock_minimo > 0 and self.stock <= self.stock_minimo:
            return 'bajo'
        return 'ok'

    @property
    def sin_precio(self):
        return not any(p.precio > 0 for p in self.presentaciones.all())

    def precio_principal(self):
        for p in self.presentaciones.all():
            if p.precio > 0:
                return p
        return None


class Presentacion(models.Model):
    producto = models.ForeignKey(Producto, on_delete=models.CASCADE, related_name='presentaciones')
    nombre = models.CharField(max_length=40)
    factor = models.DecimalField('Equivale a (unidad base)', max_digits=12, decimal_places=4, default=1)
    precio = models.DecimalField('Precio de venta', max_digits=12, decimal_places=2, default=0)
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['orden', 'id']
        verbose_name_plural = 'presentaciones'

    def __str__(self):
        return f'{self.producto.nombre} – {self.nombre}'


class Cliente(models.Model):
    nombre = models.CharField(max_length=120)
    telefono = models.CharField(max_length=40, blank=True)
    direccion = models.CharField('Dirección / obra', max_length=200, blank=True)
    notas = models.CharField(max_length=200, blank=True)
    saldo = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['nombre']

    def __str__(self):
        return self.nombre


class Venta(models.Model):
    TIPO_VENTA, TIPO_COTIZACION = 'venta', 'cotizacion'
    TIPOS = [(TIPO_VENTA, 'Venta'), (TIPO_COTIZACION, 'Cotización')]
    ESTADOS = [
        ('pagada', 'Pagada'), ('credito', 'A crédito'), ('cancelada', 'Cancelada'),
        ('abierta', 'Cotización'), ('convertida', 'Convertida en venta'),
    ]
    METODOS = [('efectivo', 'Efectivo'), ('transferencia', 'Transferencia'), ('tarjeta', 'Tarjeta'), ('credito', 'Crédito')]

    folio = models.CharField(max_length=20, unique=True)
    tipo = models.CharField(max_length=12, choices=TIPOS, default=TIPO_VENTA)
    estado = models.CharField(max_length=12, choices=ESTADOS, default='pagada')
    fecha = models.DateTimeField(auto_now_add=True)
    cliente = models.ForeignKey(Cliente, null=True, blank=True, on_delete=models.PROTECT, related_name='ventas')
    vendedor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    metodo = models.CharField(max_length=15, choices=METODOS, blank=True)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    descuento = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    flete = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    paga_con = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    nota = models.CharField('Dirección de entrega / notas', max_length=250, blank=True)
    motivo_cancelacion = models.CharField(max_length=200, blank=True)
    fecha_cancelacion = models.DateTimeField(null=True, blank=True)
    origen = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='convertida_en',
                               help_text='Cotización de la que salió esta venta.')

    class Meta:
        ordering = ['-fecha']

    def __str__(self):
        return self.folio

    @property
    def cliente_nombre(self):
        return self.cliente.nombre if self.cliente else 'Público general'

    @property
    def cambio(self):
        if self.metodo == 'efectivo' and self.paga_con:
            return self.paga_con - self.total
        return None

    @property
    def es_cotizacion(self):
        return self.tipo == self.TIPO_COTIZACION


class VentaItem(models.Model):
    venta = models.ForeignKey(Venta, on_delete=models.CASCADE, related_name='items')
    producto = models.ForeignKey(Producto, on_delete=models.PROTECT)
    presentacion_ref = models.ForeignKey(Presentacion, null=True, blank=True, on_delete=models.SET_NULL)
    descripcion = models.CharField(max_length=160)
    presentacion = models.CharField(max_length=40)
    factor = models.DecimalField(max_digits=12, decimal_places=4)
    cantidad = models.DecimalField(max_digits=12, decimal_places=3)
    precio = models.DecimalField(max_digits=12, decimal_places=2)
    importe = models.DecimalField(max_digits=12, decimal_places=2)
    costo_unitario = models.DecimalField(max_digits=12, decimal_places=4, default=0,
                                         help_text='Costo por unidad base al momento de la venta.')

    @property
    def cantidad_base(self):
        return self.cantidad * self.factor


class Movimiento(models.Model):
    TIPOS = [('venta', 'Venta'), ('entrada', 'Entrada'), ('ajuste', 'Ajuste'),
             ('merma', 'Merma'), ('cancelacion', 'Cancelación')]
    fecha = models.DateTimeField(auto_now_add=True)
    producto = models.ForeignKey(Producto, on_delete=models.CASCADE, related_name='movimientos')
    tipo = models.CharField(max_length=12, choices=TIPOS)
    cantidad = models.DecimalField(max_digits=14, decimal_places=4)
    antes = models.DecimalField(max_digits=14, decimal_places=4)
    despues = models.DecimalField(max_digits=14, decimal_places=4)
    referencia = models.CharField(max_length=60, blank=True)
    nota = models.CharField(max_length=200, blank=True)
    costo_unitario = models.DecimalField(max_digits=12, decimal_places=4, null=True, blank=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ['-fecha', '-id']


class Abono(models.Model):
    METODOS = [m for m in Venta.METODOS if m[0] != 'credito']
    fecha = models.DateTimeField(auto_now_add=True)
    cliente = models.ForeignKey(Cliente, on_delete=models.PROTECT, related_name='abonos')
    monto = models.DecimalField(max_digits=12, decimal_places=2)
    metodo = models.CharField(max_length=15, choices=METODOS, default='efectivo')
    nota = models.CharField(max_length=200, blank=True)
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ['-fecha']


class CambioPrecio(models.Model):
    ORIGENES = [('manual', 'Edición de producto'), ('masivo', 'Actualización en bloque'),
                ('porcentaje', 'Aumento por porcentaje'), ('excel', 'Importación de Excel')]
    fecha = models.DateTimeField(auto_now_add=True)
    producto = models.ForeignKey(Producto, on_delete=models.CASCADE, related_name='cambios_precio')
    presentacion = models.ForeignKey(Presentacion, null=True, on_delete=models.SET_NULL, related_name='cambios_precio')
    presentacion_nombre = models.CharField(max_length=40)
    anterior = models.DecimalField(max_digits=12, decimal_places=2)
    nuevo = models.DecimalField(max_digits=12, decimal_places=2)
    origen = models.CharField(max_length=12, choices=ORIGENES, default='manual')
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ['-fecha', '-id']
        verbose_name = 'cambio de precio'
        verbose_name_plural = 'cambios de precio'

    @property
    def variacion(self):
        """Porcentaje de cambio, o None si el precio anterior era 0."""
        if not self.anterior:
            return None
        return (self.nuevo - self.anterior) / self.anterior * 100
