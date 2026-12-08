import 'package:diseno/diseno.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'calendario/inicio.dart' show InicioCalendario;
import 'notas/inicio.dart' show InicioNotas;
import 'recordatorios/inicio.dart' show InicioRecordatorios;

/// Secciones de la app. Cada una conserva su color.
enum Seccion {
  calendario('Calendario', LucideIcons.calendarDays, Acentos.calendario),
  recordatorios('Recordatorios', LucideIcons.listChecks, Acentos.recordatorios),
  notas('Notas', LucideIcons.notebookPen, Acentos.notas);

  const Seccion(this.nombre, this.icono, this.acento);
  final String nombre;
  final IconData icono;
  final Color acento;

  Widget pantalla() => switch (this) {
        Seccion.calendario => const InicioCalendario(),
        Seccion.recordatorios => const InicioRecordatorios(),
        Seccion.notas => const InicioNotas(),
      };
}

const double anchoRiel = 92;

/// Armazón de la app: riel de secciones a la izquierda (pantallas anchas)
/// o barra inferior (iPhone). Las tres secciones se mantienen vivas al cambiar.
class Armazon extends StatefulWidget {
  const Armazon({super.key, this.inicial = Seccion.calendario});

  final Seccion inicial;

  @override
  State<Armazon> createState() => _ArmazonState();
}

typedef _Atajos = (VoidCallback?, VoidCallback?, VoidCallback?);

class _ArmazonState extends State<Armazon> {
  late Seccion _actual = widget.inicial;
  final _atajos = <Seccion, _Atajos>{};
  final _foco = FocusNode(debugLabel: 'armazon');

  @override
  void dispose() {
    _foco.dispose();
    super.dispose();
  }

  void _ir(Seccion s) {
    if (s == _actual) return;
    // Se quita el foco del campo que lo tuviera, pero el armazón lo conserva para los atajos.
    _foco.requestFocus();
    setState(() => _actual = s);
  }

  void _atajo(int i) {
    final a = _atajos[_actual];
    final f = switch (i) { 0 => a?.$1, 1 => a?.$2, _ => a?.$3 };
    f?.call();
  }

  @override
  Widget build(BuildContext context) {
    final brillo = Theme.of(context).brightness;
    final mq = MediaQuery.of(context);
    final compacta = disposicionDe(mq.size.width) == Disposicion.compacta;
    final tecladoAbierto = mq.viewInsets.bottom > 0;

    Widget secciones(BoxConstraints c, {required bool sinMargenInferior}) {
      // Cada sección decide su disposición con el ancho que de verdad tiene.
      var datos = mq.copyWith(size: Size(c.maxWidth, c.maxHeight));
      if (sinMargenInferior) datos = datos.removePadding(removeBottom: true);
      return MediaQuery(
        data: datos,
        child: IndexedStack(
          index: _actual.index,
          sizing: StackFit.expand,
          children: [
            for (final s in Seccion.values)
              RegistroAtajos(
                guardar: (crear, buscar, cerrar) => _atajos[s] = (crear, buscar, cerrar),
                child: Theme(
                  data: temaApp(acento: s.acento, brillo: brillo),
                  child: TickerMode(enabled: s == _actual, child: s.pantalla()),
                ),
              ),
          ],
        ),
      );
    }

    final Widget cuerpo;
    if (compacta) {
      final barra = !tecladoAbierto;
      cuerpo = Column(children: [
        Expanded(child: LayoutBuilder(builder: (context, c) => secciones(c, sinMargenInferior: barra))),
        if (barra) _BarraSecciones(actual: _actual, onElegir: _ir),
      ]);
    } else {
      cuerpo = Row(children: [
        _RielSecciones(actual: _actual, onElegir: _ir),
        Expanded(
          child: MediaQuery.removePadding(
            context: context,
            removeLeft: true,
            child: LayoutBuilder(builder: (context, c) => secciones(c, sinMargenInferior: false)),
          ),
        ),
      ]);
    }

    return CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.keyN, control: true): () => _atajo(0),
        const SingleActivator(LogicalKeyboardKey.keyF, control: true): () => _atajo(1),
        const SingleActivator(LogicalKeyboardKey.escape): () => _atajo(2),
        for (final s in Seccion.values)
          SingleActivator(LogicalKeyboardKey(LogicalKeyboardKey.digit1.keyId + s.index), control: true): () =>
              _ir(s),
      },
      child: Focus(
        focusNode: _foco,
        autofocus: true,
        child: Material(color: Paleta.de(context).fondo, child: cuerpo),
      ),
    );
  }
}

