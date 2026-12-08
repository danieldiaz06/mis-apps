import 'package:datos/datos.dart';
import 'package:diseno/diseno.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'calendario/comun.dart' show colorEvento, rangoHoras;
import 'calendario/editor_evento.dart' show abrirEvento, nuevoEvento;
import 'notas/inicio.dart' show notaPedidaProvider;
import 'notas/markdown.dart' show vistaPrevia;
import 'recordatorios/editor.dart' show abrirEditor;
import 'recordatorios/fila.dart' show FilaRecordatorio;

final _fijadasProvider = StreamProvider<List<Note>>(
    (ref) => ref.watch(notasRepoProvider).notas().map((l) => l.where((n) => n.pinned).toList()));

/// Pantalla de inicio: lo de hoy de las tres secciones en un vistazo.
class InicioHoy extends ConsumerStatefulWidget {
  const InicioHoy({super.key, required this.onAbrirNotas});

  /// Cambia a la sección Notas (la nota concreta se pide con [notaPedidaProvider]).
  final VoidCallback onAbrirNotas;

  @override
  ConsumerState<InicioHoy> createState() => _InicioHoyState();
}

class _InicioHoyState extends ConsumerState<InicioHoy> {
  final _alta = TextEditingController();
  final _focoAlta = FocusNode();

  @override
  void dispose() {
    _alta.dispose();
    _focoAlta.dispose();
    super.dispose();
  }

  Future<void> _anadir() async {
    final texto = _alta.text.trim();
    if (texto.isEmpty) return;
    final a = interpretarAltaRapida(texto);
    if (a.titulo.isEmpty) return;
    final listas = ref.read(listasProvider).value ?? const <ReminderList>[];
    await ref.read(recordatoriosRepoProvider).crear(
          titulo: a.titulo,
          lista: listas.isEmpty ? null : listas.first.id,
          // Sin fecha, va a hoy (si no, no se vería aquí).
          fecha: a.fecha ?? Tiempo.hoy(),
          hora: a.hora,
          minuto: a.minuto,
          repeticion: a.repeticion,
          prioridad: a.prioridad,
        );
    _alta.clear();
    _focoAlta.requestFocus();
  }

  void _abrirNota(Note n) {
    ref.read(notaPedidaProvider.notifier).state = n.id;
    widget.onAbrirNotas();
  }

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    final ahora = ref.watch(relojProvider).value ?? Tiempo.ahoraUtc();
    final hoy = Fecha.deInstante(ahora);

    final eventos = ref.watch(eventosProvider).value ?? const <Event>[];
    final ocurrencias = RepoEventos.expandir(eventos, hoy, hoy)
      ..sort((a, b) {
        if ((a.inicio == null) != (b.inicio == null)) return a.inicio == null ? -1 : 1;
        if (a.inicio == null) return a.evento.title.compareTo(b.evento.title);
        return a.inicio!.compareTo(b.inicio!);
      });

    final todos = ref.watch(recordatoriosProvider).value ?? const <Reminder>[];
    final pendientes = RepoRecordatorios.filtrar(todos, VistaRecordatorios.hoy, ahora: ahora);
    final listas = {for (final l in ref.watch(listasProvider).value ?? const <ReminderList>[]) l.id: l};
    final hijosDe = <String, List<Reminder>>{};
    for (final r in todos) {
      if (r.parentId != null) (hijosDe[r.parentId!] ??= []).add(r);
    }
    final fijadas = ref.watch(_fijadasProvider).value ?? const <Note>[];

    final agenda = _Bloque(
      titulo: 'Agenda',
      cuenta: ocurrencias.length,
      accion: BotonIcono(
        icono: LucideIcons.plus,
        ayuda: 'Nuevo evento',
        onPressed: () => nuevoEvento(context, hoy),
      ),
      vacio: const _VacioBloque(icono: LucideIcons.calendarDays, texto: 'Nada en el calendario hoy.'),
      hijos: [
        for (final o in ocurrencias)
          _FilaEvento(o: o, ahora: ahora, onTap: () => abrirEvento(context, ref, o.evento.id)),
      ],
    );

    final recordatorios = _Bloque(
      titulo: 'Recordatorios',
      cuenta: pendientes.length,
      vacio: const _VacioBloque(icono: LucideIcons.circleCheck, texto: 'Nada pendiente para hoy.'),
      hijos: [
        for (final r in pendientes)
          FilaRecordatorio(
            key: ValueKey(r.id),
            r: r,
            hijos: hijosDe[r.id] ?? const [],
            lista: listas[r.listId],
            mostrarLista: true,
            onAbrir: () => abrirEditor(context, ref, r.id),
          ),
      ],
    );

