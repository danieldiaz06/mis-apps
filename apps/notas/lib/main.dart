import 'package:datos/datos.dart';
import 'package:diseno/diseno.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

Future<void> main() => lanzarApp(nombre: 'notas', tablas: tablasNotas, app: const AppNotas());

final _router = GoRouter(routes: [
  GoRoute(path: '/', builder: (context, state) => const _Inicio()),
]);

class AppNotas extends StatelessWidget {
  const AppNotas({super.key});

  @override
  Widget build(BuildContext context) =>
      AppBase(titulo: 'Notas', acento: Acentos.notas, icono: LucideIcons.notebookPen, router: _router);
}

class _Inicio extends StatelessWidget {
  const _Inicio();

  @override
  Widget build(BuildContext context) => const MarcoAdaptable(
        lateral: Column(children: [CabeceraLateral(titulo: 'Notas'), Spacer(), PieSesion()]),
        contenido: Vacio(icono: LucideIcons.notebookPen, texto: 'Notas'),
      );
}
