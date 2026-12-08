import 'package:diseno/diseno.dart';
import 'package:material_ui/material_ui.dart';

/// Prefijos de bloque admitidos al inicio de línea.
final reBloque = RegExp(r'^(#{1,3} |> |[-*] \[[ xX]\] |[-*] |\d+\. )');
final reCasilla = RegExp(r'^(\s*)([-*] \[)([ xX])(\] )');
final _reEnlaceNota = RegExp(r'\[\[([^\[\]\n]+)\]\]');
final _reUrl = RegExp(r'https?://[^\s)\]]+');
final _reInline = RegExp(
  r'(\*\*[^*\n]+\*\*)|(`[^`\n]+`)|(\[\[[^\[\]\n]+\]\])|(\[[^\]\n]+\]\([^)\n]+\))|(https?://[^\s)\]]+)',
);

int inicioLinea(String t, int offset) => offset <= 0 ? 0 : t.lastIndexOf('\n', offset - 1) + 1;

int finLinea(String t, int offset) {
  final i = t.indexOf('\n', offset);
  return i < 0 ? t.length : i;
}

/// Si [offset] cae sobre la casilla "- [ ]" de una línea, devuelve el texto con la casilla alternada.
String? alternarCasillaEn(String t, int offset) {
  final ini = inicioLinea(t, offset);
  final linea = t.substring(ini, finLinea(t, ini));
  final m = reCasilla.firstMatch(linea);
  if (m == null) return null;
  if (offset - ini > m.end) return null;
  return alternarCasillaLinea(t, ini);
}

/// Alterna la casilla de la línea que empieza en [ini] (si la tiene).
String? alternarCasillaLinea(String t, int ini) {
  final linea = t.substring(ini, finLinea(t, ini));
  final m = reCasilla.firstMatch(linea);
  if (m == null) return null;
  final pos = ini + m.group(1)!.length + m.group(2)!.length;
  final marcado = m.group(3)!.toLowerCase() == 'x';
  return t.replaceRange(pos, pos + 1, marcado ? ' ' : 'x');
}

/// Cambia el prefijo de bloque de la línea del cursor. Si ya tenía ese mismo, lo quita.
TextEditingValue ponerPrefijo(TextEditingValue v, String prefijo) {
  final t = v.text;
  final cursor = v.selection.isValid ? v.selection.baseOffset : t.length;
  final ini = inicioLinea(t, cursor);
  final linea = t.substring(ini, finLinea(t, ini));
  final actual = reBloque.firstMatch(linea)?.group(0) ?? '';
  final mismo = actual == prefijo || (prefijo.startsWith('- [') && actual.startsWith('- ['));
  final nuevo = mismo ? '' : prefijo;
  final texto = t.replaceRange(ini, ini + actual.length, nuevo);
  final desplaz = nuevo.length - actual.length;
  return TextEditingValue(
    text: texto,
    selection: TextSelection.collapsed(offset: (cursor + desplaz).clamp(ini + nuevo.length, texto.length)),
  );
}

/// Envuelve la selección (o inserta [relleno] seleccionado) entre [izq] y [der].
TextEditingValue envolver(TextEditingValue v, String izq, String der, {String relleno = 'texto'}) {
  final t = v.text;
  final s = v.selection.isValid ? v.selection : TextSelection.collapsed(offset: t.length);
  final medio = s.isCollapsed ? relleno : s.textInside(t);
  final texto = t.replaceRange(s.start, s.end, '$izq$medio$der');
  return TextEditingValue(
    text: texto,
    selection: TextSelection(baseOffset: s.start + izq.length, extentOffset: s.start + izq.length + medio.length),
  );
}

/// Sustituye el texto entre [desde] y el cursor por [nuevo] y deja el cursor en [cursorRelativo] (o al final).
TextEditingValue reemplazarHastaCursor(TextEditingValue v, int desde, String nuevo, {int? cursorRelativo}) {
  final c = v.selection.baseOffset;
  final texto = v.text.replaceRange(desde, c, nuevo);
  return TextEditingValue(
    text: texto,
    selection: TextSelection.collapsed(offset: desde + (cursorRelativo ?? nuevo.length)),
  );
}

