# Mis apps

Tres apps personales en español que comparten cuenta, diseño y datos sincronizados: **Notas**, **Recordatorios** y **Calendario**. Funcionan sin conexión y sincronizan con Supabase cuando hay red.

## Descargar

Cada push a `main` compila todo en GitHub Actions y publica la versión **"ultima"** en *Releases*:

- `Notas-Windows.zip`, `Recordatorios-Windows.zip`, `Calendario-Windows.zip`
- `Notas.ipa`, `Recordatorios.ipa`, `Calendario.ipa`

## Instalar en Windows

1. Descarga el ZIP de la app y descomprímelo en una carpeta fija (por ejemplo `Documentos\Apps\Notas`).
2. Abre el `.exe` de dentro. Si aparece SmartScreen, pulsa "Más información" → "Ejecutar de todas formas" (la app no está firmada).
3. Opcional: clic derecho en el `.exe` → "Anclar a Inicio".

## Instalar en iPhone (con Sideloadly y un Apple ID gratuito)

1. Instala Sideloadly (sideloadly.io) e iTunes de Apple (no la versión de la Microsoft Store) en el PC.
2. Conecta el iPhone por cable y acepta "Confiar en este ordenador".
3. Arrastra el `.ipa` a Sideloadly, escribe tu Apple ID y pulsa *Start*.
4. En el iPhone: Ajustes → General → VPN y gestión de dispositivos → tu Apple ID → *Confiar*.
5. En iOS 16 o posterior, activa Ajustes → Privacidad y seguridad → *Modo de desarrollador* y reinicia.

Con un Apple ID gratuito las apps caducan a los **7 días** y como máximo puede haber 3 instaladas a la vez: vuelve a pasarlas con Sideloadly (los datos se conservan).

## Primer uso

Abre cualquiera de las apps, pulsa "Crear una cuenta" y escribe tu email y una contraseña (mínimo 6 caracteres). Confirma el email con el enlace que te llega y entra con "Entrar". Las tres apps usan la misma cuenta y, una vez dentro, funcionan también sin conexión.

## Desarrollo

- Flutter estable, Riverpod, go_router, Drift, Supabase, flutter_local_notifications.
- `flutter analyze` y `flutter test` desde la raíz de cada app; capturas con `CAPTURAS=1 flutter test --update-goldens`.
- Test de RLS: `supabase start` y `supabase test db`.
- Estado y decisiones: `PROGRESO.md`, `DECISIONES.md`, `PENDIENTE.md`.
