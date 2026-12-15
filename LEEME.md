# Sistema de ventas e inventario – Materiales para construcción

Aplicación web hecha con **Python 3 + Django 5.2** y base de datos SQLite.
Varios usuarios pueden entrar desde distintas computadoras o celulares de la misma red, cada uno con su propio usuario y contraseña.

## Instalación (primera vez)

```bash
python3 -m venv .venv
source .venv/bin/activate          # En Windows: .venv\Scripts\activate
pip install -r requirements.txt
python manage.py migrate
python manage.py importar_excel data/lista_precios.xlsx
python manage.py createsuperuser   # crea el usuario del dueño
```

## Uso diario

```bash
source .venv/bin/activate
python manage.py runserver 0.0.0.0:8000
```

Después se abre `http://localhost:8000` en el navegador.
Desde otra computadora o celular de la misma red se usa `http://IP-DE-LA-PC:8000`. En modo desarrollo se acepta cualquier dirección; en producción hay que listarlas en `DJANGO_ALLOWED_HOSTS`.

- **Usuarios y vendedores**: se dan de alta en *Administración → Usuarios* (`/admin/`). Cada venta y cada movimiento de inventario guarda quién lo hizo.
- **Respaldo**: toda la información está en el archivo `db.sqlite3`. Hay que copiarlo con frecuencia a una USB o a la nube.
- **Actualizar precios desde un Excel nuevo**: `python manage.py importar_excel archivo.xlsx --actualizar-precios`
- **Pruebas automáticas**: `python manage.py test tienda`

## Módulos
- **Inicio**: ventas del día y del mes, saldo por cobrar, productos por surtir y lo más vendido.
- **Punto de venta**: búsqueda por nombre o categoría y venta por presentación (pieza, millar, m³, ½ m³, carretilla, bote, costal, viaje, bulto, tonelada…). Incluye descuento, flete, cálculo de cambio, efectivo, transferencia, tarjeta o crédito, cotizaciones y ticket imprimible de 80 mm.
- **Ventas y cotizaciones**: historial con filtros, reimpresión y cancelación (la mercancía regresa al inventario). Las cotizaciones se pueden convertir en venta. Se puede exportar a CSV/Excel.
- **Productos y precios**: catálogo con sus presentaciones y equivalencias.
  - **Actualizar precios**: edición de muchos precios a la vez y aumentos o rebajas por porcentaje (por categoría o producto), con redondeo y vista previa antes de guardar.
  - **Historial de precios**: registra cada cambio con precio anterior, precio nuevo, % de variación, quién lo hizo y desde dónde (edición, en bloque, porcentaje o Excel).
  - Las ventas ya hechas conservan el precio con el que se vendieron.
- **Inventario**: existencias, entradas de mercancía (compras), ajustes y mermas, conteo físico y kardex con usuario.
- **Clientes y crédito**: ventas a crédito, abonos y estado de cuenta.
- **Reportes**: corte por forma de pago, ventas por categoría y por producto, y utilidad estimada si se capturan los costos.

## Cómo funciona el inventario
Cada producto se cuenta en su **unidad base**, por ejemplo pieza para el block, m³ para la arena y bulto para el cemento.
Cada presentación tiene una equivalencia. Por ejemplo, millar = 1000 piezas, carretilla ≈ 0.06 m³ y tonelada de cemento de 25 kg = 40 bultos.
Al vender en cualquier presentación se descuenta lo equivalente en la unidad base.

> ⚠️ Las equivalencias de carretilla (0.06 m³), bote (0.019 m³), costal (0.04 m³) y rollo de malla (40 m) son aproximadas. Hay que confirmarlas con el cliente.

## Estructura del código
- `config/`: configuración de Django.
- `tienda/models.py`: productos, presentaciones, ventas, movimientos, clientes y abonos.
- `tienda/services.py`: lógica de ventas, cancelaciones, crédito e inventario (en transacciones).
- `tienda/views.py`, `tienda/templates/tienda/`: pantallas.
- `tienda/static/tienda/pos.js`: interfaz del punto de venta.
- `tienda/management/commands/importar_excel.py`: importador de la lista de precios.
- `prototipo_html/`: primera versión en HTML, solo como referencia. Se puede borrar.

## Para ponerlo en producción
Antes de dejarlo en el negocio o en un servidor:
- Definir las variables `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=0` y `DJANGO_ALLOWED_HOSTS`.
- Ejecutar `python manage.py collectstatic`.
- Servirlo con gunicorn o waitress detrás de nginx. También se puede usar un servicio como PythonAnywhere o Railway.

## Pendientes de datos del cliente
- Precio de: Estuco Intermuro, Estuco Colorex, Sello, Impermeabilizante rojo, Lavabos, Caseto Unisel y Bovedilla Unisel.
- Existencias iniciales: se capturan en Inventario → Conteo físico.
- Costos de compra, que son opcionales y sirven para calcular la utilidad.