/// Riel vertical con las secciones (Windows e iPad / ventanas anchas).
class _RielSecciones extends StatelessWidget {
  const _RielSecciones({required this.actual, required this.onElegir});

  final Seccion actual;
  final ValueChanged<Seccion> onElegir;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    final oscuro = Theme.of(context).brightness == Brightness.dark;
    return Container(
      width: anchoRiel,
      decoration: BoxDecoration(
        color: oscuro ? const Color(0xFF161618) : const Color(0xFFEBEBEF),
        border: Border(right: BorderSide(color: p.linea)),
      ),
      child: SafeArea(
        right: false,
        child: Column(children: [
          const SizedBox(height: Esp.x4),
          const MarcaAgenda(tamano: 36),
          const SizedBox(height: Esp.x5),
          for (final s in Seccion.values)
            Padding(
              padding: const EdgeInsets.only(bottom: Esp.x2),
              child: _BotonSeccion(
                seccion: s,
                elegida: s == actual,
                atajo: 'Ctrl+${s.index + 1}',
                onTap: () => onElegir(s),
              ),
            ),
        ]),
      ),
    );
  }
}

class _BotonSeccion extends StatelessWidget {
  const _BotonSeccion({required this.seccion, required this.elegida, required this.atajo, required this.onTap});

  final Seccion seccion;
  final bool elegida;
  final String atajo;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    final color = elegida ? seccion.acento : p.secundario;
    return Tooltip(
      message: '${seccion.nombre} ($atajo)',
      waitDuration: const Duration(milliseconds: 500),
      child: Semantics(
        button: true,
        selected: elegida,
        label: seccion.nombre,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(radio),
          child: SizedBox(
            width: 84,
            child: Column(children: [
              AnimatedContainer(
                duration: duracion,
                curve: curva,
                width: 44,
                height: 32,
                decoration: BoxDecoration(
                  color: elegida ? seccion.acento.withValues(alpha: 0.16) : Colors.transparent,
                  borderRadius: BorderRadius.circular(radio),
                ),
                child: Icon(seccion.icono, size: 20, color: color),
              ),
              const SizedBox(height: Esp.x1),
              ExcludeSemantics(
                child: Text(
                  seccion.nombre,
                  maxLines: 1,
                  overflow: TextOverflow.fade,
                  softWrap: false,
                  style: Tipo.secundario.copyWith(
                    fontSize: 11,
                    color: elegida ? p.texto : p.secundario,
                    fontWeight: elegida ? FontWeight.w600 : FontWeight.w500,
                  ),
                ),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Barra inferior del iPhone.
class _BarraSecciones extends StatelessWidget {
  const _BarraSecciones({required this.actual, required this.onElegir});

  final Seccion actual;
  final ValueChanged<Seccion> onElegir;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    return Container(
      decoration: BoxDecoration(
        color: p.fondo,
        border: Border(top: BorderSide(color: p.linea)),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 56,
          child: Row(children: [
            for (final s in Seccion.values)
              Expanded(
                child: Semantics(
                  button: true,
                  selected: s == actual,
                  label: s.nombre,
                  child: InkResponse(
                    onTap: () => onElegir(s),
                    highlightShape: BoxShape.rectangle,
                    containedInkWell: true,
                    child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Icon(s.icono, size: 22, color: s == actual ? s.acento : p.secundario),
                      const SizedBox(height: 2),
                      ExcludeSemantics(
                        child: Text(
                          s.nombre,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Tipo.secundario.copyWith(
                            fontSize: 11,
                            color: s == actual ? s.acento : p.secundario,
                            fontWeight: s == actual ? FontWeight.w600 : FontWeight.w500,
                          ),
                        ),
                      ),
                    ]),
                  ),
                ),
              ),
          ]),
        ),
      ),
    );
  }
}

/// Marca de la app: tres franjas con los colores de las secciones (dibujo propio).
class MarcaAgenda extends StatelessWidget {
  const MarcaAgenda({super.key, this.tamano = 32});

  final double tamano;

  @override
  Widget build(BuildContext context) {
    return SizedBox.square(
      dimension: tamano,
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(tamano * 0.28),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF2B2D42), Color(0xFF14151F)],
          ),
        ),
        child: Padding(
          padding: EdgeInsets.all(tamano * 0.24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              for (final (c, f) in [(Acentos.calendario, 1.0), (Acentos.recordatorios, 0.75), (Acentos.notas, 0.5)])
                FractionallySizedBox(
                  widthFactor: f,
                  child: Container(
                    height: tamano * 0.1,
                    decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(tamano)),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
