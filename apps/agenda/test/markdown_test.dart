import 'package:datos/datos.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:agenda/src/notas/exportar.dart';
import 'package:agenda/src/notas/markdown.dart';

TextEditingValue v(String t, [int? c]) => TextEditingValue(text: t, selection: TextSelection.collapsed(offset: c ?? t.length));

void main() {
  test('alternar casilla al tocar el marcador y solo ahí', () {
    const t = 'Compra\n- [ ] pan\n- [x] leche';
    expect(alternarCasillaEn(t, 9), 'Compra\n- [x] pan\n- [x] leche');
    expect(alternarCasillaEn(t, 20), 'Compra\n- [ ] pan\n- [ ] leche');
    expect(alternarCasillaEn(t, 15), isNull, reason: 'tocar el texto no marca');
    expect(alternarCasillaEn(t, 2), isNull);
  });

  test('poner y quitar prefijos de bloque', () {
    expect(ponerPrefijo(v('Hola', 2), '# ').text, '# Hola');
    expect(ponerPrefijo(v('# Hola', 3), '# ').text, 'Hola', reason: 'mismo prefijo: se quita');
    expect(ponerPrefijo(v('- Hola', 3), '> ').text, '> Hola', reason: 'otro prefijo: se sustituye');
    expect(ponerPrefijo(v('a\nb', 3), '- [ ] ').text, 'a\n- [ ] b');
    expect(ponerPrefijo(v('- [x] b'), '- [ ] ').text, 'b');
  });

  test('envolver en negrita la selección o un texto de relleno', () {
    final s = envolver(const TextEditingValue(text: 'hola mundo', selection: TextSelection(baseOffset: 5, extentOffset: 10)), '**', '**');
    expect(s.text, 'hola **mundo**');
    expect(s.selection.textInside(s.text), 'mundo');
    expect(envolver(v('x'), '**', '**').text, 'x**texto**');
  });

  test('Intro continúa listas, numera y sale con línea vacía', () {
    TextEditingValue? intro(String antes) {
      final a = v(antes);
      return continuarLista(a, v('$antes\n'));
    }

    expect(intro('- pan')!.text, '- pan\n- ');
    expect(intro('1. uno')!.text, '1. uno\n2. ');
    expect(intro('- [x] hecho')!.text, '- [x] hecho\n- [ ] ', reason: 'la nueva casilla empieza sin marcar');
    expect(intro('> cita')!.text, '> cita\n> ');
    expect(intro('a\n- ')!.text, 'a\n', reason: 'lista vacía: se termina');
    expect(intro('texto normal'), isNull);
    expect(intro('```\n- dentro de código'), isNull);
  });

  test('menú "/" y sugerencias "[["', () {
    expect(consultaBarra(v('Hola\n/tít')), (5, 'tít'));
    expect(consultaBarra(v('a/b')), isNull, reason: 'solo al inicio de línea');
    expect(filtrarOpciones('tit').map((o) => o.nombre), ['Título 1', 'Título 2', 'Título 3']);
    expect(consultaEnlace(v('ver [[Lis')), (6, 'Lis'));
    expect(consultaEnlace(v('ver [[Lista]] y')), isNull);
    final r = reemplazarHastaCursor(v('x\n/cas'), 2, '- [ ] ');
    expect(r.text, 'x\n- [ ] ');
  });

  test('enlaces, vista previa y exportación', () {
    const md = '# Plan\nVer [[Lista de la compra]] y **[[Recetas]]**.\nWeb: https://example.com/a y [doc](https://docs.example.org)\n```\ncodigo\n```\n- [ ] tarea';
    expect(enlacesANotas(md), ['Lista de la compra', 'Recetas']);
    expect(direccionesWeb(md), ['https://example.com/a', 'https://docs.example.org']);
    expect(vistaPrevia(md), startsWith('Plan Ver Lista de la compra y Recetas.'));
    expect(nombreArchivo('Ideas: viaje/2027?'), 'Ideas viaje 2027.md');
    expect(nombreArchivo('   '), 'Nota.md');
    final n = Note(
        id: 'x', title: 'Mi nota', content: 'Hola\n', pinned: false,
        createdAt: DateTime.utc(2026), updatedAt: DateTime.utc(2026), dirty: false, rev: 0);
    expect(contenidoMarkdown(n), '# Mi nota\n\nHola\n');
  });
}
