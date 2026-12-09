// Pruebas de las herramientas con una base de datos en memoria que imita
// lo que hacen Postgres (valores por defecto, trigger de updated_at, CHECK de eventos)
// y la parte de supabase-js que se usa.
// Ejecutar: deno test supabase/functions/asistente/

import { assert, assertEquals, assertMatch, assertRejects } from "jsr:@std/assert@1";
import { Agenda, ErrorUso, HERRAMIENTAS, textoPlano } from "./herramientas.ts";
import { aUtc, local, ocurrenciasEnRango, sumarMeses } from "./tiempo.ts";

type Fila = Record<string, unknown>;

const DEFECTOS: Record<string, Fila> = {
  events: {
    calendar_id: null, title: "", location: "", notes: "", color: 0, all_day: false, start_at: null, end_at: null,
    start_date: null, end_date: null, repeat: "none", alert_minutes: null, alarm: false,
    excluded_dates: "", repeat_until: null, trashed_at: null,
  },
  reminders: {
    list_id: null, parent_id: null, title: "", notes: "", priority: 0, due_date: null, due_at: null,
    repeat: "none", completed_at: null, sort_order: 0, alarm: false, trashed_at: null,
  },
  reminder_lists: { name: "", color: 0, sort_order: 0 },
  notes: { folder_id: null, title: "", content: "", pinned: false, trashed_at: null },
  folders: { name: "" },
  calendars: { name: "", color: 0, sort_order: 0 },
};

class Consulta {
  private op: "select" | "insert" | "update" = "select";
  private filtros: ((f: Fila) => boolean)[] = [];
  private datos?: Fila;
  private lim = Infinity;
  private devolver = false;
  constructor(private bd: BdFalsa, private t: string) {}
  select(_c?: string) { if (this.op !== "select") this.devolver = true; return this; }
  not(k: string, op: string, v: unknown) {
    if (op !== "is" || v !== null) throw new Error("not() solo admite is null en la prueba");
    this.filtros.push((f) => (f[k] ?? null) !== null);
    return this;
  }
  neq(k: string, v: unknown) { this.filtros.push((f) => f[k] !== v); return this; }
  gte(k: string, v: string) { this.filtros.push((f) => f[k] !== null && String(f[k]) >= v); return this; }
  insert(f: Fila) { this.op = "insert"; this.datos = f; return this; }
  update(c: Fila) { this.op = "update"; this.datos = c; return this; }
  eq(k: string, v: unknown) { this.filtros.push((f) => f[k] === v); return this; }
  is(k: string, v: unknown) { this.filtros.push((f) => (f[k] ?? null) === v); return this; }
  limit(n: number) { this.lim = n; return this; }
  then<A, B>(ok: (r: { data: unknown; error: null | { message: string } }) => A, ko?: (e: unknown) => B) {
    return Promise.resolve().then(() => this.ejecutar()).then(ok, ko);
  }
  private ejecutar() {
    const tabla = (this.bd.tablas[this.t] ??= []);
    const ahora = new Date(Date.now() + this.bd.reloj++).toISOString();
    if (this.op === "insert") {
      const f = { ...DEFECTOS[this.t], deleted_at: null, ...this.datos, created_at: ahora, updated_at: ahora };
      this.bd.comprobar(this.t, f);
      tabla.push(f);
      return { data: null, error: null };
    }
    const filas = tabla.filter((f) => this.filtros.every((p) => p(f)));
    if (this.op === "update") {
      for (const f of filas) {
        const nueva = { ...f, ...this.datos, updated_at: ahora, user_id: f.user_id, created_at: f.created_at };
        this.bd.comprobar(this.t, nueva);
        Object.assign(f, nueva);
      }
      return { data: this.devolver ? filas.map((f) => ({ id: f.id })) : null, error: null };
    }
    return { data: filas.slice(0, this.lim).map((f) => ({ ...f })), error: null };
  }
}

class BdFalsa {
  tablas: Record<string, Fila[]> = {};
  reloj = 0;
  from(t: string) { return new Consulta(this, t); }
  comprobar(t: string, f: Fila) {
    if (t === "events") {
      const ok = f.all_day
        ? f.start_date && f.end_date && !f.start_at && !f.end_at
        : f.start_at && f.end_at && !f.start_date && !f.end_date;
      if (!ok) throw new Error("violates check constraint events_check");
    }
    if (t === "reminders" && f.due_date && f.due_at) throw new Error("violates check constraint reminders_check");
  }
}

