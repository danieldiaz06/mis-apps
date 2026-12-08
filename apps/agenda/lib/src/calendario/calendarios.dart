import 'package:datos/datos.dart';
import 'package:diseno/diseno.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../papelera.dart';
import '../recordatorios/comun.dart' show pedirLista;

/// Crea un calendario y devuelve su id (o null si se cancela).
Future<String?> crearCalendario(BuildContext context, WidgetRef ref) async {
  final r = await pedirLista(context, calendario: true, color: 0);
  if (r == null) return null;
  return ref.read(eventosRepoProvider).crearCalendario(r.$1, r.$2);
}

Future<void> abrirCalendarios(BuildContext context) =>
    mostrarPanel<void>(context, ancho: 440, builder: (_) => const PanelCalendarios());

/// Lista de calendarios: mostrar u ocultar, crear, editar y eliminar (como en Apple).
class PanelCalendarios extends ConsumerWidget {
  const PanelCalendarios({super.key});

  Future<void> _editar(BuildContext context, WidgetRef ref, Calendar c) async {
    final r = await pedirLista(context, nombre: c.name, color: c.color, nueva: false, calendario: true);
    if (r != null) await ref.read(eventosRepoProvider).editarCalendario(c.id, r.$1, r.$2);
  }

  Future<void> _borrar(BuildContext context, WidgetRef ref, Calendar c) async {
    final repo = ref.read(eventosRepoProvider);
    final n = await repo.eventosDeCalendario(c.id);
    if (!context.mounted) return;
    final ok = await confirmar(context,
        titulo: 'Eliminar «${c.name}»',
        mensaje: n == 0
            ? 'El calendario no tiene eventos.'
            : 'Sus $n ${n == 1 ? 'evento irá' : 'eventos irán'} a Eliminados recientemente (se pueden recuperar 30 días).',
        aceptar: 'Eliminar');
    if (ok) await repo.borrarCalendario(c.id);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = Paleta.de(context);
    final cals = ref.watch(calendariosProvider).value ?? const <Calendar>[];
    final ocultos = ref.watch(calendariosOcultosProvider);
    final prefs = ref.read(prefsCalendariosProvider.notifier);
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Esp.x5),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          const Expanded(child: Text('Calendarios', style: Tipo.seccion)),
          BotonIcono(icono: LucideIcons.x, ayuda: 'Cerrar', onPressed: () => Navigator.of(context).pop()),
        ]),
        const SizedBox(height: Esp.x2),
        if (cals.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: Esp.x3),
            child: Text(
              'Crea calendarios para separar tus cosas (Universidad, Entrenos, Personal…). '
              'Cada uno tiene su color y puedes ocultarlo cuando no quieras verlo.',
              style: Tipo.texto.copyWith(color: p.secundario),
            ),
          ),
        for (final c in cals)
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: tactil),
            child: Row(children: [
              Checkbox(
                key: ValueKey('ver-${c.id}'),
                value: !ocultos.contains(c.id),
                activeColor: colorElegible(c.color),
                side: BorderSide(color: colorElegible(c.color), width: 2),
                onChanged: (v) => prefs.mostrar(c.id, v ?? true),
              ),
              const SizedBox(width: Esp.x1),
              Expanded(
                child: Text(c.name,
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: Tipo.texto.copyWith(color: p.texto)),
              ),
              BotonIcono(
                  icono: LucideIcons.pencil,
                  ayuda: 'Editar ${c.name}',
                  color: p.secundario,
                  onPressed: () => _editar(context, ref, c)),
              BotonIcono(
                  icono: LucideIcons.trash2,
                  ayuda: 'Eliminar ${c.name}',
                  color: p.secundario,
                  onPressed: () => _borrar(context, ref, c)),
            ]),
          ),
        const SizedBox(height: Esp.x2),
        const TituloSeccion('Incluidos'),
        for (final (id, nombre, color, ayuda) in [
          (idFestivos, 'Festivos', colorFestivos, 'España, Comunidad de Madrid y Madrid capital'),
          (idDiasImportantes, 'Días importantes', colorDiasImportantes, 'Día de la Madre, cambio de hora, Nochebuena…'),
        ])
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: tactil),
            child: Row(children: [
              Checkbox(
                key: ValueKey('ver-$id'),
                value: !ocultos.contains(id),
                activeColor: colorElegible(color),
                side: BorderSide(color: colorElegible(color), width: 2),
                onChanged: (v) => prefs.mostrar(id, v ?? true),
              ),
              const SizedBox(width: Esp.x1),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                  Text(nombre, style: Tipo.texto.copyWith(color: p.texto)),
                  Text(ayuda, style: Tipo.secundario.copyWith(color: p.secundario)),
                ]),
              ),
            ]),
          ),
        const SizedBox(height: Esp.x3),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () => abrirEliminados(context),
            icon: const Icon(LucideIcons.trash2, size: 16),
            label: const Text('Eliminados recientemente'),
          ),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            key: const ValueKey('nuevo-calendario'),
            onPressed: () => crearCalendario(context, ref),
            icon: const Icon(LucideIcons.plus, size: 16),
            label: const Text('Añadir calendario'),
          ),
        ),
        Padding(
            padding: const EdgeInsets.only(top: Esp.x2),
            child: Text('Lo que ocultas aquí solo se oculta en este dispositivo.',
                style: Tipo.secundario.copyWith(color: p.secundario)),
          ),
      ]),
    );
  }
}
