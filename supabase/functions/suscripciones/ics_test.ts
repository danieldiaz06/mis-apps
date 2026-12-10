// deno test supabase/functions/suscripciones/
import { aFilas, aUtc, diasDeRepeticion, leerCalendario, leerRegla, reglaDeApp } from "./ics.ts";

function igual(a: unknown, b: unknown) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`esperaba ${y}\n     y es ${x}`);
}

const ICS = [
  "BEGIN:VCALENDAR",
  "X-WR-CALNAME:Campus",
  "BEGIN:VEVENT",
  "UID:entrega-1",
  "SUMMARY:(25) - PRUEBA\\, GINCANA [SERVICIOS DE RED E INTERNE",
  " T]",
  "DTSTART;VALUE=DATE;VALUE=DATE:20261110",
  "DESCRIPTION:Súbelo\\na la plataforma.",
  "URL;VALUE=URI:https://campus.ejemplo.es/calendar#assignment_1",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:clase",
  "SUMMARY:Clase",
  "DTSTART;TZID=Europe/Madrid:20261005T083000",
  "DTEND;TZID=Europe/Madrid:20261005T143000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T230000Z",
  "EXDATE;TZID=Europe/Madrid:20261012T083000",
  "BEGIN:VALARM",
  "TRIGGER:-PT10M",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:clase",
  "RECURRENCE-ID;TZID=Europe/Madrid:20261014T083000",
  "SUMMARY:Clase movida",
  "DTSTART;TZID=Europe/Madrid:20261014T100000",
  "DTEND;TZID=Europe/Madrid:20261014T120000",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:quincenal",
  "SUMMARY:Cada dos semanas",
  "DTSTART:20261201T090000Z",
  "DURATION:PT1H",
  "RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:viaje",
  "SUMMARY:Viaje",
  "DTSTART;VALUE=DATE:20261220",
  "DTEND;VALUE=DATE:20261223",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:cancelado",
  "STATUS:CANCELLED",
  "SUMMARY:No sale",
  "DTSTART:20261201T090000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const opciones = { calendarId: "cal", userId: "u", color: 2, hoy: "2026-12-10" };

Deno.test("lee el calendario: nombre, líneas dobladas, escapes y URL en las notas", () => {
  const c = leerCalendario(ICS);
  igual(c.nombre, "Campus");
  igual(c.eventos.length, 6);
  igual(c.eventos[0].titulo, "(25) - PRUEBA, GINCANA [SERVICIOS DE RED E INTERNET]");
  igual(c.eventos[0].notas, "Súbelo\na la plataforma.\n\nhttps://campus.ejemplo.es/calendar#assignment_1");
});

Deno.test("no acepta lo que no es un .ics", () => {
  let fallo = false;
  try {
    leerCalendario("<html>login</html>");
  } catch {
    fallo = true;
  }
  igual(fallo, true);
});

Deno.test("convierte a filas de events", async () => {
  const filas = await aFilas(leerCalendario(ICS), opciones);
  const de = (t: string) => filas.filter((f) => f.title === t);
  // todo el día: DTEND no se incluye
  igual([de("Viaje")[0].start_date, de("Viaje")[0].end_date], ["2026-12-20", "2026-12-22"]);
  igual(de("(25) - PRUEBA, GINCANA [SERVICIOS DE RED E INTERNET]")[0].end_date, "2026-11-10");
  // serie que entiende la app, con su fin y las excepciones (EXDATE y la repetición movida)
  const clase = de("Clase")[0];
  igual([clase.repeat, clase.repeat_until, clase.excluded_dates], ["weekly:1,3", "2026-12-30", "2026-10-12,2026-10-14"]);
  igual([clase.start_at, clase.end_at], ["2026-10-05T06:30:00.000Z", "2026-10-05T12:30:00.000Z"]);
  igual(de("Clase movida")[0].start_at, "2026-10-14T08:00:00.000Z");
  // cada dos semanas: la app no lo sabe repetir, se despliega
  igual(de("Cada dos semanas").map((f) => f.start_at), [
    "2026-12-01T09:00:00.000Z", "2026-12-15T09:00:00.000Z", "2026-12-29T09:00:00.000Z",
  ]);
  igual(de("No sale").length, 0);
  // ids estables y distintos
  igual(new Set(filas.map((f) => f.id)).size, filas.length);
  const otra = await aFilas(leerCalendario(ICS), opciones);
  igual(otra.map((f) => f.id), filas.map((f) => f.id));
  igual(filas.every((f) => f.color === 2 && f.calendar_id === "cal"), true);
});

Deno.test("repeticiones: n-ésimo día del mes, COUNT y días que no existen", () => {
  igual(diasDeRepeticion("2026-12-08", leerRegla("FREQ=MONTHLY;BYDAY=2TU;COUNT=3")!, "2030-01-01"),
    ["2026-12-08", "2027-01-12", "2027-02-09"]);
  igual(diasDeRepeticion("2027-01-31", leerRegla("FREQ=MONTHLY;COUNT=3")!, "2030-01-01"),
    ["2027-01-31", "2027-03-31", "2027-05-31"]);
  igual(diasDeRepeticion("2026-12-07", leerRegla("FREQ=DAILY;UNTIL=20261209")!, "2030-01-01"),
    ["2026-12-07", "2026-12-08", "2026-12-09"]);
});

Deno.test("qué reglas guarda la app tal cual", () => {
  igual(reglaDeApp(leerRegla("FREQ=WEEKLY")!, "2026-12-07"), "weekly");
  igual(reglaDeApp(leerRegla("FREQ=WEEKLY;BYDAY=MO,WE")!, "2026-12-07"), "weekly:1,3");
  igual(reglaDeApp(leerRegla("FREQ=WEEKLY;BYDAY=TU")!, "2026-12-07"), null); // empieza otro día
  igual(reglaDeApp(leerRegla("FREQ=WEEKLY;INTERVAL=2")!, "2026-12-07"), null);
  igual(reglaDeApp(leerRegla("FREQ=YEARLY")!, "2026-12-07"), "yearly");
});

Deno.test("zonas horarias y cambio de hora", () => {
  igual(new Date(aUtc("2026-07-01", 10, 0, 0, "Europe/Madrid")).toISOString(), "2026-07-01T08:00:00.000Z");
  igual(new Date(aUtc("2026-01-15", 10, 0, 0, "Europe/Madrid")).toISOString(), "2026-01-15T09:00:00.000Z");
  igual(new Date(aUtc("2026-01-15", 10, 0, 0, "America/New_York")).toISOString(), "2026-01-15T15:00:00.000Z");
});
