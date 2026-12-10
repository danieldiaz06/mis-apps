# Agenda

Una app personal en español: **Hoy** (lo del día en un vistazo), **Calendario**, **Recordatorios** y **Notas**. Funciona sin conexión y sincroniza con Supabase cuando hay red (misma cuenta en Windows y en iPhone).

## Descargar

Cada push a `main` compila todo en GitHub Actions y publica la versión **"ultima"** en *Releases*:

- `Agenda-Setup.exe` (instalador de Windows)
- `Agenda.apk` (Android)
- `Agenda.ipa` (iPhone)

**Prueba: también por separado.** Las mismas secciones como tres apps propias, como las de Apple, cada una con su icono y su widget: **Calendario**, **Recordatorios** y **Notas** (`Calendario-Setup.exe` y `Calendario.ipa`, y lo mismo para las otras dos; sin versión de Android). Usan la misma cuenta y los mismos datos que Agenda: puedes probar las dos formas y quedarte con la que más te guste.

## Instalar en Windows

1. Descarga `Agenda-Setup.exe` y ábrelo. Si aparece SmartScreen, pulsa "Más información" → "Ejecutar de todas formas" (el instalador no está firmado).
2. Se instala solo para tu usuario (no pide administrador) y crea Agenda en el menú Inicio; el icono del escritorio es opcional.
3. Para actualizar, abre el `Agenda-Setup.exe` nuevo: sustituye la versión anterior y conserva tus datos.
4. Para desinstalar: Configuración → Aplicaciones → Aplicaciones instaladas → Agenda.
5. Si usabas la versión portable (la carpeta del ZIP), puedes borrar esa carpeta: tus datos no estaban ahí.

## Instalar en Android

1. Descarga `Agenda.apk` en el móvil y ábrelo. Android pedirá permitir «instalar apps de origen desconocido» para tu navegador o gestor de archivos: acéptalo.
2. Para actualizar, instala el `Agenda.apk` nuevo encima: se conservan tus datos (todas las versiones van firmadas con la misma clave).
3. La primera vez, permite las notificaciones. Las alarmas suenan aunque el móvil esté en silencio.

## Instalar en iPhone (con Sideloadly y un Apple ID gratuito)

1. Instala Sideloadly (sideloadly.io) e iTunes de Apple (no la versión de la Microsoft Store) en el PC.
2. Conecta el iPhone por cable y acepta "Confiar en este ordenador".
3. Arrastra el `.ipa` a Sideloadly, escribe tu Apple ID y pulsa *Start*.
4. En el iPhone: Ajustes → General → VPN y gestión de dispositivos → tu Apple ID → *Confiar*.
5. En iOS 16 o posterior, activa Ajustes → Privacidad y seguridad → *Modo de desarrollador* y reinicia.

Con un Apple ID gratuito la app caduca a los **7 días**: vuelve a pasarla con Sideloadly (los datos se conservan).

## Primer uso

Abre la app, pulsa "Crear una cuenta" y escribe tu email y una contraseña (mínimo 6 caracteres). Confirma el email con el enlace que te llega y entra con "Entrar". Usa la misma cuenta en Windows y en iPhone; una vez dentro, funciona también sin conexión.

## Atajos (Windows)

Ctrl+1 Hoy · Ctrl+2 Calendario · Ctrl+3 Recordatorios · Ctrl+4 Notas · Ctrl+N nuevo · Ctrl+F buscar · Esc cerrar.

## Alarmas

En un recordatorio con hora o un evento con aviso, activa **"Sonar como alarma"**. En iPhone con iOS 26 suena como una alarma del Reloj aunque esté en silencio; en Windows la notificación se queda en pantalla y repite el sonido hasta pulsar "Parar".

### Avisos en el PC

En Windows, **Calendario** avisa de los eventos y también de los recordatorios. Arranca con Windows oculto junto al reloj (icono de Calendario en la bandeja) y, al cerrar su ventana, sigue ahí avisando; así llegan también los que creas en el iPhone. Para abrirlo, haz clic en el icono; para cerrarlo del todo, clic derecho › *Salir*. Los recordatorios se quedan en pantalla hasta que los cierras, y las alarmas además suenan sin parar.

## Calendarios suscritos (.ics)

Para ver en tu calendario los de otros sitios (Canvas, Google, Outlook, iCloud…): **Calendarios › Suscribirse a un calendario…**, pega el enlace `.ics` (o `webcal://`), ponle nombre y color.

- Se actualiza solo **cada hora** en el servidor, aunque no tengas ninguna app abierta, y llega a Windows, al iPhone y al widget. Con el botón ↻ junto al calendario se actualiza al momento.
- Sus eventos se abren para leerlos (con sus notas y enlaces), pero **no se editan ni se mueven**: cambian en su origen. Tampoco se pueden crear eventos dentro.
- Para quitarlo, la papelera junto al calendario (no pasa por «Eliminados recientemente»: vuelve con el mismo enlace).
- En Canvas el enlace está en *Calendario › Feed de calendario*.

## Usar la agenda desde Claude (u otra IA)

La agenda tiene un conector MCP: tu asistente puede ver y cambiar eventos, recordatorios y notas cuando se lo pides («apúntame el dentista el jueves a las 17:30», «¿qué tengo la semana que viene?»).

1. En la app, pulsa el icono del robot (abajo en la barra lateral, junto a sincronizar) › **Crear enlace** › **Copiar enlace**. El enlace solo se muestra una vez.
2. En Claude, en el PC (app de escritorio o claude.ai): **Ajustes › Conectores › Añadir conector personalizado**, pega el enlace y guarda.
3. Listo: el conector queda en tu cuenta de Claude y funciona también en la app de Claude del iPhone (actívalo en el chat con el botón de herramientas si no aparece). También puedes añadirlo desde el iPhone: Claude › Ajustes › Conectores › «+». (La sección «En este dispositivo › Calendario» de Claude es para el Calendario de Apple, no para Agenda.)

Puede hacer lo mismo que la app: repeticiones de un solo día o de la serie, días concretos y anuales, papelera (ver y restaurar), calendarios, listas y carpetas, notas con formato e imágenes, y ve los festivos y días importantes.

Quien tenga el enlace puede cambiar tu agenda: no lo compartas. Desde la misma ventana de la app ves cuándo se usó cada enlace y puedes desactivarlo.

## Desarrollo

- Flutter estable, Riverpod, go_router, Drift, Supabase, flutter_local_notifications.
- `flutter analyze` y `flutter test` desde `apps/agenda` y los paquetes; capturas con `CAPTURAS=1 flutter test --update-goldens`.
- Test de RLS: `supabase start` y `supabase test db`.
- Estado y decisiones: `PROGRESO.md`, `DECISIONES.md`, `PENDIENTE.md`.
