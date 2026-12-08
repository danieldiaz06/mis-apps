# Agenda

Una app personal en español: **Hoy** (lo del día en un vistazo), **Calendario**, **Recordatorios** y **Notas**. Funciona sin conexión y sincroniza con Supabase cuando hay red (misma cuenta en Windows y en iPhone).

## Descargar

Cada push a `main` compila todo en GitHub Actions y publica la versión **"ultima"** en *Releases*:

- `Agenda-Windows.zip` (Windows)
- `Agenda.ipa` (iPhone)

## Instalar en Windows

1. Descarga `Agenda-Windows.zip` y descomprímelo en una carpeta fija (por ejemplo `Documentos\Apps\Agenda`).
2. Abre el `.exe` de dentro. Si aparece SmartScreen, pulsa "Más información" → "Ejecutar de todas formas" (la app no está firmada).
3. Opcional: clic derecho en el `.exe` → "Anclar a Inicio".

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

## Desarrollo

- Flutter estable, Riverpod, go_router, Drift, Supabase, flutter_local_notifications.
- `flutter analyze` y `flutter test` desde `apps/agenda` y los paquetes; capturas con `CAPTURAS=1 flutter test --update-goldens`.
- Test de RLS: `supabase start` y `supabase test db`.
- Estado y decisiones: `PROGRESO.md`, `DECISIONES.md`, `PENDIENTE.md`.