/// Al pulsar Intro en una lista o casilla, continúa la lista (o la termina si la línea estaba vacía).
TextEditingValue? continuarLista(TextEditingValue anterior, TextEditingValue nuevo) {
  if (nuevo.text.length != anterior.text.length + 1) return null;
  final c = nuevo.selection.baseOffset;
  if (!nuevo.selection.isCollapsed || c < 1 || nuevo.text[c - 1] != '\n') return null;
  final ini = inicioLinea(nuevo.text, c - 1);
  final linea = nuevo.text.substring(ini, c - 1);
  if (_dentroDeCodigo(nuevo.text, ini)) return null;
  final m = RegExp(r'^(\s*)([-*] \[[ xX]\] |[-*] |(\d+)\. |> )').firstMatch(linea);
  if (m == null) return null;
  final marcador = m.group(0)!;
  if (linea.trim() == marcador.trim()) {
    // Línea vacía de lista: se quita el marcador y se sale de la lista.
    final texto = nuevo.text.replaceRange(ini, c, '');
    return TextEditingValue(text: texto, selection: TextSelection.collapsed(offset: ini));
  }
  var siguiente = marcador;
  if (m.group(3) != null) {
    siguiente = '${m.group(1)}${int.parse(m.group(3)!) + 1}. ';
  } else if (marcador.contains('[')) {
    siguiente = '${m.group(1)}- [ ] ';
  }
  final texto = nuevo.text.replaceRange(c, c, siguiente);
  return TextEditingValue(text: texto, selection: TextSelection.collapsed(offset: c + siguiente.length));
}

bool _dentroDeCodigo(String t, int offsetLinea) {
  var dentro = false;
  var i = 0;
  while (i < offsetLinea) {
    final fin = finLinea(t, i);
    if (t.substring(i, fin).trimLeft().startsWith('```')) dentro = !dentro;
    i = fin + 1;
  }
  return dentro;
}

/// Títulos de notas enlazadas con [[...]].
List<String> enlacesANotas(String md) =>
    {for (final m in _reEnlaceNota.allMatches(md)) m.group(1)!.trim()}.where((s) => s.isNotEmpty).toList();

final _reImagen = RegExp(r'!\[([^\]\n]*)\]\((https?://[^\s)]+)\)');

/// Imágenes de internet del texto: ![descripción](https://…). Se muestran dentro de la nota.
List<(String, String)> imagenesDe(String md) => {
      for (final m in _reImagen.allMatches(md)) m.group(2)!: m.group(1)!.trim(),
    }.entries.map((e) => (e.value, e.key)).toList();

/// Direcciones web del texto (incluidas las de [texto](url)), sin las de las imágenes.
List<String> direccionesWeb(String md) {
  final imgs = {for (final (_, u) in imagenesDe(md)) u};
  return {for (final m in _reUrl.allMatches(md)) m.group(0)!}.where((u) => !imgs.contains(u)).toList();
}

/// Texto plano para la vista previa en la lista.
String vistaPrevia(String md, {int max = 140}) {
  final lineas = <String>[];
  for (var l in md.split('\n')) {
    l = l.trim();
    if (l.startsWith('```')) continue;
    l = l.replaceFirst(reBloque, '');
    l = l
        .replaceAllMapped(RegExp(r'\[\[([^\]]+)\]\]'), (m) => m.group(1)!)
        .replaceAllMapped(RegExp(r'\[([^\]]+)\]\([^)]+\)'), (m) => m.group(1)!)
        .replaceAll('**', '')
        .replaceAll('`', '');
    if (l.isNotEmpty) lineas.add(l);
    if (lineas.join(' ').length > max) break;
  }
  final s = lineas.join(' ');
  return s.length > max ? '${s.substring(0, max)}…' : s;
}

