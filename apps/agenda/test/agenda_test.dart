import 'package:agenda/main.dart';
import 'package:datos/datos.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pruebas/pruebas.dart';

import 'calendario_test.dart' as calendario;
import 'notas_test.dart' as notas;
import 'recordatorios_test.dart' as recordatorios;

Future<void> todos(Nucleo n) async {
  await calendario.ejemplos(n);
  await recordatorios.ejemplos(n);
  await notas.ejemplos(n);
}

Future<Nucleo> abrir(WidgetTester tester, {double ancho = 1440, double alto = 900, bool oscuro = false}) async {
  pantalla(tester, ancho: ancho, alto: alto, oscuro: oscuro);
  final n = await nucleoDePrueba(tester, tablasAgenda, datos: todos);
  await tester.pumpWidget(envolver(n, const AppAgenda()));
  await asentar(tester);
  return n;
}

/// Sección visible: la que no está apartada por el IndexedStack.
Finder visible(Finder f) => find.descendant(of: find.byType(IndexedStack), matching: f, skipOffstage: true);

void main() {
  setUpAll(() async {
    prepararTiempo();
    if (conCapturas) await cargarFuentes();
  });

  testWidgets('se abre en Calendario y la barra inferior cambia de sección (iPhone)', (tester) async {
    await abrir(tester, ancho: 390, alto: 844);
    expect(visible(find.text('Martes 8 dic')), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Notas'));
    await asentar(tester);
    expect(visible(find.text('Todas las notas')), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Recordatorios'));
    await asentar(tester);
    expect(visible(find.text('Programados')), findsWidgets);
    sinErrores(tester);
    if (conCapturas) await capturar('agenda_390_barra');
  });

  testWidgets('Ctrl+1/2/3 cambian de sección y Ctrl+N crea en la sección visible (Windows)', (tester) async {
    final n = await abrir(tester);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.digit3);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await asentar(tester);
    expect(visible(find.text('Todas las notas')), findsWidgets);
    final antes = (await real(tester, () => n.db.select(n.db.notes).get())).length;
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.keyN);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await asentar(tester);
    expect((await real(tester, () => n.db.select(n.db.notes).get())).length, antes + 1);

    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.digit2);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await asentar(tester);
    expect(visible(find.text('Programados')), findsWidgets);
    sinErrores(tester);
  });

  for (final oscuro in [false, true]) {
    testWidgets('riel de secciones a 1440 px ${oscuro ? 'oscuro' : 'claro'}', (tester) async {
      await abrir(tester, oscuro: oscuro);
      for (final s in ['Recordatorios', 'Notas', 'Calendario']) {
        await tester.tap(find.bySemanticsLabel(s));
        await asentar(tester);
        sinErrores(tester);
        if (conCapturas) await capturar('agenda_1440_${oscuro ? 'oscuro' : 'claro'}_${s.toLowerCase()}');
      }
    });
  }
}
