import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:datos/datos.dart';
import 'package:diseno/diseno.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

/// Días que se dejan preparados para el widget (así sigue al día aunque no abras la app).
const diasWidget = 14;

/// Datos para el widget del iPhone: eventos de los próximos días y recordatorios pendientes
/// con fecha (los vencidos incluidos). Horas en milisegundos UTC; días en formato AAAA-MM-DD (Madrid).
String datosWidget({
  required List<Event> eventos,
  required List<Reminder> recordatorios,
  required List<ReminderList> listas,
  required DateTime ahora,
}) {
  final hoy = Fecha.deInstante(ahora);
  final hasta = hoy.sumarDias(diasWidget - 1);
  final colorLista = {for (final l in listas) l.id: l.color};
  String hex(Color c) => '#${(c.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0').toUpperCase()}';

  final items = <Map<String, Object?>>[
    for (final o in RepoEventos.expandir(eventos, hoy, hasta))
      {
        'k': 'e',
        't': o.evento.title.isEmpty ? 'Sin título' : o.evento.title,
        'dia': o.dia.iso,
        'ult': o.ultimoDia.iso,
        'ini': o.inicio?.millisecondsSinceEpoch,
        'fin': o.fin?.millisecondsSinceEpoch,
        'col': hex(colorElegible(o.evento.color)),
      },
    for (final r in recordatorios)
      if (r.parentId == null && !r.completado && r.fecha != null && r.fecha!.compareTo(hasta) <= 0)
        {
          'k': 'r',
          't': r.title.isEmpty ? 'Sin título' : r.title,
          'dia': r.fecha!.iso,
          'ini': r.dueAt?.millisecondsSinceEpoch,
          'col': hex(colorElegible(colorLista[r.listId] ?? 0)),
        },
  ];
  return jsonEncode({'v': 1, 'items': items});
}

/// Mantiene al día el widget del iPhone mientras la app está abierta. En otras plataformas no hace nada.
class PublicadorWidget extends ConsumerStatefulWidget {
  const PublicadorWidget({super.key, required this.child});

  final Widget child;

  static const canal = MethodChannel('misapps/widget');

  @override
  ConsumerState<PublicadorWidget> createState() => _PublicadorWidgetState();
}

class _PublicadorWidgetState extends ConsumerState<PublicadorWidget> {
  Timer? _espera;
  Timer? _recarga;
  String? _ultimo;
  bool _registrado = false;

  bool get _activo => !kIsWeb && Platform.isIOS;

  @override
  void initState() {
    super.initState();
    if (!_activo) return;
    ref.listenManual(eventosProvider, (_, _) => _programar(), fireImmediately: true);
    ref.listenManual(recordatoriosProvider, (_, _) => _programar(), fireImmediately: true);
    ref.listenManual(listasProvider, (_, _) => _programar(), fireImmediately: true);
  }

  void _programar() {
    _espera?.cancel();
    _espera = Timer(const Duration(seconds: 1), _publicar);
  }

  Future<void> _publicar() async {
    final eventos = ref.read(eventosProvider).value;
    final recordatorios = ref.read(recordatoriosProvider).value;
    if (eventos == null || recordatorios == null) return;
    final json = datosWidget(
      eventos: eventos,
      recordatorios: recordatorios,
      listas: ref.read(listasProvider).value ?? const [],
      ahora: Tiempo.ahoraUtc(),
    );
    if (!_registrado) unawaited(_registrar());
    if (json == _ultimo) return;
    try {
      await PublicadorWidget.canal.invokeMethod<void>('actualizar', json);
    } on PlatformException catch (_) {
      // Sin carpeta compartida (instalación sin App Group): el widget lee por internet.
    } on MissingPluginException catch (_) {
      return;
    }
    _ultimo = json;
    // Si el widget lee por internet, el cambio tarda unos segundos en llegar al servidor:
    // se le pide otra vez que se redibuje cuando ya se ha sincronizado.
    _recarga?.cancel();
    _recarga = Timer(const Duration(seconds: 12), () {
      PublicadorWidget.canal.invokeMethod<void>('recargar').catchError((_) {});
    });
  }

  /// Registra este iPhone en la cuenta para que el widget pueda pedir sus datos al servidor
  /// sin configurar nada (lo necesita si la carpeta compartida no está activa).
  Future<void> _registrar() async {
    final cliente = ref.read(nucleoProvider).cliente;
    if (cliente == null || cliente.auth.currentUser == null) return;
    _registrado = true;
    try {
      final clave = await PublicadorWidget.canal.invokeMethod<String>('claveDispositivo');
      if (clave == null) return;
      await cliente.rpc<void>('widget_registrar', params: {'p_token': clave});
      await PublicadorWidget.canal.invokeMethod<void>('recargar');
    } catch (_) {
      _registrado = false; // se reintenta en el próximo cambio
    }
  }

  @override
  void dispose() {
    _espera?.cancel();
    _recarga?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
