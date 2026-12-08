import 'package:datos/datos.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:agenda/main.dart';
import 'package:pruebas/pruebas.dart';

Future<void> ejemplos(Nucleo n) async {
  final r = n.notas;
  final personal = await r.crearCarpeta('Personal');
  await r.crearCarpeta('Trabajo');
  final compra = await r.crearNota(
      carpeta: personal,
      titulo: 'Lista de la compra',
      contenido: '- [x] Pan\n- [ ] Leche\n- [ ] Tomates\n- [ ] Café');
  await r.fijar(compra, true);
  await r.crearNota(
    carpeta: personal,
    titulo: 'Ideas para el viaje a Lisboa',
    contenido: '# Lisboa\n## Qué ver\n- Alfama y el **tranvía 28**\n- Belém\n\n> Reservar con tiempo.\n\n'
        'Ver también [[Lista de la compra]] y https://www.visitlisboa.com\n\n```\nvuelo IB3108 10:40\n```',
  );
  await r.crearNota(titulo: 'Receta de lentejas', contenido: '1. Sofrito\n2. Lentejas\n3. 40 minutos a fuego lento');
  final vieja = await r.crearNota(titulo: 'Borrador antiguo', contenido: 'Ya no sirve');
  await r.aPapelera(vieja);
}

Future<Nucleo> abrir(WidgetTester tester, {double ancho = 1440, double alto = 900, bool oscuro = false}) async {
  pantalla(tester, ancho: ancho, alto: alto, oscuro: oscuro);
  final n = await nucleoDePrueba(tester, tablasAgenda, datos: ejemplos);
  await tester.pumpWidget(envolver(n, const AppAgenda(inicial: Seccion.notas)));
  await asentar(tester);
  return n;
}

Future<List<Note>> todas(WidgetTester tester, Nucleo n) => real(tester, () => n.db.select(n.db.notes).get());

Finder get cuerpo => find.byKey(const ValueKey('cuerpo'));
Finder get titulo => find.byKey(const ValueKey('titulo'));

