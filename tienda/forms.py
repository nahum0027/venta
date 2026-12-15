from django import forms
from django.forms import inlineformset_factory

from .models import Abono, Categoria, Cliente, Configuracion, Presentacion, Producto


class EstiloMixin:
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        for name, f in self.fields.items():
            if not isinstance(f.widget, forms.CheckboxInput):
                f.widget.attrs.setdefault('class', 'input')
            # Mostrar 1 en lugar de 1.0000
            inst = getattr(self, 'instance', None)
            if isinstance(f, forms.DecimalField) and inst is not None and getattr(inst, 'pk', None):
                v = getattr(inst, name, None)
                if v is not None:
                    self.initial[name] = format(v.normalize(), 'f')


class ProductoForm(EstiloMixin, forms.ModelForm):
    categoria_nombre = forms.CharField(label='Categoría', max_length=80)

    class Meta:
        model = Producto
        fields = ['nombre', 'codigo', 'medida', 'unidad', 'stock_minimo', 'costo', 'es_servicio', 'activo']

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        if self.instance.pk:
            self.fields['categoria_nombre'].initial = self.instance.categoria.nombre
        self.fields['categoria_nombre'].widget.attrs['list'] = 'catList'
        self.fields['unidad'].widget.attrs['list'] = 'uniList'

    def save(self, commit=True):
        cat, _ = Categoria.objects.get_or_create(
            nombre=self.cleaned_data['categoria_nombre'].strip(),
            defaults={'orden': Categoria.objects.count()})
        self.instance.categoria = cat
        return super().save(commit)


class PresentacionForm(EstiloMixin, forms.ModelForm):
    class Meta:
        model = Presentacion
        fields = ['nombre', 'factor', 'precio', 'orden']
        widgets = {'orden': forms.HiddenInput()}

    def clean_factor(self):
        f = self.cleaned_data['factor']
        if f is not None and f <= 0:
            raise forms.ValidationError('Debe ser mayor a 0.')
        return f


PresentacionFormSet = inlineformset_factory(
    Producto, Presentacion, form=PresentacionForm, extra=1, can_delete=True, min_num=1, validate_min=True)


class ClienteForm(EstiloMixin, forms.ModelForm):
    class Meta:
        model = Cliente
        fields = ['nombre', 'telefono', 'direccion', 'notas']


class ConfiguracionForm(EstiloMixin, forms.ModelForm):
    class Meta:
        model = Configuracion
        fields = '__all__'


class AbonoForm(EstiloMixin, forms.ModelForm):
    class Meta:
        model = Abono
        fields = ['monto', 'metodo', 'nota']


class EntradaForm(EstiloMixin, forms.Form):
    presentacion = forms.ModelChoiceField(Presentacion.objects.select_related('producto').filter(producto__es_servicio=False),
                                          label='Producto y presentación recibida')
    cantidad = forms.DecimalField(min_value=0.001, max_digits=12, decimal_places=3)
    costo_total = forms.DecimalField(label='Costo total de la compra $', required=False, min_value=0, max_digits=12, decimal_places=2)
    nota = forms.CharField(label='Proveedor / nota', required=False, max_length=200)

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.fields['presentacion'].label_from_instance = lambda p: (
            f'{p.producto} — {p.nombre}' + (f' ({p.factor.normalize()} {p.producto.unidad})' if p.factor != 1 else ''))
        self.fields['presentacion'].queryset = self.fields['presentacion'].queryset.order_by(
            'producto__categoria__orden', 'producto__codigo', 'orden')


class AjusteForm(EstiloMixin, forms.Form):
    tipo = forms.ChoiceField(choices=[('ajuste', 'Ajuste (corrección)'), ('merma', 'Merma / pérdida / daño')])
    nueva = forms.DecimalField(label='Nueva existencia', max_digits=14, decimal_places=4)
    nota = forms.CharField(label='Motivo', required=False, max_length=200)
