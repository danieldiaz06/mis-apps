// Herramientas que el asistente de IA puede usar sobre la Agenda de UN usuario.
// Todas las consultas filtran por user_id: el cliente de base de datos que se pasa
// tiene permisos de servidor, así que ese filtro es lo que aísla a cada usuario.
// updated_at lo pone siempre el servidor (trigger), y las apps lo recogen al sincronizar.

import {
  aUtc,
  diasEntre,
  diaSemana,
  esFecha,
  esFechaHora,
  fechaLocal,
  hoy,
  local,
  ocurrenciasEnRango,
  type Repeticion,
  siguiente,
  sumarDias,
  ZONA,
} from "./tiempo.ts";

// deno-lint-ignore no-explicit-any
type Bd = any;
type Args = Record<string, unknown>;
type Fila = Record<string, unknown>;

export class ErrorUso extends Error {}

const COLORES = ["azul", "rojo", "naranja", "amarillo", "verde", "turquesa", "morado", "rosa", "marrón", "gris"];
const PRIORIDADES = ["ninguna", "baja", "media", "alta"];
/** Los mismos colores que la app (packages/diseno: coloresElegibles), en el orden de COLORES. */
const HEX = ["#0A84FF", "#FF453A", "#FF9F0A", "#E5A800", "#30D158", "#64D2FF", "#BF5AF2", "#FF375F", "#A2845E", "#8E8E93"];
const REPETICIONES: Record<string, Repeticion> = {
  none: "none", ninguna: "none", no: "none", "": "none",
  daily: "daily", diaria: "daily", "cada día": "daily",
  weekly: "weekly", semanal: "weekly", "cada semana": "weekly",
  monthly: "monthly", mensual: "monthly", "cada mes": "monthly",
};
const NOMBRE_REP: Record<Repeticion, string> = { none: "no", daily: "diaria", weekly: "semanal", monthly: "mensual" };

// ---------- Descripción para el asistente ----------

const txt = (description: string) => ({ type: "string", description });
const bool = (description: string) => ({ type: "boolean", description });
const FECHA_HORA = "AAAA-MM-DDTHH:MM en hora de Madrid (p. ej. 2026-12-09T17:30)";
const repetir = { type: "string", enum: ["no", "diaria", "semanal", "mensual"], description: "Repetición" };
const color = { type: "string", enum: COLORES, description: "Color" };

