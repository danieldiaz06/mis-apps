import 'dart:async';

import 'package:datos/datos.dart';
import 'package:diseno/diseno.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'markdown.dart';

const _retrasoGuardado = Duration(milliseconds: 600);

/// Editor de una nota: título, barra de formato y cuerpo en Markdown con guardado automático.
class EditorNota extends ConsumerStatefulWidget {
  const EditorNota({
    super.key,
    required this.id,
    required this.onAbrirNota,
    required this.acciones,
    this.enPapelera = false,
  });

  final String id;
  final ValueChanged<String> onAbrirNota;

  /// Botones de la barra superior (fijar, exportar, borrar...), los pone la pantalla.
  final List<Widget> acciones;
  final bool enPapelera;

  @override
  ConsumerState<EditorNota> createState() => EditorNotaState();
}

enum _TipoMenu { bloques, enlaces }

class EditorNotaState extends ConsumerState<EditorNota> {
  late final RepoNotas _repo;
  final _titulo = TextEditingController();
  final _cuerpo = ControladorMarkdown();
  final _focoTitulo = FocusNode();
  final _focoCuerpo = FocusNode();
  StreamSubscription<Note?>? _sub;
  Timer? _temporizador;
  bool _cargada = false;
  String _guardadoTitulo = '';
  String _guardadoCuerpo = '';
  TextEditingValue _anterior = TextEditingValue.empty;
  bool _ajustando = false;
  DateTime? _editada;

  // Menú "/" o sugerencias "[[".
  _TipoMenu? _menu;
  int _inicioMenu = 0;
  String _consulta = '';
  int _elegida = 0;
  List<OpcionBloque> _opciones = const [];
  List<Note> _sugerencias = const [];
  int? _menuDescartadoEn;

  @override
  void initState() {
    super.initState();
    _repo = ref.read(notasRepoProvider);
    _cuerpo.addListener(_alCambiarCuerpo);
    _titulo.addListener(_programarGuardado);
    _sub = _repo.nota(widget.id).listen(_alLlegarNota);
  }

