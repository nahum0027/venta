from django.db import migrations, models


def poner_nombre(apps, schema_editor):
    """Cambia el nombre provisional; respeta el que ya se haya escrito en Configuración."""
    apps.get_model('tienda', 'Configuracion').objects.filter(
        negocio='Materiales para Construcción').update(negocio='Materiales Satélite')


class Migration(migrations.Migration):
    dependencies = [('tienda', '0002_historial_precios')]
    operations = [
        migrations.AlterField('configuracion', 'negocio', models.CharField(default='Materiales Satélite', max_length=120)),
        migrations.RunPython(poner_nombre, migrations.RunPython.noop),
    ]
