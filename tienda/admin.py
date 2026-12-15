from django.contrib import admin

from .models import Abono, CambioPrecio, Categoria, Cliente, Configuracion, Movimiento, Presentacion, Producto, Venta, VentaItem


class PresentacionInline(admin.TabularInline):
    model = Presentacion
    extra = 0


@admin.register(Producto)
class ProductoAdmin(admin.ModelAdmin):
    list_display = ('codigo', 'nombre', 'medida', 'categoria', 'unidad', 'stock', 'stock_minimo', 'activo')
    list_filter = ('categoria', 'activo', 'es_servicio')
    search_fields = ('codigo', 'nombre', 'medida')
    inlines = [PresentacionInline]


class VentaItemInline(admin.TabularInline):
    model = VentaItem
    extra = 0
    readonly_fields = [f.name for f in VentaItem._meta.fields]
    can_delete = False


@admin.register(Venta)
class VentaAdmin(admin.ModelAdmin):
    list_display = ('folio', 'fecha', 'tipo', 'estado', 'cliente', 'metodo', 'total', 'vendedor')
    list_filter = ('tipo', 'estado', 'metodo')
    search_fields = ('folio', 'cliente__nombre')
    inlines = [VentaItemInline]

    def has_change_permission(self, request, obj=None):
        return False  # las ventas se cancelan desde el sistema para mantener el inventario cuadrado


@admin.register(Movimiento)
class MovimientoAdmin(admin.ModelAdmin):
    list_display = ('fecha', 'producto', 'tipo', 'cantidad', 'antes', 'despues', 'referencia', 'usuario')
    list_filter = ('tipo',)
    search_fields = ('producto__nombre', 'referencia')

    def has_change_permission(self, request, obj=None):
        return False


admin.site.register(Categoria)
admin.site.register(Cliente, search_fields=('nombre', 'telefono'), list_display=('nombre', 'telefono', 'saldo'))
admin.site.register(Abono, list_display=('fecha', 'cliente', 'monto', 'metodo'))
admin.site.register(Configuracion)
admin.site.site_header = 'Administración · Materiales'


@admin.register(CambioPrecio)
class CambioPrecioAdmin(admin.ModelAdmin):
    list_display = ('fecha', 'producto', 'presentacion_nombre', 'anterior', 'nuevo', 'origen', 'usuario')
    list_filter = ('origen',)
    search_fields = ('producto__nombre',)

    def has_change_permission(self, request, obj=None):
        return False