  void _alLlegarNota(Note? n) {
    if (n == null || !mounted) return;
    _editada = n.updatedAt;
    if (!_cargada) {
      _cargada = true;
      _ponerTexto(n);
      setState(() {});
      if (n.title.isEmpty && n.content.isEmpty && !widget.enPapelera) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _focoTitulo.requestFocus());
      }
      return;
    }
    // Cambio llegado por sincronización: se aplica si no hay nada pendiente de guardar aquí.
    final pendiente = _temporizador?.isActive ?? false;
    final cambiado = n.title != _guardadoTitulo || n.content != _guardadoCuerpo;
    if (cambiado && !pendiente && _titulo.text == _guardadoTitulo && _cuerpo.text == _guardadoCuerpo) {
      final sel = _cuerpo.selection;
      _ponerTexto(n);
      if (sel.isValid && sel.end <= _cuerpo.text.length) _cuerpo.selection = sel;
    }
    setState(() {});
  }

  void _ponerTexto(Note n) {
    _ajustando = true;
    _titulo.text = n.title;
    _cuerpo.text = n.content;
    _anterior = _cuerpo.value;
    _guardadoTitulo = n.title;
    _guardadoCuerpo = n.content;
    _ajustando = false;
  }

  @override
  void dispose() {
    _sub?.cancel();
    _temporizador?.cancel();
    _guardarYa(alCerrar: true);
    _cuerpo.removeListener(_alCambiarCuerpo);
    _titulo.dispose();
    _cuerpo.dispose();
    _focoTitulo.dispose();
    _focoCuerpo.dispose();
    super.dispose();
  }

  void _programarGuardado() {
    if (_ajustando || !_cargada || widget.enPapelera) return;
    _temporizador?.cancel();
    _temporizador = Timer(_retrasoGuardado, _guardarYa);
  }

  /// Guarda si hay cambios. Al cerrar, una nota totalmente vacía se elimina.
  void _guardarYa({bool alCerrar = false}) {
    if (!_cargada || widget.enPapelera) return;
    final t = _titulo.text.trim();
    final c = _cuerpo.text;
    if (alCerrar && t.isEmpty && c.trim().isEmpty) {
      _repo.borrarDefinitivo(widget.id);
      return;
    }
    if (t == _guardadoTitulo && c == _guardadoCuerpo) return;
    _guardadoTitulo = t;
    _guardadoCuerpo = c;
    _repo.guardar(widget.id, titulo: t, contenido: c);
  }

  void _alCambiarCuerpo() {
    if (_ajustando) return;
    final v = _cuerpo.value;
    if (v.text != _anterior.text) {
      final cont = continuarLista(_anterior, v);
      if (cont != null) {
        _ajustando = true;
        _cuerpo.value = cont;
        _ajustando = false;
      }
      _programarGuardado();
      _menuDescartadoEn = null;
    }
    _anterior = _cuerpo.value;
    _actualizarMenu();
  }

  void _actualizarMenu() {
    final v = _cuerpo.value;
    final barra = consultaBarra(v);
    final enlace = barra == null ? consultaEnlace(v) : null;
    if (_menuDescartadoEn != null && v.selection.baseOffset == _menuDescartadoEn) return;
    if (barra != null) {
      final op = filtrarOpciones(barra.$2);
      setState(() {
        _menu = op.isEmpty ? null : _TipoMenu.bloques;
        _inicioMenu = barra.$1;
        _consulta = barra.$2;
        _opciones = op;
        _elegida = _elegida.clamp(0, op.isEmpty ? 0 : op.length - 1);
      });
    } else if (enlace != null) {
      final q = enlace.$2;
      _inicioMenu = enlace.$1;
      _consulta = q;
      _repo.buscarTitulos(q).then((l) {
        if (!mounted || _consulta != q) return;
        final propias = l.where((n) => n.id != widget.id).toList();
        setState(() {
          _sugerencias = propias;
          _menu = (propias.isEmpty && q.trim().isEmpty) ? null : _TipoMenu.enlaces;
          _elegida = 0;
        });
      });
    } else if (_menu != null) {
      setState(() => _menu = null);
    }
  }

  int get _numOpciones => _menu == _TipoMenu.bloques ? _opciones.length : _sugerencias.length + (_hayCrear ? 1 : 0);

  bool get _hayCrear =>
      _consulta.trim().isNotEmpty && !_sugerencias.any((n) => n.title.toLowerCase() == _consulta.trim().toLowerCase());

  void _elegir(int i) {
    final v = _cuerpo.value;
    if (_menu == _TipoMenu.bloques) {
      final o = _opciones[i];
      _cuerpo.value = reemplazarHastaCursor(v, _inicioMenu, o.insertar, cursorRelativo: o.cursor);
    } else {
      final titulo = i < _sugerencias.length ? _sugerencias[i].title : _consulta.trim();
      var nuevo = reemplazarHastaCursor(v, _inicioMenu, '$titulo]]');
      // Si ya había "]]" justo después (lo puso otra edición), no se duplica.
      final c = nuevo.selection.baseOffset;
      if (nuevo.text.startsWith(']]', c)) {
        nuevo = TextEditingValue(text: nuevo.text.replaceRange(c, c + 2, ''), selection: nuevo.selection);
      }
      _cuerpo.value = nuevo;
    }
    setState(() => _menu = null);
    _focoCuerpo.requestFocus();
  }

  void _descartarMenu() {
    _menuDescartadoEn = _cuerpo.selection.baseOffset;
    setState(() => _menu = null);
  }

  // ---------- Barra de formato ----------

  void _aplicar(TextEditingValue Function(TextEditingValue v) f) {
    if (!_cuerpo.selection.isValid) {
      _cuerpo.selection = TextSelection.collapsed(offset: _cuerpo.text.length);
    }
    _cuerpo.value = f(_cuerpo.value);
    _focoCuerpo.requestFocus();
  }

  void _ciclarTitulo() => _aplicar((v) {
        final c = v.selection.baseOffset;
        final ini = inicioLinea(v.text, c);
        final actual = reBloque.firstMatch(v.text.substring(ini, finLinea(v.text, ini)))?.group(0) ?? '';
        final siguiente = switch (actual) { '# ' => '## ', '## ' => '### ', '### ' => '### ', _ => '# ' };
        return ponerPrefijo(v, siguiente);
      });

  Future<void> _insertarEnlace() async {
    final sel = _cuerpo.selection;
    final url = await pedirTexto(context, titulo: 'Añadir enlace', hint: 'https://…', aceptar: 'Añadir');
    if (url == null) return;
    final destino = url.contains('://') ? url : 'https://$url';
    if (sel.isValid) _cuerpo.selection = sel;
    _aplicar((v) => envolver(v, '[', ']($destino)', relleno: 'enlace'));
  }

  void _codigo() => _aplicar((v) {
        final s = v.selection;
        if (!s.isCollapsed && !s.textInside(v.text).contains('\n')) return envolver(v, '`', '`');
        final c = s.baseOffset;
        final ini = inicioLinea(v.text, c);
        final prefijo = c == ini ? '' : '\n';
        return reemplazarHastaCursor(
          TextEditingValue(text: v.text, selection: TextSelection.collapsed(offset: c)),
          c,
          '$prefijo```\n\n```',
          cursorRelativo: prefijo.length + 4,
        );
      });

  void _insertarEnlaceNota() => _aplicar((v) {
        final c = v.selection.start;
        return TextEditingValue(
            text: v.text.replaceRange(c, v.selection.end, '[['), selection: TextSelection.collapsed(offset: c + 2));
      });

  void _alTocarCuerpo() {
    final s = _cuerpo.selection;
    if (!s.isValid || !s.isCollapsed || widget.enPapelera) return;
    final nuevo = alternarCasillaEn(_cuerpo.text, s.baseOffset);
    if (nuevo != null) _cuerpo.value = TextEditingValue(text: nuevo, selection: s);
  }

  Future<void> _abrirEnlaceNota(String titulo) async {
    _guardarYa();
    final existente = await _repo.notaPorTitulo(titulo);
    final actual = await _repo.nota(widget.id).first;
    final id = existente?.id ?? await _repo.crearNota(titulo: titulo, carpeta: actual?.folderId);
    widget.onAbrirNota(id);
  }

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    _cuerpo.paleta = p;
    if (!_cargada) return const SizedBox.shrink();
    final enlaces = enlacesANotas(_cuerpo.text);
    final webs = direccionesWeb(_cuerpo.text);
    final imagenes = imagenesDe(_cuerpo.text);

    final cuerpo = TextField(
      key: const ValueKey('cuerpo'),
      controller: _cuerpo,
      focusNode: _focoCuerpo,
      readOnly: widget.enPapelera,
      maxLines: null,
      minLines: 12,
      keyboardType: TextInputType.multiline,
      textCapitalization: TextCapitalization.sentences,
      onTap: _alTocarCuerpo,
      style: Tipo.texto.copyWith(color: p.texto, height: 1.5),
      decoration: InputDecoration(
        hintText: widget.enPapelera ? '' : 'Escribe… (pulsa / para insertar bloques, [[ para enlazar una nota)',
        filled: false,
        border: InputBorder.none,
        enabledBorder: InputBorder.none,
        focusedBorder: InputBorder.none,
        contentPadding: EdgeInsets.zero,
      ),
    );

    final teclasMenu = <ShortcutActivator, VoidCallback>{
      if (_menu != null) ...{
        const SingleActivator(LogicalKeyboardKey.arrowDown): () =>
            setState(() => _elegida = (_elegida + 1) % _numOpciones),
        const SingleActivator(LogicalKeyboardKey.arrowUp): () =>
            setState(() => _elegida = (_elegida - 1 + _numOpciones) % _numOpciones),
        const SingleActivator(LogicalKeyboardKey.enter): () => _elegir(_elegida),
        const SingleActivator(LogicalKeyboardKey.tab): () => _elegir(_elegida),
        const SingleActivator(LogicalKeyboardKey.escape): _descartarMenu,
      },
      const SingleActivator(LogicalKeyboardKey.keyB, control: true): () => _aplicar((v) => envolver(v, '**', '**')),
    };

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      BarraContenido(titulo: '', acciones: widget.acciones),
      if (!widget.enPapelera)
        _BarraFormato(
          onTitulo: _ciclarTitulo,
          onNegrita: () => _aplicar((v) => envolver(v, '**', '**')),
          onLista: () => _aplicar((v) => ponerPrefijo(v, '- ')),
          onNumerada: () => _aplicar((v) => ponerPrefijo(v, '1. ')),
          onCasilla: () => _aplicar((v) => ponerPrefijo(v, '- [ ] ')),
          onCita: () => _aplicar((v) => ponerPrefijo(v, '> ')),
          onCodigo: _codigo,
          onEnlace: _insertarEnlace,
          onNota: _insertarEnlaceNota,
        ),
      Expanded(
        child: Stack(children: [
          Positioned.fill(
            child: ListView(
              padding: EdgeInsets.fromLTRB(
                  Esp.x6, Esp.x5, Esp.x6, Esp.x12 + MediaQuery.paddingOf(context).bottom + (_menu != null ? 240 : 0)),
              children: [
                Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 760),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      TextField(
                        key: const ValueKey('titulo'),
                        controller: _titulo,
                        focusNode: _focoTitulo,
                        readOnly: widget.enPapelera,
                        maxLines: null,
                        textInputAction: TextInputAction.next,
                        textCapitalization: TextCapitalization.sentences,
                        onSubmitted: (_) => _focoCuerpo.requestFocus(),
                        style: Tipo.titulo.copyWith(color: p.texto),
                        decoration: InputDecoration(
                          hintText: 'Título',
                          hintStyle: Tipo.titulo.copyWith(color: p.secundario.withValues(alpha: 0.6)),
                          filled: false,
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          contentPadding: EdgeInsets.zero,
                        ),
                      ),
                      if (_editada != null)
                        Padding(
                          padding: const EdgeInsets.only(top: Esp.x1, bottom: Esp.x4),
                          child: Text(_textoEditada(_editada!), style: Tipo.secundario.copyWith(color: p.secundario)),
                        ),
                      CallbackShortcuts(bindings: teclasMenu, child: cuerpo),
                      for (final (desc, url) in imagenes)
                        Padding(
                          key: ValueKey('imagen-$url'),
                          padding: const EdgeInsets.only(top: Esp.x4),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            ClipRRect(
                              borderRadius: BorderRadius.circular(radio),
                              child: ConstrainedBox(
                                constraints: const BoxConstraints(maxHeight: 420),
                                child: GestureDetector(
                                  onTap: () => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication),
                                  child: Image.network(
                                    url,
                                    fit: BoxFit.contain,
                                    errorBuilder: (_, _, _) => Container(
                                      padding: const EdgeInsets.all(Esp.x3),
                                      color: p.linea.withValues(alpha: 0.3),
                                      child: Row(children: [
                                        Icon(LucideIcons.imageOff, size: 18, color: p.secundario),
                                        const SizedBox(width: Esp.x2),
                                        Expanded(
                                          child: Text('No se pudo cargar la imagen',
                                              style: Tipo.secundario.copyWith(color: p.secundario)),
                                        ),
                                      ]),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                            if (desc.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: Esp.x1),
                                child: Text(desc, style: Tipo.secundario.copyWith(color: p.secundario)),
                              ),
                          ]),
                        ),
                      if (enlaces.isNotEmpty || webs.isNotEmpty) ...[
                        const SizedBox(height: Esp.x6),
                        Divider(color: p.linea),
                        const SizedBox(height: Esp.x2),
                        Text('ENLACES',
                            style: Tipo.secundario.copyWith(
                                color: p.secundario, fontWeight: FontWeight.w600, letterSpacing: 0.4)),
                        const SizedBox(height: Esp.x2),
                        Wrap(spacing: Esp.x2, runSpacing: Esp.x2, children: [
                          for (final t in enlaces)
                            ActionChip(
                              avatar: Icon(LucideIcons.fileText, size: 16, color: p.acento),
                              label: Text(t),
                              onPressed: () => _abrirEnlaceNota(t),
                            ),
                          for (final u in webs)
                            ActionChip(
                              avatar: Icon(LucideIcons.link, size: 16, color: p.acento),
                              label: Text(Uri.tryParse(u)?.host ?? u, overflow: TextOverflow.ellipsis),
                              tooltip: u,
                              onPressed: () => launchUrl(Uri.parse(u), mode: LaunchMode.externalApplication),
                            ),
                        ]),
                      ],
                    ]),
                  ),
                ),
              ],
            ),
          ),
          if (_menu != null)
            Positioned(
              left: Esp.x4,
              right: Esp.x4,
              bottom: Esp.x4 + MediaQuery.paddingOf(context).bottom,
              child: Center(child: _menuFlotante(p)),
            ),
        ]),
      ),
    ]);
  }

  Widget _menuFlotante(Paleta p) {
    final filas = <Widget>[];
    if (_menu == _TipoMenu.bloques) {
      for (var i = 0; i < _opciones.length; i++) {
        filas.add(_FilaMenu(
            icono: _opciones[i].icono, texto: _opciones[i].nombre, elegida: i == _elegida, onTap: () => _elegir(i)));
      }
    } else {
      for (var i = 0; i < _sugerencias.length; i++) {
        final t = _sugerencias[i].title;
        filas.add(_FilaMenu(
            icono: LucideIcons.fileText, texto: t.isEmpty ? 'Sin título' : t, elegida: i == _elegida, onTap: () => _elegir(i)));
      }
      if (_hayCrear) {
        final i = _sugerencias.length;
        filas.add(_FilaMenu(
            icono: LucideIcons.plus,
            texto: 'Enlazar "${_consulta.trim()}" (nota nueva)',
            elegida: i == _elegida,
            onTap: () => _elegir(i)));
      }
    }
    return Material(
      color: p.fondo,
      elevation: 8,
      shadowColor: Colors.black.withValues(alpha: 0.25),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radio), side: BorderSide(color: p.linea)),
      clipBehavior: Clip.antiAlias,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 360, maxHeight: 232),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.symmetric(vertical: Esp.x1),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(Esp.x3, Esp.x1, Esp.x3, Esp.x1),
              child: Text(_menu == _TipoMenu.bloques ? 'Insertar' : 'Enlazar nota',
                  style: Tipo.secundario.copyWith(color: p.secundario)),
            ),
            ...filas,
          ],
        ),
      ),
    );
  }

  String _textoEditada(DateTime utc) {
    final f = Fecha.deInstante(utc);
    final hoy = Tiempo.hoy();
    return f == hoy ? 'Editada hoy a las ${horaTexto(utc)}' : 'Editada: ${fechaCorta(f)}, ${horaTexto(utc)}';
  }
}

