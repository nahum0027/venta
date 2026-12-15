from django.urls import path

from . import views

urlpatterns = [
    path('', views.inicio, name='inicio'),
    path('venta/', views.punto_venta, name='punto_venta'),
    path('venta/registrar/', views.registrar_venta, name='registrar_venta'),
    path('venta/cliente/', views.cliente_rapido, name='cliente_rapido'),
    path('ventas/', views.ventas, name='ventas'),
    path('ventas/<int:pk>/', views.venta_detalle, name='venta_detalle'),
    path('ventas/<int:pk>/ticket/', views.venta_ticket, name='venta_ticket'),
    path('ventas/<int:pk>/cancelar/', views.venta_cancelar, name='venta_cancelar'),
    path('productos/', views.productos, name='productos'),
    path('productos/nuevo/', views.producto_editar, name='producto_nuevo'),
    path('productos/<int:pk>/', views.producto_editar, name='producto_editar'),
    path('precios/', views.precios, name='precios'),
    path('precios/historial/', views.precios_historial, name='precios_historial'),
    path('inventario/', views.inventario, name='inventario'),
    path('inventario/conteo/', views.inventario_conteo, name='inventario_conteo'),
    path('inventario/movimientos/', views.inventario_movimientos, name='inventario_movimientos'),
    path('inventario/entrada/', views.inventario_entrada, name='inventario_entrada'),
    path('inventario/<int:pk>/ajustar/', views.inventario_ajustar, name='inventario_ajustar'),
    path('clientes/', views.clientes, name='clientes'),
    path('clientes/nuevo/', views.cliente_editar, name='cliente_nuevo'),
    path('clientes/<int:pk>/', views.cliente_detalle, name='cliente_detalle'),
    path('clientes/<int:pk>/editar/', views.cliente_editar, name='cliente_editar'),
    path('clientes/<int:pk>/abonar/', views.cliente_abonar, name='cliente_abonar'),
    path('reportes/', views.reportes, name='reportes'),
    path('configuracion/', views.configuracion, name='configuracion'),
]