    final notas = _Bloque(
      titulo: 'Notas fijadas',
      cuenta: fijadas.length,
      vacio: const _VacioBloque(
        icono: LucideIcons.pin,
        texto: 'Fija una nota (menú de la nota → Fijar) para tenerla siempre aquí.',
      ),
      hijos: [for (final n in fijadas) _FilaNota(nota: n, onTap: () => _abrirNota(n))],
    );

    return Atajos(
      onCrear: _focoAlta.requestFocus,
      onCerrar: () => FocusScope.of(context).unfocus(),
      child: Scaffold(
        backgroundColor: p.fondo,
        body: SafeArea(
          bottom: false,
          child: LayoutBuilder(builder: (context, c) {
            final dosColumnas = c.maxWidth >= 840;
            // El riel (con su botón de apariencia) solo existe en ventanas anchas.
            final vista = View.of(context);
            final conRiel = disposicionDe(vista.physicalSize.width / vista.devicePixelRatio) != Disposicion.compacta;
            final margen = c.maxWidth >= 600 ? Esp.x10 : Esp.x5;
            return ListView(
              padding: EdgeInsets.fromLTRB(margen, Esp.x8, margen, Esp.x12 + MediaQuery.paddingOf(context).bottom),
              children: [
                Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 1080),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      Row(children: [
                        Expanded(child: Text('Hoy', style: Tipo.titulo.copyWith(color: p.texto, fontSize: 32))),
                        if (!conRiel) _BotonTema(),
                      ]),
                      const SizedBox(height: Esp.x1),
                      Text(fechaLarga(hoy), style: Tipo.texto.copyWith(color: p.secundario)),
                      const SizedBox(height: Esp.x6),
                      _CampoAlta(controller: _alta, foco: _focoAlta, onEnviar: _anadir),
                      const SizedBox(height: Esp.x8),
                      if (dosColumnas)
                        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Expanded(child: agenda),
                          const SizedBox(width: Esp.x10),
                          Expanded(child: recordatorios),
                        ])
                      else ...[
                        agenda,
                        const SizedBox(height: Esp.x8),
                        recordatorios,
                      ],
                      const SizedBox(height: Esp.x8),
                      notas,
                    ]),
                  ),
                ),
              ],
            );
          }),
        ),
      ),
    );
  }
}

/// Campo para añadir un recordatorio con lenguaje natural ("llamar a Ana 18:00").
class _CampoAlta extends StatelessWidget {
  const _CampoAlta({required this.controller, required this.foco, required this.onEnviar});

  final TextEditingController controller;
  final FocusNode foco;
  final VoidCallback onEnviar;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    return ValueListenableBuilder(
      valueListenable: controller,
      builder: (context, v, _) {
        final a = v.text.trim().isEmpty ? null : interpretarAltaRapida(v.text);
        final detalle = a == null
            ? null
            : [
                fechaCorta(a.fecha ?? Tiempo.hoy()) +
                    (a.hora != null ? ', ${dosDigitos(a.hora!)}:${dosDigitos(a.minuto ?? 0)}' : ''),
                if (a.repeticion != Repeticion.ninguna) a.repeticion.texto,
                if (a.prioridad > 0) 'Prioridad ${'!' * a.prioridad}',
              ].join(' · ');
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          TextField(
            key: const ValueKey('alta-hoy'),
            controller: controller,
            focusNode: foco,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => onEnviar(),
            style: Tipo.texto.copyWith(color: p.texto),
            decoration: InputDecoration(
              hintText: 'Añadir recordatorio para hoy…',
              prefixIcon: Icon(LucideIcons.plus, size: 18, color: p.acento),
              prefixIconConstraints: const BoxConstraints(minWidth: 44, minHeight: tactil),
              contentPadding: const EdgeInsets.symmetric(vertical: Esp.x3, horizontal: Esp.x3),
            ),
          ),
          AnimatedSize(
            duration: duracion,
            curve: curva,
            alignment: Alignment.topLeft,
            child: detalle == null
                ? const SizedBox(width: double.infinity)
                : Padding(
                    padding: const EdgeInsets.only(left: 44, top: Esp.x2),
                    child: Text('Se añadirá: $detalle · Intro para guardar',
                        style: Tipo.secundario.copyWith(color: p.secundario)),
                  ),
          ),
        ]);
      },
    );
  }
}

/// Grupo con título, número y filas (sin tarjeta: separación por espacio y una línea).
class _Bloque extends StatelessWidget {
  const _Bloque({required this.titulo, required this.cuenta, required this.hijos, required this.vacio, this.accion});