const YO = "11111111-1111-1111-1111-111111111111";
const OTRO = "22222222-2222-2222-2222-222222222222";

function preparar() {
  const bd = new BdFalsa();
  return { bd, ag: new Agenda(bd, YO), otro: new Agenda(bd, OTRO) };
}

// deno-lint-ignore no-explicit-any
type Cualquiera = any;

Deno.test("tiempo: Madrid en invierno, verano y vuelta", () => {
  assertEquals(aUtc("2026-12-09T10:00"), "2026-12-09T09:00:00.000Z");
  assertEquals(aUtc("2026-07-01T10:00"), "2026-07-01T08:00:00.000Z");
  assertEquals(aUtc("2026-07-01T10:00Z"), "2026-07-01T10:00:00.000Z");
  assertEquals(local("2026-12-09T23:30:00Z"), "2026-12-10T00:30");
  assertEquals(local(aUtc("2026-03-29T12:15")), "2026-03-29T12:15");
  assertEquals(sumarMeses("2026-01-31", 1, 31), "2026-02-28");
  assertEquals(sumarMeses("2026-01-31", 2, 31), "2026-03-31");
  assertEquals(ocurrenciasEnRango("2026-12-01", "weekly", "2026-12-07", "2026-12-20"), ["2026-12-08", "2026-12-15"]);
  assertEquals(ocurrenciasEnRango("2026-01-31", "monthly", "2026-04-01", "2026-04-30"), ["2026-04-30"]);
});

Deno.test("las herramientas declaran nombre, descripción y esquema", () => {
  assertEquals(new Set(HERRAMIENTAS.map((h) => h.name)).size, HERRAMIENTAS.length);
  for (const h of HERRAMIENTAS) {
    assert(h.description.length > 20, h.name);
    assertEquals(h.inputSchema.type, "object");
  }
});

Deno.test("evento con hora: dura 1 h por defecto, se ve en la agenda y se mueve conservando la duración", async () => {
  const { ag } = preparar();
  const c: Cualquiera = await ag.ejecutar("crear_evento", { titulo: "Dentista", inicio: "2026-12-10T17:30", lugar: "Centro" });
  assertEquals(c.creado.inicio, "2026-12-10T17:30");
  assertEquals(c.creado.fin, "2026-12-10T18:30");
  const v: Cualquiera = await ag.ejecutar("ver_agenda", { desde: "2026-12-08", hasta: "2026-12-14" });
  const dia = v.dias.find((d: Cualquiera) => d.fecha === "2026-12-10");
  assertEquals(dia.dia, "jueves");
  assertEquals(dia.eventos[0].titulo, "Dentista");
  const e: Cualquiera = await ag.ejecutar("editar_evento", { id: c.creado.id, inicio: "2026-12-11T09:00" });
  assertEquals([e.actualizado.inicio, e.actualizado.fin], ["2026-12-11T09:00", "2026-12-11T10:00"]);
  assertEquals(e.actualizado.lugar, "Centro");
});

Deno.test("evento de todo el día y repetido semanal", async () => {
  const { ag } = preparar();
  await ag.ejecutar("crear_evento", { titulo: "Vacaciones", inicio: "2026-12-24", fin: "2026-12-26", todo_el_dia: true });
  await ag.ejecutar("crear_evento", { titulo: "Pádel", inicio: "2026-12-01T19:00", fin: "2026-12-01T20:30", repetir: "semanal", color: "verde" });
  const v: Cualquiera = await ag.ejecutar("ver_agenda", { desde: "2026-12-20", hasta: "2026-12-31" });
  const eventos = v.dias.flatMap((d: Cualquiera) => (d.eventos ?? []).map((e: Cualquiera) => `${e.titulo}@${e.inicio}`));
  assertEquals(eventos, ["Pádel@2026-12-22T19:00", "Vacaciones@2026-12-24", "Pádel@2026-12-29T19:00"]);
});