void main() {
  setUpAll(() async {
    prepararTiempo();
    if (conCapturas) await cargarFuentes();
  });

  testWidgets('crear una nota y guardado automático en Markdown', (tester) async {
    final n = await abrir(tester);
    await tester.tap(find.byTooltip('Nueva nota (Ctrl+N)'));
    await asentar(tester);
    await tester.enterText(titulo, 'Reunión');
    await tester.enterText(cuerpo, '- [ ] Preparar **orden del día**');
    await asentar(tester);
    final nota = (await todas(tester, n)).firstWhere((x) => x.title == 'Reunión');
    expect(nota.content, '- [ ] Preparar **orden del día**');
    expect(find.text('Reunión'), findsWidgets, reason: 'aparece en la lista');
  });

  testWidgets('menú "/" inserta un bloque con el teclado', (tester) async {
    final n = await abrir(tester);
    await tester.tap(find.text('Receta de lentejas'));
    await asentar(tester);
    await tester.enterText(cuerpo, 'Notas\n/tít');
    await tester.pump();
    expect(find.text('Título 1'), findsOneWidget);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pump();
    await tester.enterText(cuerpo, '${tester.widget<TextField>(cuerpo).controller!.text}Ingredientes');
    await asentar(tester);
    final nota = (await todas(tester, n)).firstWhere((x) => x.title == 'Receta de lentejas');
    expect(nota.content, 'Notas\n## Ingredientes');
  });

  testWidgets('[[ sugiere notas y el enlace abre la nota', (tester) async {
    await abrir(tester);
    await tester.tap(find.text('Receta de lentejas'));
    await asentar(tester);
    await tester.enterText(cuerpo, 'Ver [[Lis');
    await asentar(tester);
    await tester.tap(find.text('Lista de la compra').last);
    await asentar(tester);
    expect(tester.widget<TextField>(cuerpo).controller!.text, 'Ver [[Lista de la compra]]');
    await tester.tap(find.widgetWithText(ActionChip, 'Lista de la compra'));
    await asentar(tester);
    expect(tester.widget<TextField>(titulo).controller!.text, 'Lista de la compra');
  });

  testWidgets('búsqueda por texto, papelera y recuperar', (tester) async {
    final n = await abrir(tester);
    await tester.enterText(find.widgetWithText(TextField, 'Buscar en título y texto'), 'tranvía');
    await asentar(tester);
    expect(find.text('Ideas para el viaje a Lisboa'), findsOneWidget);
    expect(find.text('Receta de lentejas'), findsNothing);
    await tester.tap(find.byTooltip('Borrar búsqueda'));
    await asentar(tester);

    await tester.tap(find.text('Receta de lentejas'));
    await asentar(tester);
    await tester.tap(find.byTooltip('Eliminar'));
    await asentar(tester);
    expect((await todas(tester, n)).firstWhere((x) => x.title == 'Receta de lentejas').trashedAt, isNotNull);

    await tester.tap(find.text('Papelera'));
    await asentar(tester);
    expect(find.text('Receta de lentejas'), findsOneWidget);
    expect(find.text('Borrador antiguo'), findsOneWidget);
    expect(find.textContaining('Se elimina en'), findsWidgets);
    await tester.tap(find.text('Receta de lentejas'));
    await asentar(tester);
    await tester.tap(find.text('Recuperar'));
    await asentar(tester);
    expect((await todas(tester, n)).firstWhere((x) => x.title == 'Receta de lentejas').trashedAt, isNull);
  });

  testWidgets('una nota nueva que se deja vacía no se guarda', (tester) async {
    final n = await abrir(tester);
    final antes = (await todas(tester, n)).where((x) => x.deletedAt == null).length;
    await tester.tap(find.byTooltip('Nueva nota (Ctrl+N)'));
    await asentar(tester);
    await tester.tap(find.text('Receta de lentejas'));
    await asentar(tester);
    expect((await todas(tester, n)).where((x) => x.deletedAt == null).length, antes);
  });

  for (final oscuro in [false, true]) {
    final modo = oscuro ? 'oscuro' : 'claro';
    for (final (ancho, alto) in [(390.0, 844.0), (1440.0, 900.0)]) {
      testWidgets('pantallas a ${ancho.toInt()} px en $modo sin desbordes', (tester) async {
        await abrir(tester, ancho: ancho, alto: alto, oscuro: oscuro);
        final nombre = '${ancho.toInt()}_$modo';
        sinErrores(tester);
        if (conCapturas) await capturar('notas_${nombre}_1_inicio');
        if (ancho < 600) {
          await tester.tap(find.text('Todas las notas'));
          await asentar(tester);
          sinErrores(tester);
          if (conCapturas) await capturar('notas_${nombre}_2_lista');
        }
        await tester.tap(find.text('Ideas para el viaje a Lisboa'));
        await asentar(tester);
        sinErrores(tester);
        if (conCapturas) await capturar('notas_${nombre}_3_nota');
        final c = tester.widget<TextField>(cuerpo).controller!;
        await tester.enterText(cuerpo, '${c.text}\n/');
        await asentar(tester);
        sinErrores(tester);
        if (conCapturas) await capturar('notas_${nombre}_4_menu');
        await tester.sendKeyEvent(LogicalKeyboardKey.escape);
        await asentar(tester);
      });
    }
  }

  testWidgets('deslizar: a la derecha fija, a la izquierda manda a la papelera con Deshacer', (tester) async {
    final n = await abrir(tester, ancho: 390, alto: 844);
    await tester.tap(find.text('Todas las notas'));
    await asentar(tester);
    Future<Note> nota(String t) async => (await todas(tester, n)).firstWhere((x) => x.title == t);

    await tester.drag(find.text('Receta de lentejas'), const Offset(330, 0));
    await asentar(tester);
    expect((await nota('Receta de lentejas')).pinned, isTrue);

    await tester.drag(find.text('Receta de lentejas'), const Offset(-330, 0));
    await asentar(tester, vueltas: 6);
    expect((await nota('Receta de lentejas')).trashedAt, isNotNull);
    expect(find.text('Receta de lentejas'), findsNothing);
    await tester.tap(find.text('Deshacer'));
    await asentar(tester);
    expect((await nota('Receta de lentejas')).trashedAt, isNull);
    sinErrores(tester);
  });
}