export const HERRAMIENTAS = [
  {
    name: "ver_agenda",
    description:
      "Muestra la agenda (eventos del calendario y recordatorios con fecha) día a día entre dos fechas, incluidas las repeticiones. " +
      "Si el rango incluye hoy, añade también los recordatorios vencidos. Todas las horas son de Madrid. Úsala antes de crear algo para ver huecos o evitar duplicados.",
    inputSchema: {
      type: "object",
      properties: {
        desde: txt("Primer día, AAAA-MM-DD. Por defecto, hoy."),
        hasta: txt("Último día (incluido), AAAA-MM-DD. Por defecto, 7 días después de «desde». Máximo 92 días."),
      },
    },
    annotations: { title: "Ver agenda", readOnlyHint: true },
  },
  {
    name: "buscar",
    description: "Busca un texto en eventos, recordatorios y notas (sin distinguir mayúsculas ni tildes). Devuelve sus id para editarlos.",
    inputSchema: { type: "object", properties: { texto: txt("Qué buscar") }, required: ["texto"] },
    annotations: { title: "Buscar", readOnlyHint: true },
  },
  {
    name: "crear_evento",
    description:
      "Crea un evento en el calendario. Con hora: inicio y fin como " + FECHA_HORA +
      " (si no das fin, dura 1 hora). Todo el día: todo_el_dia=true e inicio/fin como AAAA-MM-DD (fin incluido).",
    inputSchema: {
      type: "object",
      properties: {
        titulo: txt("Título"),
        inicio: txt("Inicio"),
        fin: txt("Fin (opcional)"),
        todo_el_dia: bool("Evento de día completo"),
        lugar: txt("Lugar"),
        notas: txt("Notas"),
        calendario: txt("Nombre o id del calendario (Universidad, Personal…). Si se da, el evento toma su color."),
        color,
        repetir,
        aviso_minutos: { type: "integer", minimum: 0, description: "Avisar estos minutos antes (0 = a la hora). Sin valor, sin aviso." },
        alarma: bool("Que el aviso suene como alarma (insistente, aunque el móvil esté en silencio)"),
      },
      required: ["titulo", "inicio"],
    },
    annotations: { title: "Crear evento", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "editar_evento",
    description:
      "Cambia un evento existente (id de ver_agenda o buscar). Solo se cambian los campos que pases. " +
      "Si es repetido, el cambio afecta a toda la serie. Para quitar el aviso, aviso_minutos = -1.",
    inputSchema: {
      type: "object",
      properties: {
        id: txt("id del evento"),
        titulo: txt("Título"),
        inicio: txt("Inicio"),
        fin: txt("Fin"),
        todo_el_dia: bool("Evento de día completo"),
        lugar: txt("Lugar"),
        notas: txt("Notas"),
        calendario: txt("Nombre o id del calendario; \"\" lo saca del calendario"),
        color,
        repetir,
        aviso_minutos: { type: "integer", minimum: -1, description: "Minutos antes; -1 quita el aviso" },
        alarma: bool("Aviso como alarma"),
      },
      required: ["id"],
    },
    annotations: { title: "Editar evento", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "borrar_evento",
    description: "Elimina un evento (toda la serie si es repetido). Confírmalo con el usuario antes si no lo pidió claramente.",
    inputSchema: { type: "object", properties: { id: txt("id del evento") }, required: ["id"] },
    annotations: { title: "Borrar evento", readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
  {
    name: "ver_calendarios",
    description: "Lista los calendarios del usuario (p. ej. Universidad, Entrenos, Personal) con su color.",
    inputSchema: { type: "object", properties: {} },
    annotations: { title: "Ver calendarios", readOnlyHint: true },
  },
  {
    name: "crear_calendario",
    description: "Crea un calendario nuevo para agrupar eventos. Pregunta antes al usuario si no lo pidió.",
    inputSchema: { type: "object", properties: { nombre: txt("Nombre"), color }, required: ["nombre"] },
    annotations: { title: "Crear calendario", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "ver_recordatorios",
    description: "Lista los recordatorios (con sus subtareas), por defecto solo los pendientes. Incluye las listas que existen.",
    inputSchema: {
      type: "object",
      properties: {
        lista: txt("Nombre o id de una lista para ver solo esa"),
        incluir_completados: bool("Incluir también los completados (los 50 más recientes)"),
      },
    },
    annotations: { title: "Ver recordatorios", readOnlyHint: true },
  },
  {
    name: "crear_recordatorio",
    description:
      "Crea un recordatorio. fecha puede ser AAAA-MM-DD (sin hora) o " + FECHA_HORA +
      " (avisa a esa hora). Para una subtarea, pasa padre con el id del recordatorio principal.",
    inputSchema: {
      type: "object",
      properties: {
        titulo: txt("Título"),
        lista: txt("Nombre o id de la lista (opcional)"),
        fecha: txt("Fecha o fecha y hora (opcional)"),
        prioridad: { type: "string", enum: PRIORIDADES, description: "Prioridad" },
        notas: txt("Notas"),
        repetir,
        alarma: bool("Que suene como alarma a la hora indicada"),
        padre: txt("id del recordatorio del que es subtarea"),
      },
      required: ["titulo"],
    },
    annotations: { title: "Crear recordatorio", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "editar_recordatorio",
    description:
      "Cambia un recordatorio. Solo se cambian los campos que pases. fecha = \"\" quita la fecha. " +
      "completado=true lo marca como hecho (si se repite, pasa a la siguiente fecha, como en la app).",
    inputSchema: {
      type: "object",
      properties: {
        id: txt("id del recordatorio"),
        titulo: txt("Título"),
        lista: txt("Nombre o id de la lista; \"\" la quita"),
        fecha: txt("Fecha, fecha y hora, o \"\" para quitarla"),
        prioridad: { type: "string", enum: PRIORIDADES, description: "Prioridad" },
        notas: txt("Notas"),
        repetir,
        alarma: bool("Aviso como alarma"),
        completado: bool("Hecho o pendiente"),
      },
      required: ["id"],
    },
    annotations: { title: "Editar recordatorio", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "borrar_recordatorio",
    description: "Elimina un recordatorio y sus subtareas. Confírmalo con el usuario antes si no lo pidió claramente.",
    inputSchema: { type: "object", properties: { id: txt("id del recordatorio") }, required: ["id"] },
    annotations: { title: "Borrar recordatorio", readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
  {
    name: "crear_lista",
    description: "Crea una lista de recordatorios.",
    inputSchema: { type: "object", properties: { nombre: txt("Nombre"), color }, required: ["nombre"] },
    annotations: { title: "Crear lista", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "ver_notas",
    description: "Lista las notas (título, carpeta, inicio del texto), fijadas primero. Incluye las carpetas que existen.",
    inputSchema: {
      type: "object",
      properties: { carpeta: txt("Nombre o id de una carpeta para ver solo esa") },
    },
    annotations: { title: "Ver notas", readOnlyHint: true },
  },
  {
    name: "leer_nota",
    description: "Devuelve el texto completo de una nota.",
    inputSchema: { type: "object", properties: { id: txt("id de la nota") }, required: ["id"] },
    annotations: { title: "Leer nota", readOnlyHint: true },
  },
  {
    name: "crear_nota",
    description: "Crea una nota. El contenido es texto plano.",
    inputSchema: {
      type: "object",
      properties: { titulo: txt("Título"), contenido: txt("Texto"), carpeta: txt("Nombre o id de la carpeta (opcional)") },
      required: ["titulo"],
    },
    annotations: { title: "Crear nota", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "editar_nota",
    description:
      "Cambia una nota. contenido sustituye todo el texto; anadir agrega texto al final (más seguro para no perder nada).",
    inputSchema: {
      type: "object",
      properties: {
        id: txt("id de la nota"),
        titulo: txt("Nuevo título"),
        contenido: txt("Texto completo nuevo"),
        anadir: txt("Texto que se añade al final"),
        fijada: bool("Fijarla arriba"),
        carpeta: txt("Nombre o id de la carpeta; \"\" la saca de la carpeta"),
      },
      required: ["id"],
    },
    annotations: { title: "Editar nota", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "borrar_nota",
    description: "Manda una nota a la papelera (se puede recuperar desde la app).",
    inputSchema: { type: "object", properties: { id: txt("id de la nota") }, required: ["id"] },
    annotations: { title: "Borrar nota", readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
];

// ---------- Utilidades ----------

function texto(a: Args, k: string, { requerido = false, max = 5000 } = {}): string | undefined {
  const v = a[k];
  if (v === undefined || v === null) {
    if (requerido) throw new ErrorUso(`Falta «${k}».`);
    return undefined;
  }
  if (typeof v !== "string") throw new ErrorUso(`«${k}» debe ser texto.`);
  const t = v.trim();
  if (requerido && !t) throw new ErrorUso(`«${k}» no puede estar vacío.`);
  if (t.length > max) throw new ErrorUso(`«${k}» es demasiado largo (máximo ${max} caracteres).`);
  return t;
}

function booleano(a: Args, k: string): boolean | undefined {
  const v = a[k];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") throw new ErrorUso(`«${k}» debe ser true o false.`);
  return v;
}

function repeticion(a: Args): Repeticion | undefined {
  const v = a.repetir;
  if (v === undefined || v === null) return undefined;
  const r = REPETICIONES[String(v).trim().toLowerCase()];
  if (!r) throw new ErrorUso("«repetir» debe ser no, diaria, semanal o mensual.");
  return r;
}

function colorDe(a: Args): number | undefined {
  const v = a.color;
  if (v === undefined || v === null) return undefined;
  if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < COLORES.length) return v;
  const i = COLORES.indexOf(String(v).trim().toLowerCase().replace("marron", "marrón"));
  if (i < 0) throw new ErrorUso(`«color» debe ser uno de: ${COLORES.join(", ")}.`);
  return i;
}

function prioridadDe(a: Args): number | undefined {
  const v = a.prioridad;
  if (v === undefined || v === null) return undefined;
  if (typeof v === "number" && v >= 0 && v <= 3) return Math.trunc(v);
  const i = PRIORIDADES.indexOf(String(v).trim().toLowerCase());
  if (i < 0) throw new ErrorUso("«prioridad» debe ser ninguna, baja, media o alta.");
  return i;
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function comprobar<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

const ahora = () => new Date().toISOString();

// ---------- Formato de salida ----------

function eventoSalida(e: Fila, calendarios?: Map<string, string>) {
  const o: Fila = { id: e.id, titulo: e.title };
  if (e.calendar_id && calendarios?.has(e.calendar_id as string)) o.calendario = calendarios.get(e.calendar_id as string);
  if (e.all_day) {
    o.todo_el_dia = true;
    o.inicio = e.start_date;
    o.fin = e.end_date;
  } else {
    o.inicio = local(e.start_at as string);
    o.fin = local(e.end_at as string);
  }
  if (e.location) o.lugar = e.location;
  if (e.notes) o.notas = e.notes;
  if (e.repeat !== "none") o.repetir = NOMBRE_REP[e.repeat as Repeticion];
  if (e.alert_minutes !== null && e.alert_minutes !== undefined) o.aviso_minutos = e.alert_minutes;
  if (e.alarm) o.alarma = true;
  o.color = COLORES[e.color as number] ?? "azul";
  return o;
}

function fechaRecordatorio(r: Fila): string | null {
  if (r.due_at) return local(r.due_at as string);
  return (r.due_date as string | null) ?? null;
}

function recordatorioSalida(r: Fila, listas: Map<string, string>) {
  const o: Fila = { id: r.id, titulo: r.title };
  if (r.list_id && listas.has(r.list_id as string)) o.lista = listas.get(r.list_id as string);
  const f = fechaRecordatorio(r);
  if (f) o.fecha = f;
  if (r.priority) o.prioridad = PRIORIDADES[r.priority as number];
  if (r.notes) o.notas = r.notes;
  if (r.repeat !== "none") o.repetir = NOMBRE_REP[r.repeat as Repeticion];
  if (r.alarm) o.alarma = true;
  if (r.completed_at) o.completado = local(r.completed_at as string);
  return o;
}

// ---------- Herramientas ----------

export class Agenda {
  constructor(private bd: Bd, private uid: string) {}

  private tabla(t: string) {
    return this.bd.from(t);
  }

  private async vivos(t: string, columnas = "*"): Promise<Fila[]> {
    return comprobar(await this.tabla(t).select(columnas).eq("user_id", this.uid).is("deleted_at", null).limit(5000));
  }

  private async uno(t: string, id: unknown, que: string): Promise<Fila> {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new ErrorUso(`id de ${que} no válido.`);
    const filas: Fila[] = comprobar(
      await this.tabla(t).select("*").eq("user_id", this.uid).eq("id", id).is("deleted_at", null).limit(1),
    );
    if (!filas.length) throw new ErrorUso(`No existe ese ${que} (puede que se haya borrado).`);
    return filas[0];
  }

  private async cambiar(t: string, id: string, cambios: Fila) {
    comprobar(await this.tabla(t).update(cambios).eq("user_id", this.uid).eq("id", id));
  }

  private async insertar(t: string, fila: Fila): Promise<string> {
    const id = crypto.randomUUID();
    comprobar(await this.tabla(t).insert({ ...fila, id, user_id: this.uid }));
    return id;
  }

  private async mapaListas(): Promise<Map<string, string>> {
    const l = await this.vivos("reminder_lists", "id,name");
    return new Map(l.map((x) => [x.id as string, x.name as string]));
  }

  private async mapaCalendarios(): Promise<Map<string, string>> {
    const l = await this.vivos("calendars", "id,name");
    return new Map(l.map((x) => [x.id as string, x.name as string]));
  }

  private async resolver(t: "reminder_lists" | "folders" | "calendars", valor: string, que: string): Promise<string | null> {
    if (valor === "") return null;
    const filas = await this.vivos(t, "id,name");
    const v = sinTildes(valor);
    const f = filas.find((x) => x.id === valor) ?? filas.find((x) => sinTildes(x.name as string) === v);
    if (!f) {
      const nombres = filas.map((x) => x.name).join(", ") || "ninguna";
      throw new ErrorUso(`No hay ${que} «${valor}». Existen: ${nombres}.`);
    }
    return f.id as string;
  }

  async ejecutar(nombre: string, a: Args): Promise<unknown> {
    switch (nombre) {
      case "ver_agenda": return await this.verAgenda(a);
      case "buscar": return await this.buscar(a);
      case "crear_evento": return await this.crearEvento(a);
      case "editar_evento": return await this.editarEvento(a);
      case "borrar_evento": return await this.borrarEvento(a);
      case "ver_calendarios": return await this.verCalendarios();
      case "crear_calendario": return await this.crearCalendario(a);
      case "ver_recordatorios": return await this.verRecordatorios(a);
      case "crear_recordatorio": return await this.crearRecordatorio(a);
      case "editar_recordatorio": return await this.editarRecordatorio(a);
      case "borrar_recordatorio": return await this.borrarRecordatorio(a);
      case "crear_lista": return await this.crearLista(a);
      case "ver_notas": return await this.verNotas(a);
      case "leer_nota": return await this.leerNota(a);
      case "crear_nota": return await this.crearNota(a);
      case "editar_nota": return await this.editarNota(a);
      case "borrar_nota": return await this.borrarNota(a);
      default: throw new ErrorUso(`Herramienta desconocida: ${nombre}`);
    }
  }

  // ----- Agenda -----

  async verAgenda(a: Args) {
    const hoyF = hoy();
    const desde = texto(a, "desde") || hoyF;
    if (!esFecha(desde)) throw new ErrorUso("«desde» debe ser AAAA-MM-DD.");
    const hasta = texto(a, "hasta") || sumarDias(desde, 7);
    if (!esFecha(hasta)) throw new ErrorUso("«hasta» debe ser AAAA-MM-DD.");
    if (hasta < desde) throw new ErrorUso("«hasta» es anterior a «desde».");
    if (diasEntre(desde, hasta) > 92) throw new ErrorUso("Como mucho 92 días de una vez.");

    const dias = new Map<string, { eventos: Fila[]; recordatorios: Fila[] }>();
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) dias.set(f, { eventos: [], recordatorios: [] });

    const cals = await this.mapaCalendarios();
    for (const e of await this.vivos("events")) {
      const rep = (e.repeat as Repeticion) ?? "none";
      if (e.all_day) {
        const ini = e.start_date as string, fin = e.end_date as string;
        const dur = diasEntre(ini, fin);
        for (const f of ocurrenciasEnRango(ini, rep, desde, hasta, dur)) {
          const o = { ...eventoSalida(e, cals), inicio: f, fin: sumarDias(f, dur) };
          dias.get(f < desde ? desde : f)!.eventos.push(o);
        }
      } else {
        const ini = local(e.start_at as string), fin = local(e.end_at as string);
        const dur = diasEntre(ini.slice(0, 10), fin.slice(0, 10));
        const durRango = dur > 0 && fin.slice(11) === "00:00" ? dur - 1 : dur;
        for (const f of ocurrenciasEnRango(ini.slice(0, 10), rep, desde, hasta, durRango)) {
          const o = { ...eventoSalida(e, cals), inicio: `${f}T${ini.slice(11)}`, fin: `${sumarDias(f, dur)}T${fin.slice(11)}` };
          dias.get(f < desde ? desde : f)!.eventos.push(o);
        }
      }
    }

    const listas = await this.mapaListas();
    const vencidos: Fila[] = [];
    const pendientes = (await this.vivos("reminders")).filter((r) => !r.completed_at && (r.due_at || r.due_date));
    for (const r of pendientes) {
      const f = r.due_at ? fechaLocal(r.due_at as string) : (r.due_date as string);
      if (dias.has(f)) dias.get(f)!.recordatorios.push(recordatorioSalida(r, listas));
      else if (f < hoyF && desde <= hoyF && hoyF <= hasta) vencidos.push(recordatorioSalida(r, listas));
    }

    const orden = (x: Fila, y: Fila) => String(x.inicio ?? x.fecha ?? "").localeCompare(String(y.inicio ?? y.fecha ?? ""));
    return {
      zona_horaria: ZONA,
      hoy: `${diaSemana(hoyF)} ${hoyF}`,
      ...(vencidos.length ? { recordatorios_vencidos: vencidos.sort(orden) } : {}),
      dias: [...dias.entries()]
        .filter(([, d]) => d.eventos.length || d.recordatorios.length)
        .map(([f, d]) => ({
          fecha: f,
          dia: diaSemana(f),
          ...(d.eventos.length ? { eventos: d.eventos.sort((x, y) => (x.todo_el_dia ? -1 : y.todo_el_dia ? 1 : orden(x, y))) } : {}),
          ...(d.recordatorios.length ? { recordatorios: d.recordatorios.sort(orden) } : {}),
        })),
      nota: "Los días que no aparecen están libres.",
    };
  }

  /**
   * Datos del widget del iPhone, en el mismo formato que deja la app en la carpeta compartida
   * (lib/src/widget_ios.dart): eventos de los próximos [dias] días y recordatorios pendientes con fecha.
   */
  async datosWidget(dias = 14, ahora = Date.now()) {
    const desde = hoy(ahora);
    const hasta = sumarDias(desde, dias - 1);
    const items: Fila[] = [];
    const titulo = (t: unknown) => (typeof t === "string" && t.trim() ? t : "Sin título");
    const ms = (iso: string) => Date.parse(iso);
    const ultimoDia = (finMs: number) => fechaLocal(new Date(finMs - 1).toISOString());

    for (const e of await this.vivos("events")) {
      const rep = (e.repeat as Repeticion) ?? "none";
      const col = HEX[e.color as number] ?? HEX[0];
      if (e.all_day) {
        const ini = e.start_date as string | null, fin = e.end_date as string | null;
        if (!ini || !fin) continue;
        const dur = diasEntre(ini, fin);
        for (const f of ocurrenciasEnRango(ini, rep, desde, hasta, dur)) {
          items.push({ k: "e", t: titulo(e.title), dia: f, ult: sumarDias(f, dur), ini: null, fin: null, col });
        }
      } else {
        if (!e.start_at || !e.end_at) continue;
        const a = ms(e.start_at as string), b = ms(e.end_at as string);
        const ini = local(e.start_at as string);
        const durDias = Math.max(diasEntre(ini.slice(0, 10), ultimoDia(b)), 0);
        for (const f of ocurrenciasEnRango(ini.slice(0, 10), rep, desde, hasta, durDias)) {
          const s = ms(aUtc(`${f}T${ini.slice(11)}`));
          const fn = s + (b - a);
          items.push({ k: "e", t: titulo(e.title), dia: f, ult: ultimoDia(fn), ini: s, fin: fn, col });
        }
      }
    }

    const colorLista = new Map<string, string>();
    for (const l of await this.vivos("reminder_lists", "id,color")) {
      colorLista.set(l.id as string, HEX[l.color as number] ?? HEX[0]);
    }
    for (const r of await this.vivos("reminders")) {
      if (r.parent_id || r.completed_at || !(r.due_at || r.due_date)) continue;
      const f = r.due_at ? fechaLocal(r.due_at as string) : (r.due_date as string);
      if (f > hasta) continue;
      items.push({
        k: "r",
        t: titulo(r.title),
        dia: f,
        ini: r.due_at ? ms(r.due_at as string) : null,
        col: colorLista.get(r.list_id as string) ?? HEX[0],
      });
    }
    return { v: 1, items };
  }

  async buscar(a: Args) {
    const q = sinTildes(texto(a, "texto", { requerido: true, max: 200 })!);
    const hay = (...xs: unknown[]) => xs.some((x) => typeof x === "string" && sinTildes(x).includes(q));
    const listas = await this.mapaListas();
    const cals = await this.mapaCalendarios();
    const eventos = (await this.vivos("events")).filter((e) => hay(e.title, e.location, e.notes)).slice(0, 30)
      .map((e) => eventoSalida(e, cals));
    const recordatorios = (await this.vivos("reminders")).filter((r) => hay(r.title, r.notes)).slice(0, 30)
      .map((r) => recordatorioSalida(r, listas));
    const notas = (await this.vivos("notes")).filter((n) => !n.trashed_at && hay(n.title, n.content)).slice(0, 30)
      .map((n) => ({ id: n.id, titulo: n.title, extracto: String(n.content).slice(0, 160) }));
    return { eventos, recordatorios, notas };
  }

  // ----- Eventos -----

  private tiempoEvento(a: Args, previo?: Fila): Fila {
    const todoElDia = booleano(a, "todo_el_dia") ?? (previo ? Boolean(previo.all_day) : undefined);
    const ini = texto(a, "inicio");
    const fin = texto(a, "fin");
    if (ini === undefined && fin === undefined && (!previo || todoElDia === Boolean(previo.all_day))) return {};
    const diaCompleto = todoElDia ?? (ini !== undefined && esFecha(ini));
    const ePrev = previo ? eventoSalida(previo) : {};
    const iniV = ini ?? (ePrev.inicio as string | undefined);
    if (!iniV) throw new ErrorUso("Falta «inicio».");
    if (diaCompleto) {
      const i = iniV.slice(0, 10);
      if (!esFecha(i)) throw new ErrorUso("«inicio» debe ser AAAA-MM-DD en un evento de todo el día.");
      let f = (fin ?? (ini === undefined ? (ePrev.fin as string | undefined) : undefined) ?? i).slice(0, 10);
      if (!esFecha(f)) throw new ErrorUso("«fin» debe ser AAAA-MM-DD.");
      if (f < i) {
        if (fin !== undefined) throw new ErrorUso("«fin» es anterior a «inicio».");
        f = i;
      }
      return { all_day: true, start_date: i, end_date: f, start_at: null, end_at: null };
    }
    if (!esFechaHora(iniV)) throw new ErrorUso("«inicio» debe ser " + FECHA_HORA + ".");
    const iUtc = aUtc(iniV);
    let fUtc: string;
    if (fin !== undefined) {
      if (!esFechaHora(fin)) throw new ErrorUso("«fin» debe ser " + FECHA_HORA + ".");
      fUtc = aUtc(fin);
    } else if (previo && !previo.all_day) {
      fUtc = new Date(Date.parse(iUtc) + Date.parse(previo.end_at as string) - Date.parse(previo.start_at as string)).toISOString();
    } else {
      fUtc = new Date(Date.parse(iUtc) + 3600000).toISOString();
    }
    if (Date.parse(fUtc) <= Date.parse(iUtc)) throw new ErrorUso("El fin debe ser posterior al inicio.");
    return { all_day: false, start_at: iUtc, end_at: fUtc, start_date: null, end_date: null };
  }

  private camposEvento(a: Args): Fila {
    const c: Fila = {};
    const t = texto(a, "titulo", { max: 300 });
    if (t !== undefined) {
      if (!t) throw new ErrorUso("El título no puede estar vacío.");
      c.title = t;
    }
    const l = texto(a, "lugar", { max: 300 });
    if (l !== undefined) c.location = l;
    const n = texto(a, "notas");
    if (n !== undefined) c.notes = n;
    const col = colorDe(a);
    if (col !== undefined) c.color = col;
    const r = repeticion(a);
    if (r !== undefined) c.repeat = r;
    const av = a.aviso_minutos;
    if (av !== undefined && av !== null) {
      if (typeof av !== "number" || !Number.isInteger(av) || av < -1 || av > 40320) {
        throw new ErrorUso("«aviso_minutos» debe ser un número entero de minutos (o -1 para quitarlo).");
      }
      c.alert_minutes = av < 0 ? null : av;
    }
    const al = booleano(a, "alarma");
    if (al !== undefined) c.alarm = al;
    return c;
  }

  /** Calendario del evento: fija calendar_id y copia su color (como la app). */
  private async calendarioEvento(a: Args): Promise<Fila> {
    const v = texto(a, "calendario");
    if (v === undefined) return {};
    const id = await this.resolver("calendars", v, "ningún calendario llamado");
    if (!id) return { calendar_id: null };
    const c: Fila[] = comprobar(await this.tabla("calendars").select("color").eq("user_id", this.uid).eq("id", id).limit(1));
    return { calendar_id: id, color: c[0].color };
  }

  async crearEvento(a: Args) {
    texto(a, "titulo", { requerido: true });
    texto(a, "inicio", { requerido: true });
    const fila = { ...this.camposEvento(a), ...this.tiempoEvento(a), ...(await this.calendarioEvento(a)) };
    if (fila.alarm && (fila.alert_minutes === undefined || fila.alert_minutes === null)) fila.alert_minutes = 0;
    const id = await this.insertar("events", fila);
    return { creado: eventoSalida(await this.uno("events", id, "evento"), await this.mapaCalendarios()) };
  }

  async editarEvento(a: Args) {
    const previo = await this.uno("events", a.id, "evento");
    const cambios = { ...this.camposEvento(a), ...this.tiempoEvento(a, previo), ...(await this.calendarioEvento(a)) };
    if (!Object.keys(cambios).length) throw new ErrorUso("No has indicado nada que cambiar.");
    await this.cambiar("events", previo.id as string, cambios);
    return { actualizado: eventoSalida(await this.uno("events", previo.id, "evento"), await this.mapaCalendarios()) };
  }

  async borrarEvento(a: Args) {
    const e = await this.uno("events", a.id, "evento");
    await this.cambiar("events", e.id as string, { deleted_at: ahora() });
    return { borrado: eventoSalida(e) };
  }

  // ----- Calendarios -----

  async verCalendarios() {
    const l = await this.vivos("calendars", "id,name,color,sort_order");
    return {
      calendarios: l.sort((x, y) => (x.sort_order as number) - (y.sort_order as number))
        .map((c) => ({ id: c.id, nombre: c.name, color: COLORES[c.color as number] ?? "azul" })),
    };
  }

  async crearCalendario(a: Args) {
    const nombre = texto(a, "nombre", { requerido: true, max: 100 })!;
    const existentes = await this.vivos("calendars", "id,name");
    if (existentes.some((c) => sinTildes(c.name as string) === sinTildes(nombre))) {
      throw new ErrorUso(`Ya hay un calendario «${nombre}».`);
    }
    const id = await this.insertar("calendars", { name: nombre, color: colorDe(a) ?? 0, sort_order: existentes.length });
    return { creado: { id, nombre } };
  }

  // ----- Recordatorios -----

  async verRecordatorios(a: Args) {
    const listas = await this.mapaListas();
    const l = texto(a, "lista");
    const idLista = l ? await this.resolver("reminder_lists", l, "ninguna lista llamada") : undefined;
    const todos = await this.vivos("reminders");
    const conCompletados = booleano(a, "incluir_completados") ?? false;
    const pendientes = todos.filter((r) => !r.completed_at);
    const hechos = conCompletados
      ? todos.filter((r) => r.completed_at).sort((x, y) => String(y.completed_at).localeCompare(String(x.completed_at))).slice(0, 50)
      : [];
    const visibles = [...pendientes, ...hechos].filter((r) => idLista === undefined || r.list_id === idLista);
    const hijos = new Map<string, Fila[]>();
    for (const r of visibles) {
      if (r.parent_id) hijos.set(r.parent_id as string, [...(hijos.get(r.parent_id as string) ?? []), r]);
    }
    const ids = new Set(visibles.map((r) => r.id));
    const raiz = visibles.filter((r) => !r.parent_id || !ids.has(r.parent_id));
    const orden = (x: Fila, y: Fila) => (x.sort_order as number) - (y.sort_order as number);
    return {
      listas: [...listas.values()],
      recordatorios: raiz.sort(orden).map((r) => {
        const o = recordatorioSalida(r, listas);
        const h = hijos.get(r.id as string);
        if (h) o.subtareas = h.sort(orden).map((x) => recordatorioSalida(x, listas));
        return o;
      }),
    };
  }

  private fechaRecordatorio(a: Args): Fila | undefined {
    const f = texto(a, "fecha");
    if (f === undefined) return undefined;
    if (f === "") return { due_date: null, due_at: null };
    if (esFecha(f)) return { due_date: f, due_at: null };
    if (esFechaHora(f)) return { due_date: null, due_at: aUtc(f) };
    throw new ErrorUso("«fecha» debe ser AAAA-MM-DD o " + FECHA_HORA + ".");
  }

  private async camposRecordatorio(a: Args): Promise<Fila> {
    const c: Fila = {};
    const t = texto(a, "titulo", { max: 500 });
    if (t !== undefined) {
      if (!t) throw new ErrorUso("El título no puede estar vacío.");
      c.title = t;
    }
    const n = texto(a, "notas");
    if (n !== undefined) c.notes = n;
    const p = prioridadDe(a);
    if (p !== undefined) c.priority = p;
    const r = repeticion(a);
    if (r !== undefined) c.repeat = r;
    const al = booleano(a, "alarma");
    if (al !== undefined) c.alarm = al;
    const l = texto(a, "lista");
    if (l !== undefined) c.list_id = await this.resolver("reminder_lists", l, "ninguna lista llamada");
    Object.assign(c, this.fechaRecordatorio(a) ?? {});
    return c;
  }

  async crearRecordatorio(a: Args) {
    texto(a, "titulo", { requerido: true });
    const c = await this.camposRecordatorio(a);
    const padre = texto(a, "padre");
    if (padre) {
      const p = await this.uno("reminders", padre, "recordatorio");
      c.parent_id = p.id;
      if (c.list_id === undefined) c.list_id = p.list_id;
    }
    const total: Fila[] = comprobar(await this.tabla("reminders").select("id").eq("user_id", this.uid).limit(100000));
    c.sort_order = total.length;
    const id = await this.insertar("reminders", c);
    return { creado: recordatorioSalida(await this.uno("reminders", id, "recordatorio"), await this.mapaListas()) };
  }

  async editarRecordatorio(a: Args) {
    const previo = await this.uno("reminders", a.id, "recordatorio");
    const id = previo.id as string;
    const cambios = await this.camposRecordatorio(a);
    const hecho = booleano(a, "completado");
    let nota: string | undefined;
    if (hecho !== undefined) {
      const rep = (cambios.repeat ?? previo.repeat) as Repeticion;
      const dueAt = ("due_at" in cambios ? cambios.due_at : previo.due_at) as string | null;
      const dueDate = ("due_date" in cambios ? cambios.due_date : previo.due_date) as string | null;
      if (hecho && rep !== "none" && (dueAt || dueDate)) {
        // Como en la app: un recordatorio que se repite pasa a la siguiente fecha.
        if (dueAt) {
          const l = local(dueAt);
          cambios.due_at = aUtc(`${siguiente(l.slice(0, 10), rep, l.slice(0, 10))}T${l.slice(11)}`);
        } else {
          cambios.due_date = siguiente(dueDate!, rep, dueDate!);
        }
        nota = "Se repite: pasa a la siguiente fecha en lugar de completarse.";
      } else {
        cambios.completed_at = hecho ? ahora() : null;
        if (hecho) {
          comprobar(
            await this.tabla("reminders").update({ completed_at: ahora() }).eq("user_id", this.uid).eq("parent_id", id)
              .is("completed_at", null).is("deleted_at", null),
          );
        }
      }
    }
    if (!Object.keys(cambios).length) throw new ErrorUso("No has indicado nada que cambiar.");
    await this.cambiar("reminders", id, cambios);
    const r = recordatorioSalida(await this.uno("reminders", id, "recordatorio"), await this.mapaListas());
    return nota ? { actualizado: r, nota } : { actualizado: r };
  }

  async borrarRecordatorio(a: Args) {
    const r = await this.uno("reminders", a.id, "recordatorio");
    const t = ahora();
    comprobar(await this.tabla("reminders").update({ deleted_at: t }).eq("user_id", this.uid).eq("parent_id", r.id).is("deleted_at", null));
    await this.cambiar("reminders", r.id as string, { deleted_at: t });
    return { borrado: recordatorioSalida(r, await this.mapaListas()) };
  }

  async crearLista(a: Args) {
    const nombre = texto(a, "nombre", { requerido: true, max: 100 })!;
    const existentes = await this.vivos("reminder_lists", "id,name");
    if (existentes.some((l) => sinTildes(l.name as string) === sinTildes(nombre))) {
      throw new ErrorUso(`Ya hay una lista «${nombre}».`);
    }
    await this.insertar("reminder_lists", { name: nombre, color: colorDe(a) ?? 0, sort_order: existentes.length });
    return { creada: nombre };
  }

  // ----- Notas -----

  async verNotas(a: Args) {
    const carpetas = new Map((await this.vivos("folders", "id,name")).map((c) => [c.id as string, c.name as string]));
    const c = texto(a, "carpeta");
    const idCarpeta = c ? await this.resolver("folders", c, "ninguna carpeta llamada") : undefined;
    const notas = (await this.vivos("notes", "id,title,content,pinned,folder_id,trashed_at,updated_at"))
      .filter((n) => !n.trashed_at && (idCarpeta === undefined || n.folder_id === idCarpeta))
      .sort((x, y) => Number(y.pinned) - Number(x.pinned) || String(y.updated_at).localeCompare(String(x.updated_at)));
    return {
      carpetas: [...carpetas.values()],
      notas: notas.slice(0, 200).map((n) => ({
        id: n.id,
        titulo: n.title || "(sin título)",
        ...(n.pinned ? { fijada: true } : {}),
        ...(n.folder_id && carpetas.has(n.folder_id as string) ? { carpeta: carpetas.get(n.folder_id as string) } : {}),
        modificada: local(n.updated_at as string),
        extracto: String(n.content).slice(0, 120),
      })),
    };
  }

  private async notaViva(id: unknown): Promise<Fila> {
    const n = await this.uno("notes", id, "nota");
    if (n.trashed_at) throw new ErrorUso("Esa nota está en la papelera.");
    return n;
  }

  async leerNota(a: Args) {
    const n = await this.notaViva(a.id);
    return { id: n.id, titulo: n.title, contenido: n.content, fijada: Boolean(n.pinned), modificada: local(n.updated_at as string) };
  }

  async crearNota(a: Args) {
    const titulo = texto(a, "titulo", { requerido: true, max: 300 })!;
    const contenido = texto(a, "contenido", { max: 100000 }) ?? "";
    const c = texto(a, "carpeta");
    const folder = c ? await this.resolver("folders", c, "ninguna carpeta llamada") : null;
    const id = await this.insertar("notes", { title: titulo, content: contenido, folder_id: folder });
    return { creada: { id, titulo } };
  }

  async editarNota(a: Args) {
    const n = await this.notaViva(a.id);
    const cambios: Fila = {};
    const t = texto(a, "titulo", { max: 300 });
    if (t !== undefined) cambios.title = t;
    const contenido = texto(a, "contenido", { max: 100000 });
    const anadir = texto(a, "anadir", { max: 100000 });
    if (contenido !== undefined && anadir !== undefined) throw new ErrorUso("Usa «contenido» o «anadir», no los dos.");
    if (contenido !== undefined) cambios.content = contenido;
    if (anadir) {
      const previo = String(n.content);
      cambios.content = previo ? `${previo.replace(/\s+$/, "")}\n${anadir}` : anadir;
    }
    const f = booleano(a, "fijada");
    if (f !== undefined) cambios.pinned = f;
    const c = texto(a, "carpeta");
    if (c !== undefined) cambios.folder_id = await this.resolver("folders", c, "ninguna carpeta llamada");
    if (!Object.keys(cambios).length) throw new ErrorUso("No has indicado nada que cambiar.");
    await this.cambiar("notes", n.id as string, cambios);
    return { actualizada: { id: n.id, titulo: cambios.title ?? n.title } };
  }

  async borrarNota(a: Args) {
    const n = await this.notaViva(a.id);
    await this.cambiar("notes", n.id as string, { trashed_at: ahora() });
    return { en_papelera: { id: n.id, titulo: n.title } };
  }
}