Deno.test("cambiar un evento a todo el día y luego borrarlo", async () => {
  const { ag } = preparar();
  const c: Cualquiera = await ag.ejecutar("crear_evento", { titulo: "Feria", inicio: "2026-12-12T10:00" });
  const e: Cualquiera = await ag.ejecutar("editar_evento", { id: c.creado.id, todo_el_dia: true });
  assertEquals([e.actualizado.todo_el_dia, e.actualizado.inicio, e.actualizado.fin], [true, "2026-12-12", "2026-12-12"]);
  await ag.ejecutar("borrar_evento", { id: c.creado.id });
  const v: Cualquiera = await ag.ejecutar("ver_agenda", { desde: "2026-12-12", hasta: "2026-12-12" });
  assertEquals(v.dias, []);
});

Deno.test("recordatorios: lista por nombre, hora, subtareas, completar y borrar", async () => {
  const { ag, bd } = preparar();
  await ag.ejecutar("crear_lista", { nombre: "Compras", color: "naranja" });
  const r: Cualquiera = await ag.ejecutar("crear_recordatorio", {
    titulo: "Comprar regalo", lista: "compras", fecha: "2026-12-20T18:00", prioridad: "alta",
  });
  assertEquals([r.creado.lista, r.creado.fecha, r.creado.prioridad], ["Compras", "2026-12-20T18:00", "alta"]);
  assertEquals(bd.tablas.reminders[0].due_at, "2026-12-20T17:00:00.000Z");
  await ag.ejecutar("crear_recordatorio", { titulo: "Envolver", padre: r.creado.id });
  const lista: Cualquiera = await ag.ejecutar("ver_recordatorios", {});
  assertEquals(lista.recordatorios.length, 1);
  assertEquals(lista.recordatorios[0].subtareas[0].titulo, "Envolver");
  assertEquals(lista.recordatorios[0].subtareas[0].lista, "Compras");

  await ag.ejecutar("editar_recordatorio", { id: r.creado.id, completado: true });
  assert(bd.tablas.reminders.every((x) => x.completed_at), "también las subtareas");
  await ag.ejecutar("borrar_recordatorio", { id: r.creado.id });
  assert(bd.tablas.reminders.every((x) => x.trashed_at && !x.deleted_at), "a la papelera, no borrado definitivo");
  await assertRejects(() => ag.ejecutar("crear_recordatorio", { titulo: "X", lista: "Trabajo" }), ErrorUso, "Existen: Compras");
});

Deno.test("un recordatorio que se repite pasa a la siguiente fecha al completarlo", async () => {
  const { ag } = preparar();
  const r: Cualquiera = await ag.ejecutar("crear_recordatorio", { titulo: "Pagar alquiler", fecha: "2026-01-31", repetir: "mensual" });
  const e: Cualquiera = await ag.ejecutar("editar_recordatorio", { id: r.creado.id, completado: true });
  assertEquals(e.actualizado.fecha, "2026-02-28");
  assertEquals(e.actualizado.completado, undefined);
  const q: Cualquiera = await ag.ejecutar("editar_recordatorio", { id: r.creado.id, fecha: "" });
  assertEquals(q.actualizado.fecha, undefined);
});

Deno.test("la agenda muestra los recordatorios vencidos si incluye hoy", async () => {
  const { ag } = preparar();
  await ag.ejecutar("crear_recordatorio", { titulo: "Llamar al banco", fecha: "2020-01-01" });
  const v: Cualquiera = await ag.ejecutar("ver_agenda", {});
  assertEquals(v.recordatorios_vencidos[0].titulo, "Llamar al banco");
  assertMatch(v.hoy, /^[a-záéíóúñ]+ \d{4}-\d{2}-\d{2}$/);
});

Deno.test("notas: crear, añadir al final, fijar, buscar sin tildes y mandar a la papelera", async () => {
  const { ag } = preparar();
  const n: Cualquiera = await ag.ejecutar("crear_nota", { titulo: "Ideas de regalo", contenido: "- Libro" });
  await ag.ejecutar("editar_nota", { id: n.creada.id, anadir: "- Bufanda", fijada: true });
  const l: Cualquiera = await ag.ejecutar("leer_nota", { id: n.creada.id });
  assertEquals(l.contenido, "- Libro\n- Bufanda");
  assertEquals(l.fijada, true);
  const b: Cualquiera = await ag.ejecutar("buscar", { texto: "REGALO" });
  assertEquals(b.notas.length, 1);
  const b2: Cualquiera = await ag.ejecutar("buscar", { texto: "bufanda" });
  assertEquals(b2.notas[0].id, n.creada.id);
  await ag.ejecutar("borrar_nota", { id: n.creada.id });
  await assertRejects(() => ag.ejecutar("leer_nota", { id: n.creada.id }), ErrorUso, "papelera");
  const v: Cualquiera = await ag.ejecutar("ver_notas", {});
  assertEquals(v.notas, []);
});

