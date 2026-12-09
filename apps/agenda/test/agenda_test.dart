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

  Future<void> ctrl(WidgetTester tester, LogicalKeyboardKey k) async {
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(k);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await asentar(tester);
  }

  testWidgets('se abre en Hoy con eventos, recordatorios y notas fijadas del día', (tester) async {
    await abrir(tester);
    expect(visible(find.text('Martes, 8 de diciembre de 2026')), findsOneWidget);
    expect(visible(find.text('Reunión de equipo')), findsOneWidget, reason: 'evento de hoy');
    expect(visible(find.text('Dentista')), findsNothing, reason: 'es el jueves');
    expect(visible(find.text('Comprar pan')), findsWidgets, reason: 'recordatorio de hoy');
    expect(visible(find.textContaining('Enviar el informe')), findsOneWidget, reason: 'vencido ayer');
    expect(visible(find.text('Llamar al dentista')), findsNothing, reason: 'es pasado mañana');
    expect(visible(find.text('Lista de la compra')), findsOneWidget, reason: 'nota fijada');
    sinErrores(tester);
  });

  testWidgets('añadir desde Hoy crea un recordatorio para hoy', (tester) async {
    final n = await abrir(tester);
    await ctrl(tester, LogicalKeyboardKey.keyN);
    await tester.enterText(find.byKey(const ValueKey('alta-hoy')), 'Llamar a Ana 19:00');
    await tester.pump();
    expect(find.textContaining('Se añadirá: Hoy, 19:00'), findsOneWidget);
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await asentar(tester);
    final r = (await real(tester, () => n.recordatorios.todos().first)).firstWhere((x) => x.title == 'Llamar a Ana');
    expect(r.dueAt, Fecha(2026, 12, 8).aLas(19, 0));
    expect(visible(find.text('Llamar a Ana')), findsOneWidget);
  });

  testWidgets('tocar una nota fijada en Hoy la abre en Notas', (tester) async {
    await abrir(tester);
    await tester.tap(visible(find.text('Lista de la compra')));
    await asentar(tester);
    final titulo = tester.widget<TextField>(visible(find.byKey(const ValueKey('titulo'))));
    expect(titulo.controller!.text, 'Lista de la compra');
  });

  testWidgets('la barra inferior cambia de sección (iPhone)', (tester) async {
    await abrir(tester, ancho: 390, alto: 844);
    await tester.tap(find.bySemanticsLabel('Calendario'));
    await asentar(tester);
    expect(visible(find.text('Martes – 8 dic 2026')), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Notas'));
    await asentar(tester);
    expect(visible(find.text('Todas las notas')), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Recordatorios'));
    await asentar(tester);
    expect(visible(find.text('Programados')), findsWidgets);
    sinErrores(tester);
  });

  testWidgets('Ctrl+1/2/3/4 cambian de sección y Ctrl+N crea en la sección visible (Windows)', (tester) async {
    final n = await abrir(tester);
    await ctrl(tester, LogicalKeyboardKey.digit4);
    expect(visible(find.text('Todas las notas')), findsWidgets);
    final antes = (await real(tester, () => n.db.select(n.db.notes).get())).length;
    await ctrl(tester, LogicalKeyboardKey.keyN);
    expect((await real(tester, () => n.db.select(n.db.notes).get())).length, antes + 1);
    await ctrl(tester, LogicalKeyboardKey.digit3);
    expect(visible(find.text('Programados')), findsWidgets);
    await ctrl(tester, LogicalKeyboardKey.digit2);
    expect(visible(find.text('Semana')), findsWidgets);
    sinErrores(tester);
  });

  for (final oscuro in [false, true]) {
    final modo = oscuro ? 'oscuro' : 'claro';
    for (final (ancho, alto) in [(390.0, 844.0), (1440.0, 900.0)]) {
      testWidgets('Hoy y secciones a ${ancho.toInt()} px en $modo sin desbordes', (tester) async {
        await abrir(tester, ancho: ancho, alto: alto, oscuro: oscuro);
        sinErrores(tester);
        if (conCapturas) await capturar('agenda_${ancho.toInt()}_${modo}_hoy');
        for (final s in ['Calendario', 'Recordatorios', 'Notas']) {
          await tester.tap(find.bySemanticsLabel(s));
          await asentar(tester);
          sinErrores(tester);
          if (conCapturas && ancho > 600) await capturar('agenda_${ancho.toInt()}_${modo}_${s.toLowerCase()}');
        }
      });
    }
  }

  testWidgets('la apariencia se puede fijar en Claro u Oscuro', (tester) async {
    await abrir(tester, ancho: 390, alto: 844);
    Brightness brillo() => Theme.of(tester.element(find.byKey(const ValueKey('tema')))).brightness;
    expect(brillo(), Brightness.light, reason: 'el sistema de prueba está en claro');
    await tester.tap(find.byKey(const ValueKey('tema')));
    await asentar(tester);
    await tester.tap(find.text('Oscuro'));
    await asentar(tester);
    expect(brillo(), Brightness.dark);
    await tester.tap(find.byKey(const ValueKey('tema')));
    await asentar(tester);
    await tester.tap(find.text('Claro'));
    await asentar(tester);
    expect(brillo(), Brightness.light);
    sinErrores(tester);
  });
}
