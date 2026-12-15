from decimal import Decimal

from django import template
from django.utils.html import format_html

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
