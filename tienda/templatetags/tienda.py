from decimal import Decimal

from django import template
from django.utils.html import format_html
from django.utils.safestring import mark_safe

register = template.Library()


@register.filter
def money(v):
    try:
        v = Decimal(v or 0)
    except Exception:
        return v
    signo = '-' if v < 0 else ''
    return f'{signo}${abs(v):,.2f}'


@register.filter
def money0(v):
    """Pesos sin centavos, para gráficas."""
    return money(v).rsplit('.', 1)[0]


@register.filter
def qty(v):
    try:
        v = Decimal(v or 0)
    except Exception:
        return v
    s = f'{v:,.3f}'.rstrip('0').rstrip('.')
    return s if s not in ('-0', '') else '0'


@register.filter
def pct(v, maximo):
    try:
        return min(100, float(v) / float(maximo) * 100) if maximo else 0
    except Exception:
        return 0


@register.simple_tag
def stock_badge(p):
    cls = {'servicio': 'b-info', 'agotado': 'b-bad', 'bajo': 'b-warn', 'ok': 'b-ok'}[p.estado_stock]
    if p.estado_stock == 'servicio':
        return format_html('<span class="badge b-info">Servicio</span>')
    return format_html('<span class="badge {}">{} {}</span>', cls, qty(p.stock), p.unidad)


@register.simple_tag
def estado_badge(v):
    cls = {'pagada': 'b-ok', 'credito': 'b-warn', 'cancelada': 'b-bad', 'abierta': 'b-info', 'convertida': 'b-accent'}
    return format_html('<span class="badge {}">{}</span>', cls.get(v.estado, ''), v.get_estado_display())


# Iconos de línea (24×24, trazo del color del texto). Dibujados a mano para este proyecto.
ICONOS = {
    'inicio': '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
    'caja': '<rect x="3" y="7" width="18" height="13" rx="1.5"/><path d="M7 7V4h10v3"/><path d="M3 12h18"/><path d="M10 15.5h4"/>',
    'notas': '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    'etiqueta': '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>',
    'bodega': '<path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-8h10v8"/><path d="M7 17h10"/>',
    'clientes': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.8.7 3 2.4 3.5 5.2"/>',
    'reportes': '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-5M12 16V8M16 16v-3"/>',
    'ajustes': '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    'buscar': '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/>',
    'mas': '<path d="M12 5v14M5 12h14"/>',
    'descargar': '<path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/>',
    'imprimir': '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/>',
    'editar': '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    'borrar': '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
    'historial': '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3 4v4h4"/><path d="M12 8v4.5l3 2"/>',
    'volver': '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
    'salir': '<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h10"/>',
    'usuario': '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.2 4.1-6.5 8-6.5s7 2.3 8 6.5"/>',
    'ok': '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    'cerrar': '<path d="M6 6l12 12M18 6 6 18"/>',
}


@register.simple_tag
def icon(nombre, clase='ico'):
    return format_html(
        '<svg class="{}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" '
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{}</svg>',
        clase, mark_safe(ICONOS.get(nombre, '')))