Deno.test("cada usuario solo ve y toca lo suyo", async () => {
  const { ag, otro } = preparar();
  const c: Cualquiera = await ag.ejecutar("crear_evento", { titulo: "Privado", inicio: "2026-12-10T10:00" });
  const n: Cualquiera = await ag.ejecutar("crear_nota", { titulo: "Secreta" });
  const v: Cualquiera = await otro.ejecutar("ver_agenda", { desde: "2026-12-10", hasta: "2026-12-10" });
  assertEquals(v.dias, []);
  assertEquals(((await otro.ejecutar("buscar", { texto: "secreta" })) as Cualquiera).notas, []);
  await assertRejects(() => otro.ejecutar("borrar_evento", { id: c.creado.id }), ErrorUso, "No existe");
  await assertRejects(() => otro.ejecutar("editar_nota", { id: n.creada.id, titulo: "x" }), ErrorUso, "No existe");
});

Deno.test("los datos no válidos dan un error claro", async () => {
  const { ag } = preparar();
  await assertRejects(() => ag.ejecutar("crear_evento", { titulo: "X", inicio: "mañana" }), ErrorUso, "AAAA-MM-DD");
  await assertRejects(() => ag.ejecutar("crear_evento", { titulo: "X", inicio: "2026-12-10T10:00", fin: "2026-12-10T09:00" }), ErrorUso, "posterior");
  await assertRejects(() => ag.ejecutar("crear_evento", { titulo: "X", inicio: "2026-12-10T10:00", color: "fucsia" }), ErrorUso, "color");
  await assertRejects(() => ag.ejecutar("crear_evento", { titulo: "", inicio: "2026-12-10T10:00" }), ErrorUso);
  await assertRejects(() => ag.ejecutar("ver_agenda", { desde: "2026-01-01", hasta: "2026-12-31" }), ErrorUso, "92");
  await assertRejects(() => ag.ejecutar("editar_evento", { id: "no-es-un-id" }), ErrorUso, "no válido");
});

Deno.test("calendarios: crear, poner un evento en uno (toma su color) y sacarlo", async () => {
  const { ag, otro } = preparar();
  await ag.ejecutar("crear_calendario", { nombre: "Universidad", color: "morado" });
  await assertRejects(() => ag.ejecutar("crear_calendario", { nombre: "universidad" }), ErrorUso, "Ya hay");
  const v: Cualquiera = await ag.ejecutar("ver_calendarios", {});
  assertEquals(v.calendarios.map((c: Cualquiera) => [c.nombre, c.color]), [["Universidad", "morado"]]);
  const c: Cualquiera = await ag.ejecutar("crear_evento", {
    titulo: "Examen de Cálculo", inicio: "2026-12-15T09:00", calendario: "universidad", color: "rojo",
  });
  assertEquals([c.creado.calendario, c.creado.color], ["Universidad", "morado"]);
  const g: Cualquiera = await ag.ejecutar("ver_agenda", { desde: "2026-12-15", hasta: "2026-12-15" });
  assertEquals(g.dias[0].eventos[0].calendario, "Universidad");
  const e: Cualquiera = await ag.ejecutar("editar_evento", { id: c.creado.id, calendario: "" });
  assertEquals(e.actualizado.calendario, undefined);
  await assertRejects(() => ag.ejecutar("crear_evento", { titulo: "X", inicio: "2026-12-15", calendario: "OJE" }), ErrorUso, "Existen: Universidad");
  assertEquals(((await otro.ejecutar("ver_calendarios", {})) as Cualquiera).calendarios, []);
});