class _FilaMenu extends StatelessWidget {
  const _FilaMenu({required this.icono, required this.texto, required this.elegida, required this.onTap});
  final IconData icono;
  final String texto;
  final bool elegida;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    return Material(
      color: elegida ? p.seleccion : Colors.transparent,
      child: InkWell(
        onTap: onTap,
        child: SizedBox(
          height: tactil,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: Esp.x3),
            child: Row(children: [
              Icon(icono, size: 18, color: p.acento),
              const SizedBox(width: Esp.x3),
              Expanded(
                child: Text(texto,
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: Tipo.texto.copyWith(color: p.texto)),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

class _BarraFormato extends StatelessWidget {
  const _BarraFormato({
    required this.onTitulo,
    required this.onNegrita,
    required this.onLista,
    required this.onNumerada,
    required this.onCasilla,
    required this.onCita,
    required this.onCodigo,
    required this.onEnlace,
    required this.onNota,
  });

  final VoidCallback onTitulo;
  final VoidCallback onNegrita;
  final VoidCallback onLista;
  final VoidCallback onNumerada;
  final VoidCallback onCasilla;
  final VoidCallback onCita;
  final VoidCallback onCodigo;
  final VoidCallback onEnlace;
  final VoidCallback onNota;

  @override
  Widget build(BuildContext context) {
    final p = Paleta.de(context);
    // Los botones no roban el foco al editor.
    Widget b(IconData i, String ayuda, VoidCallback f) =>
        ExcludeFocus(child: BotonIcono(icono: i, ayuda: ayuda, color: p.secundario, onPressed: f));
    return Container(
      height: 48,
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: p.linea))),
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: Esp.x2),
        children: [
          b(LucideIcons.heading, 'Título', onTitulo),
          b(LucideIcons.bold, 'Negrita (Ctrl+B)', onNegrita),
          b(LucideIcons.list, 'Lista', onLista),
          b(LucideIcons.listOrdered, 'Lista numerada', onNumerada),
          b(LucideIcons.squareCheck, 'Casilla', onCasilla),
          b(LucideIcons.quote, 'Cita', onCita),
          b(LucideIcons.code, 'Código', onCodigo),
          b(LucideIcons.link, 'Enlace web', onEnlace),
          b(LucideIcons.link2, 'Enlace a otra nota [[ ]]', onNota),
        ],
      ),
    );
  }
}
