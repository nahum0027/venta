from .models import Configuracion


def negocio(request):
    return {'config': Configuracion.get()} if request.user.is_authenticated else {}