Deno.test("datos del widget: mismo formato que la app, solo del usuario y de los próximos 14 días", async () => {
  const { ag, otro } = preparar();
  const ahora = Date.parse("2026-12-08T20:00:00Z");
  await ag.ejecutar("crear_evento", { titulo: "Clase", inicio: "2026-12-09T08:30", fin: "2026-12-09T14:30", color: "rojo" });
  await ag.ejecutar("crear_evento", { titulo: "Festivo", inicio: "2026-12-08", fin: "2026-12-08", todo_el_dia: true });
  await ag.ejecutar("crear_evento", { titulo: "Pádel", inicio: "2026-12-01T19:00", repetir: "semanal", color: "verde" });
  await ag.ejecutar("crear_evento", { titulo: "Lejos", inicio: "2027-02-01T10:00" });
  await ag.ejecutar("crear_recordatorio", { titulo: "Pan", fecha: "2026-12-09T18:00" });
  await ag.ejecutar("crear_recordatorio", { titulo: "Vencido", fecha: "2026-12-01" });
  await otro.ejecutar("crear_evento", { titulo: "De otro", inicio: "2026-12-09T10:00" });

  const r: Cualquiera = await ag.datosWidget(14, ahora);
  assertEquals(r.v, 1);
  const por = (t: string) => r.items.filter((i: Cualquiera) => i.t === t);
  assertEquals(por("Clase"), [{
    k: "e", t: "Clase", dia: "2026-12-09", ult: "2026-12-09",
    ini: Date.parse("2026-12-09T07:30:00Z"), fin: Date.parse("2026-12-09T13:30:00Z"), col: "#FF453A",
  }]);
  assertEquals(por("Festivo")[0].ini, null);
  assertEquals(por("Pádel").map((i: Cualquiera) => i.dia), ["2026-12-08", "2026-12-15"]);
  assertEquals(por("Pádel")[0].col, "#30D158");
  assertEquals(por("Lejos"), []);
  assertEquals(por("De otro"), []);
  assertEquals(por("Pan")[0].ini, Date.parse("2026-12-09T17:00:00Z"));
  assertEquals(por("Vencido")[0].k, "r");
});

Deno.test("repetir lunes y miércoles, anual y hasta una fecha", async () => {
  const { ag } = preparar();
  const c: Cualquiera = await ag.ejecutar("crear_evento", {
    titulo: "Inglés", inicio: "2026-12-07T18:00", repetir: "semanal", dias_semana: ["lunes", "miercoles"], repetir_hasta: "2026-12-16",
  });
  assertEquals([c.creado.repetir, c.creado.dias_semana, c.creado.repetir_hasta], ["semanal", ["lunes", "miércoles"], "2026-12-16"]);
  await ag.ejecutar("crear_evento", { titulo: "Cumple de Ana", inicio: "2025-12-10", todo_el_dia: true, repetir: "anual" });
  const v: Cualquiera = await ag.ejecutar("ver_agenda", { desde: "2026-12-07", hasta: "2026-12-31" });
  const ev = v.dias.flatMap((d: Cualquiera) => (d.eventos ?? []).map((e: Cualquiera) => `${e.titulo}@${d.fecha}`));
  assertEquals(ev, ["Inglés@2026-12-07", "Inglés@2026-12-09", "Cumple de Ana@2026-12-10", "Inglés@2026-12-14", "Inglés@2026-12-16"]);
  await assertRejects(() => ag.ejecutar("crear_evento", { titulo: "X", inicio: "2026-12-07", repetir: "mensual", dias_semana: ["lunes"] }), ErrorUso);
});

Deno.test("cambiar y borrar solo una repetición, o desde una en adelante", async () => {
  const { ag, bd } = preparar();
  const c: Cualquiera = await ag.ejecutar("crear_evento", { titulo: "Pádel", inicio: "2026-12-01T19:00", repetir: "semanal" });
  const id = c.creado.id;
  const e: Cualquiera = await ag.ejecutar("editar_evento", { id, alcance: "solo_este", fecha: "2026-12-08", inicio: "2026-12-08T20:00" });
  assertEquals([e.actualizado.inicio, e.actualizado.repetir], ["2026-12-08T20:00", undefined]);
  await ag.ejecutar("borrar_evento", { id, alcance: "solo_este", fecha: "2026-12-15" });
  await ag.ejecutar("editar_evento", { id, alcance: "este_y_siguientes", fecha: "2026-12-22", titulo: "Pádel (nuevo horario)", inicio: "2026-12-22T18:00" });
  const v: Cualquiera = await ag.ejecutar("ver_agenda", { desde: "2026-12-01", hasta: "2027-01-05" });
  const ev = v.dias.flatMap((d: Cualquiera) => (d.eventos ?? []).map((x: Cualquiera) => `${x.titulo}@${x.inicio}`));
  assertEquals(ev, [
    "Pádel@2026-12-01T19:00",
    "Pádel@2026-12-08T20:00",
    "Pádel (nuevo horario)@2026-12-22T18:00",
    "Pádel (nuevo horario)@2026-12-29T18:00",
    "Pádel (nuevo horario)@2027-01-05T18:00",
  ]);
  assertEquals(bd.tablas.events.find((x) => x.id === id)!.excluded_dates, "2026-12-08,2026-12-15");
  await assertRejects(() => ag.ejecutar("borrar_evento", { id, alcance: "solo_este", fecha: "2026-12-09" }), ErrorUso, "ninguna repetición");
  await ag.ejecutar("borrar_evento", { id, alcance: "este_y_siguientes", fecha: "2026-12-01" });
  assert(bd.tablas.events.find((x) => x.id === id)!.trashed_at, "desde la primera = toda la serie a la papelera");
});