/// Controlador que colorea el Markdown mientras se escribe (sin ocultar los símbolos).
class ControladorMarkdown extends TextEditingController {
  ControladorMarkdown({super.text});

  Paleta? paleta;

  static const monoespaciada = ['Menlo', 'Consolas', 'Courier New', 'monospace'];

  @override
  TextSpan buildTextSpan({required BuildContext context, TextStyle? style, required bool withComposing}) {
    final p = paleta ?? Paleta.de(context);
    final base = style ?? Tipo.texto.copyWith(color: p.texto);
    if (withComposing && value.isComposingRangeValid) {
      return super.buildTextSpan(context: context, style: base, withComposing: withComposing);
    }
    final marcador = TextStyle(color: p.secundario.withValues(alpha: 0.7), fontWeight: FontWeight.w400);
    final codigo = TextStyle(
      fontFamily: 'Menlo',
      fontFamilyFallback: monoespaciada,
      fontSize: 14,
      backgroundColor: p.lateral,
      color: p.texto,
    );
    final spans = <InlineSpan>[];
    final lineas = text.split('\n');
    var enCodigo = false;
    for (var i = 0; i < lineas.length; i++) {
      final l = lineas[i];
      final salto = i < lineas.length - 1 ? '\n' : '';
      if (l.trimLeft().startsWith('```')) {
        enCodigo = !enCodigo;
        spans.add(TextSpan(text: '$l$salto', style: codigo.copyWith(color: p.secundario)));
        continue;
      }
      if (enCodigo) {
        spans.add(TextSpan(text: '$l$salto', style: codigo));
        continue;
      }
      final m = reBloque.firstMatch(l);
      final prefijo = m?.group(0) ?? '';
      final resto = l.substring(prefijo.length);
      TextStyle estiloLinea = const TextStyle();
      TextStyle estiloPrefijo = marcador;
      if (prefijo.startsWith('# ')) {
        estiloLinea = const TextStyle(fontSize: 28, fontWeight: FontWeight.w700, height: 1.3);
      } else if (prefijo.startsWith('## ')) {
        estiloLinea = const TextStyle(fontSize: 20, fontWeight: FontWeight.w600, height: 1.4);
      } else if (prefijo.startsWith('### ')) {
        estiloLinea = const TextStyle(fontSize: 17, fontWeight: FontWeight.w600);
      } else if (prefijo.startsWith('> ')) {
        estiloLinea = TextStyle(color: p.secundario, fontStyle: FontStyle.italic);
        estiloPrefijo = TextStyle(color: p.acento, fontWeight: FontWeight.w700);
      } else if (prefijo.contains('[')) {
        final hecho = prefijo.toLowerCase().contains('[x]');
        estiloPrefijo = TextStyle(color: p.acento, fontWeight: FontWeight.w700);
        if (hecho) estiloLinea = TextStyle(color: p.secundario, decoration: TextDecoration.lineThrough);
      } else if (prefijo.isNotEmpty) {
        estiloPrefijo = TextStyle(color: p.acento, fontWeight: FontWeight.w700);
      }
      final hijos = <InlineSpan>[
        if (prefijo.isNotEmpty) TextSpan(text: prefijo, style: estiloPrefijo),
        ..._enLinea(resto, p, codigo),
        if (salto.isNotEmpty) const TextSpan(text: '\n'),
      ];
      spans.add(TextSpan(style: estiloLinea, children: hijos));
    }
    return TextSpan(style: base, children: spans);
  }

