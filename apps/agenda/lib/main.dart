import 'package:datos/datos.dart';
import 'package:diseno/diseno.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import 'src/armazon.dart';
import 'src/widget_ios.dart';

export 'src/armazon.dart' show Seccion;

Future<void> main() => lanzarApp(nombre: 'agenda', tablas: tablasAgenda, app: const AppAgenda());

/// Agenda: notas, recordatorios y calendario en una sola app.
class AppAgenda extends StatefulWidget {
  const AppAgenda({super.key, this.inicial = Seccion.hoy});

  /// Sección con la que se abre (los tests la usan para ir directos a una).
  final Seccion inicial;

  @override
  State<AppAgenda> createState() => _AppAgendaState();
}

class _AppAgendaState extends State<AppAgenda> {
  late final _router = GoRouter(routes: [
    GoRoute(path: '/', builder: (context, state) => PublicadorWidget(child: Armazon(inicial: widget.inicial))),
  ]);

  @override
  Widget build(BuildContext context) =>
      AppBase(titulo: 'Agenda', icono: LucideIcons.calendarCheck, router: _router);
}