Deno.test("papelera: borrar y restaurar eventos, recordatorios y notas", async () => {
  const { ag } = preparar();
  const e: Cualquiera = await ag.ejecutar("crear_evento", { titulo: "Cine", inicio: "2026-12-12T20:00" });
  const r: Cualquiera = await ag.ejecutar("crear_recordatorio", { titulo: "Llamar" });
  await ag.ejecutar("crear_recordatorio", { titulo: "Antes", padre: r.creado.id });
  const n: Cualquiera = await ag.ejecutar("crear_nota", { titulo: "Ideas" });
  await ag.ejecutar("borrar_evento", { id: e.creado.id });
  await ag.ejecutar("borrar_recordatorio", { id: r.creado.id });
  await ag.ejecutar("borrar_nota", { id: n.creada.id });
  const p: Cualquiera = await ag.ejecutar("ver_papelera", {});
  assertEquals([p.eventos.length, p.recordatorios.length, p.notas.length], [1, 1, 1]);
  assertMatch(p.eventos[0].se_borra_para_siempre, /^\d{4}-\d{2}-\d{2}$/);
  assertEquals(((await ag.ejecutar("ver_recordatorios", {})) as Cualquiera).recordatorios, []);
  await assertRejects(() => ag.ejecutar("editar_evento", { id: e.creado.id, titulo: "X" }), ErrorUso, "papelera");
  await ag.ejecutar("restaurar", { tipo: "evento", id: e.creado.id });
  await ag.ejecutar("restaurar", { tipo: "recordatorio", id: r.creado.id });
  await ag.ejecutar("restaurar", { tipo: "nota", id: n.creada.id });
  const rs: Cualquiera = await ag.ejecutar("ver_recordatorios", {});
  assertEquals(rs.recordatorios[0].subtareas[0].titulo, "Antes");
  const p2: Cualquiera = await ag.ejecutar("ver_papelera", {});
  assertEquals([p2.eventos.length, p2.recordatorios.length, p2.notas.length], [0, 0, 0]);
});

Deno.test("carpetas, calendarios y listas: crear, renombrar, cambiar color y borrar", async () => {
  const { ag, bd } = preparar();
  await ag.ejecutar("crear_carpeta", { nombre: "Uni" });
  await ag.ejecutar("crear_nota", { titulo: "Apuntes", carpeta: "uni", contenido: "# Tema 1\n- [ ] repasar\n![esquema](https://ejemplo.com/a.png)" });
  await ag.ejecutar("editar_carpeta", { carpeta: "Uni", nombre: "Universidad" });
  assertEquals(((await ag.ejecutar("ver_notas", {})) as Cualquiera).notas[0].carpeta, "Universidad");
  const b: Cualquiera = await ag.ejecutar("borrar_carpeta", { carpeta: "universidad" });
  assertEquals(b.notas_a_la_papelera, 1);

  await ag.ejecutar("crear_calendario", { nombre: "Entrenos", color: "verde" });
  await ag.ejecutar("crear_evento", { titulo: "Correr", inicio: "2026-12-10T08:00", calendario: "Entrenos" });
  const ec: Cualquiera = await ag.ejecutar("editar_calendario", { calendario: "entrenos", nombre: "Deporte", color: "naranja" });
  assertEquals([ec.actualizado.nombre, ec.actualizado.color], ["Deporte", "naranja"]);
  assertEquals(bd.tablas.events[0].color, 2, "el color pasa a sus eventos");
  const bc: Cualquiera = await ag.ejecutar("borrar_calendario", { calendario: "Deporte" });
  assertEquals(bc.eventos_a_la_papelera, 1);
  assertEquals(((await ag.ejecutar("ver_calendarios", {})) as Cualquiera).calendarios, []);

  await ag.ejecutar("crear_lista", { nombre: "Casa" });
  await ag.ejecutar("crear_recordatorio", { titulo: "Fregar", lista: "Casa" });
  await ag.ejecutar("editar_lista", { lista: "Casa", nombre: "Hogar", color: "azul" });
  const bl: Cualquiera = await ag.ejecutar("borrar_lista", { lista: "hogar" });
  assertEquals(bl.recordatorios_a_la_papelera, 1);
  const r: Cualquiera = await ag.ejecutar("ver_papelera", {});
  await ag.ejecutar("restaurar", { tipo: "recordatorio", id: r.recordatorios[0].id });
  const v: Cualquiera = await ag.ejecutar("ver_recordatorios", {});
  assertEquals([v.recordatorios[0].titulo, v.recordatorios[0].lista], ["Fregar", undefined]);
});