  List<InlineSpan> _enLinea(String s, Paleta p, TextStyle codigo) {
    final res = <InlineSpan>[];
    var i = 0;
    final enlace = TextStyle(color: p.acento, decoration: TextDecoration.underline, decorationColor: p.acento);
    final marca = TextStyle(color: p.secundario.withValues(alpha: 0.6), fontWeight: FontWeight.w400);
    for (final m in _reInline.allMatches(s)) {
      if (m.start > i) res.add(TextSpan(text: s.substring(i, m.start)));
      final t = m.group(0)!;
      if (m.group(1) != null) {
        res.add(TextSpan(children: [
          TextSpan(text: '**', style: marca),
          TextSpan(text: t.substring(2, t.length - 2), style: const TextStyle(fontWeight: FontWeight.w700)),
          TextSpan(text: '**', style: marca),
        ]));
      } else if (m.group(2) != null) {
        res.add(TextSpan(text: t, style: codigo));
      } else if (m.group(3) != null) {
        res.add(TextSpan(children: [
          TextSpan(text: '[[', style: marca),
          TextSpan(text: t.substring(2, t.length - 2), style: enlace.copyWith(fontWeight: FontWeight.w500)),
          TextSpan(text: ']]', style: marca),
        ]));
      } else if (m.group(4) != null) {
        final cierre = t.indexOf('](');
        res.add(TextSpan(children: [
          TextSpan(text: '[', style: marca),
          TextSpan(text: t.substring(1, cierre), style: enlace),
          TextSpan(text: t.substring(cierre), style: marca),
        ]));
      } else {
        res.add(TextSpan(text: t, style: enlace));
      }
      i = m.end;
    }
    if (i < s.length) res.add(TextSpan(text: s.substring(i)));
    return res;
  }
}

/// Opciones del menú "/".
class OpcionBloque {
  const OpcionBloque(this.nombre, this.icono, this.insertar, {this.cursor});
  final String nombre;
  final IconData icono;
  final String insertar;

  /// Posición del cursor dentro de [insertar] (por defecto, al final).
  final int? cursor;
}

const opcionesBloque = <OpcionBloque>[
  OpcionBloque('Texto', LucideIcons.type, ''),
  OpcionBloque('Título 1', LucideIcons.heading1, '# '),
  OpcionBloque('Título 2', LucideIcons.heading2, '## '),
  OpcionBloque('Título 3', LucideIcons.heading3, '### '),
  OpcionBloque('Lista', LucideIcons.list, '- '),
  OpcionBloque('Lista numerada', LucideIcons.listOrdered, '1. '),
  OpcionBloque('Casilla', LucideIcons.squareCheck, '- [ ] '),
  OpcionBloque('Cita', LucideIcons.quote, '> '),
  OpcionBloque('Código', LucideIcons.code, '```\n\n```', cursor: 4),
  OpcionBloque('Enlace a nota', LucideIcons.link2, '[['),
  OpcionBloque('Separador', LucideIcons.minus, '---\n'),
];

/// Si el cursor está tras "/" al inicio de línea, devuelve (inicio del "/", consulta).
(int, String)? consultaBarra(TextEditingValue v) {
  if (!v.selection.isValid || !v.selection.isCollapsed) return null;
  final c = v.selection.baseOffset;
  final ini = inicioLinea(v.text, c);
  final antes = v.text.substring(ini, c);
  final m = RegExp(r'^(\s*)/([^\s/]{0,20})$').firstMatch(antes);
  if (m == null) return null;
  return (ini + m.group(1)!.length, m.group(2)!);
}

/// Si el cursor está tras "[[" sin cerrar, devuelve (inicio del texto buscado, consulta).
(int, String)? consultaEnlace(TextEditingValue v) {
  if (!v.selection.isValid || !v.selection.isCollapsed) return null;
  final c = v.selection.baseOffset;
  final ini = inicioLinea(v.text, c);
  final antes = v.text.substring(ini, c);
  final m = RegExp(r'\[\[([^\[\]\n]{0,60})$').firstMatch(antes);
  if (m == null) return null;
  return (ini + m.start + 2, m.group(1)!);
}

List<OpcionBloque> filtrarOpciones(String q) {
  final s = _sinAcentos(q.toLowerCase());
  return opcionesBloque.where((o) => _sinAcentos(o.nombre.toLowerCase()).contains(s)).toList();
}

String _sinAcentos(String s) =>
    s.replaceAll('á', 'a').replaceAll('é', 'e').replaceAll('í', 'i').replaceAll('ó', 'o').replaceAll('ú', 'u');
