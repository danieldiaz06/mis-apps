import 'package:datos/datos.dart';
import 'package:diseno/diseno.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'src/inicio.dart';

Future<void> main() => lanzarApp(nombre: 'recordatorios', tablas: tablasRecordatorios, app: const AppRecordatorios());

final _router = GoRouter(routes: [
  GoRoute(path: '/', builder: (context, state) => const InicioRecordatorios()),
]);

class AppRecordatorios extends StatelessWidget {
  const AppRecordatorios({super.key});

  @override
  Widget build(BuildContext context) =>
      AppBase(titulo: 'Recordatorios', acento: Acentos.recordatorios, icono: LucideIcons.listChecks, router: _router);
}