Deno.test("festivos y días importantes en la agenda y en el widget", async () => {
  const { ag } = preparar();
  const v: Cualquiera = await ag.ejecutar("ver_agenda", { desde: "2026-12-06", hasta: "2026-12-08" });
  assertEquals(v.dias.map((d: Cualquiera) => [d.fecha, d.festivo]), [
    ["2026-12-06", "Día de la Constitución"],
    ["2026-12-07", "Lunes siguiente al Día de la Constitución"],
    ["2026-12-08", "Inmaculada Concepción"],
  ]);
  const m: Cualquiera = await ag.ejecutar("ver_agenda", { desde: "2026-05-01", hasta: "2026-05-03" });
  assertEquals(m.dias.find((d: Cualquiera) => d.fecha === "2026-05-03").dia_importante, "Día de la Madre");
  const w: Cualquiera = await ag.datosWidget(3, Date.parse("2026-12-24T10:00:00Z"));
  assertEquals(w.items.map((i: Cualquiera) => i.t), ["Navidad"]);
});

Deno.test("widgets de las apps Recordatorios y Notas", async () => {
  const { ag } = preparar();
  await ag.ejecutar("crear_lista", { nombre: "Casa", color: "naranja" });
  await ag.ejecutar("crear_recordatorio", { titulo: "Sin fecha", lista: "casa" });
  await ag.ejecutar("crear_recordatorio", { titulo: "Pan", fecha: "2026-12-09T18:00", lista: "casa" });
  await ag.ejecutar("crear_recordatorio", { titulo: "Antes", fecha: "2026-12-01" });
  const r: Cualquiera = await ag.datosWidgetRecordatorios();
  assertEquals(r.n, 3);
  assertEquals(r.items.map((i: Cualquiera) => i.t), ["Antes", "Pan", "Sin fecha"]);
  assertEquals(r.items[1].l, "Casa");
  assertEquals(r.items[1].col, "#FF9F0A");
  assertEquals(r.items[1].ini, Date.parse("2026-12-09T17:00:00Z"));
  assertEquals(r.items[2].dia, null);

  await ag.ejecutar("crear_carpeta", { nombre: "Uni" });
  await ag.ejecutar("crear_nota", { titulo: "Apuntes", carpeta: "uni", contenido: "# Tema 1\n- [ ] **repasar** ==ya==" });
  await ag.ejecutar("crear_nota", { titulo: "Compra", contenido: "Compra\n- leche" });
  const n: Cualquiera = await ag.datosWidgetNotas();
  assertEquals(n.n, 2);
  const apuntes = n.items.find((i: Cualquiera) => i.t === "Apuntes");
  assertEquals(apuntes.f, "Uni");
  assertEquals(apuntes.p, "Tema 1 repasar ya");
  const otra = n.items.find((i: Cualquiera) => i.t === "Compra");
  assertEquals(otra.p, "leche", "la primera línea repite el título");
  assertEquals(otra.f, "Notas");
  assertEquals(textoPlano("1. *uno* y [web](https://a.b)"), "uno y web");
});