  final String titulo;
  final int cuenta;
  final List<Widget> hijos;
  final Widget vacio;
  final Widget? accion;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SizedBox(
        height: tactil,
        child: Row(children: [
          Text(titulo, style: Tipo.seccion.copyWith(color: p.texto, fontSize: 17)),
          const SizedBox(width: Esp.x2),
          if (cuenta > 0)
            Text('$cuenta',
                style: Tipo.secundario.copyWith(
                    color: p.secundario, fontFeatures: const [FontFeature.tabularFigures()])),
          const Spacer(),
          ?accion,
        ]),
      ),
      Divider(color: p.linea),
      const SizedBox(height: Esp.x1),
      if (hijos.isEmpty) vacio else ...hijos,
    ]);
  }
}

class _VacioBloque extends StatelessWidget {
  const _VacioBloque({required this.icono, required this.texto});
  final IconData icono;
  final String texto;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Esp.x4, horizontal: Esp.x1),
      child: Row(children: [
        Icon(icono, size: 18, color: p.secundario),
        const SizedBox(width: Esp.x3),
        Expanded(child: Text(texto, style: Tipo.texto.copyWith(color: p.secundario))),
      ]),
    );
  }
}

class _FilaEvento extends StatelessWidget {
  const _FilaEvento({required this.o, required this.ahora, required this.onTap});

  final Ocurrencia o;
  final DateTime ahora;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    final e = o.evento;
    final todoElDia = o.inicio == null;
    final pasado = !todoElDia && !o.fin!.isAfter(ahora);
    final enCurso = !todoElDia && !o.inicio!.isAfter(ahora) && o.fin!.isAfter(ahora);
    final tenue = pasado ? p.secundario : p.texto;
    const cifras = [FontFeature.tabularFigures()];
    final detalle = [
      if (enCurso) 'Ahora',
      if (!todoElDia) rangoHoras(o),
      if (e.location.isNotEmpty) e.location,
    ].join(' · ');
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(radio),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: tactil + Esp.x2),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: Esp.x1, vertical: Esp.x2),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(
              width: 56,
              child: Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text(
                  todoElDia ? 'Todo\nel día' : horaTexto(o.inicio!),
                  style: Tipo.secundario.copyWith(
                    color: enCurso ? p.acento : p.secundario,
                    fontWeight: enCurso ? FontWeight.w600 : FontWeight.w500,
                    fontFeatures: cifras,
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.only(top: 7, right: Esp.x3),
              child: Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  color: colorEvento(e).withValues(alpha: pasado ? 0.4 : 1),
                  shape: BoxShape.circle,
                ),
              ),
            ),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(e.title.isEmpty ? 'Evento sin título' : e.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Tipo.texto.copyWith(color: tenue, fontWeight: FontWeight.w500)),
                if (detalle.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    detalle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Tipo.secundario.copyWith(color: enCurso ? p.acento : p.secundario, fontFeatures: cifras),
                  ),
                ],
              ]),
            ),
            if (e.alarm)
              Padding(
                padding: const EdgeInsets.only(left: Esp.x2, top: 2),
                child: Tooltip(
                  message: 'Suena como alarma',
                  child: Icon(LucideIcons.alarmClock, size: 16, color: p.secundario),
                ),
              ),
          ]),
        ),
      ),
    );
  }
}

class _FilaNota extends StatelessWidget {
  const _FilaNota({required this.nota, required this.onTap});

  final Note nota;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    final previa = vistaPrevia(nota.content, max: 160);
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(radio),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: tactil + Esp.x2),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: Esp.x1, vertical: Esp.x2),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Padding(
              padding: const EdgeInsets.only(top: 2, right: Esp.x3),
              child: Icon(LucideIcons.fileText, size: 18, color: p.secundario),
            ),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(nota.title.isEmpty ? 'Nota sin título' : nota.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Tipo.texto.copyWith(color: p.texto, fontWeight: FontWeight.w500)),
                if (previa.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(previa,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Tipo.secundario.copyWith(color: p.secundario)),
                ],
              ]),
            ),
            Padding(
              padding: const EdgeInsets.only(left: Esp.x2, top: 2),
              child: Icon(LucideIcons.chevronRight, size: 16, color: p.secundario),
            ),
          ]),
        ),
      ),
    );
  }
}

/// Apariencia (Sistema, Claro u Oscuro). En pantallas anchas está en el riel.
class _BotonTema extends ConsumerWidget {
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final modo = ref.watch(temaProvider);
    return Builder(
      builder: (context) => BotonIcono(
        key: const ValueKey('tema'),
        icono: iconoTema(modo),
        ayuda: 'Apariencia: ${nombreTema(modo)}',
        color: Paleta.de(context).secundario,
        onPressed: () {
          final box = context.findRenderObject() as RenderBox?;
          elegirTema(context, ref, box == null ? Offset.zero : box.localToGlobal(box.size.bottomRight(Offset.zero)));
        },
      ),
    );
  }
}
