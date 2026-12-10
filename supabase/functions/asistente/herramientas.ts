// Herramientas que el asistente de IA puede usar sobre la Agenda de UN usuario.
// Todas las consultas filtran por user_id: el cliente de base de datos que se pasa
// tiene permisos de servidor, así que ese filtro es lo que aísla a cada usuario.
// updated_at lo pone siempre el servidor (trigger), y las apps lo recogen al sincronizar.

import {
  aUtc,
  diasDe,
  diasEntre,
  diaSemana,
  esFecha,
  esFechaHora,
  excluidasDe,
  fechaLocal,
  hoy,
  local,
  normalizar,
  ocurrenciasEnRango,
  type Repeticion,
  siguiente,
  sumarDias,
  ZONA,
} from "./tiempo.ts";
import { diasEspeciales } from "./festivos.ts";

// deno-lint-ignore no-explicit-any
type Bd = any;
type Args = Record<string, unknown>;
type Fila = Record<string, unknown>;

export class ErrorUso extends Error {}

const COLORES = ["azul", "rojo", "naranja", "amarillo", "verde", "turquesa", "morado", "rosa", "marrón", "gris"];
const PRIORIDADES = ["ninguna", "baja", "media", "alta"];
/** Una línea de Markdown de una nota, sin símbolos de formato (para el widget). */
export function textoPlano(linea: string): string {
  return linea
    .replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]?\]\s*|\[[ xX]?\]\s*|[-*+]\s+|\d+[.)]\s+)/, "")
    .replace(/<\/?u>/g, "")
    .replace(/(\*\*|__|==|~~|`)/g, "")
    .replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, "$1$2")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .trim();
}

/** Los mismos colores que la app (packages/diseno: coloresElegibles), en el orden de COLORES. */
const HEX = ["#0A84FF", "#FF453A", "#FF9F0A", "#E5A800", "#30D158", "#64D2FF", "#BF5AF2", "#FF375F", "#A2845E", "#8E8E93"];
/** Colores fijos de Festivos y Días importantes (packages/diseno: colorFijoFestivos/colorFijoImportantes). */
const HEX_FESTIVOS = "#7C8798";
const REPETICIONES: Record<string, Repeticion> = {
  none: "none", ninguna: "none", no: "none", "": "none",
  daily: "daily", diaria: "daily", "cada día": "daily",
  weekly: "weekly", semanal: "weekly", "cada semana": "weekly",
  monthly: "monthly", mensual: "monthly", "cada mes": "monthly",
  yearly: "yearly", anual: "yearly", "cada año": "yearly",
};
const DIAS_SEMANA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const NOMBRE_REP: Record<string, string> = { none: "no", daily: "diaria", weekly: "semanal", monthly: "mensual", yearly: "anual" };
const nombreRep = (r: Repeticion) => NOMBRE_REP[r] ?? "semanal";
const DIAS_PAPELERA = 30;
/** Tablas con papelera (trashed_at). */
const CON_PAPELERA = new Set(["events", "reminders", "notes"]);

// ---------- Descripción para el asistente ----------

const txt = (description: string) => ({ type: "string", description });
const bool = (description: string) => ({ type: "boolean", description });
const FECHA_HORA = "AAAA-MM-DDTHH:MM en hora de Madrid (p. ej. 2026-12-09T17:30)";
const repetir = { type: "string", enum: ["no", "diaria", "semanal", "mensual", "anual"], description: "Repetición" };
const diasSemana = {
  type: "array",
  items: { type: "string", enum: DIAS_SEMANA },
  description: "Con repetir=semanal, los días concretos: p. ej. [\"lunes\", \"miércoles\"] o de lunes a viernes. Sin esto, el mismo día de la semana que el inicio.",
};
const repetirHasta = txt("Último día en que se repite, AAAA-MM-DD (\"\" = sin fin)");
const alcance = {
  type: "string",
  enum: ["toda_la_serie", "solo_este", "este_y_siguientes"],
  description: "En un evento repetido: a qué repeticiones afecta (por defecto toda_la_serie). Con solo_este o este_y_siguientes, pasa «fecha».",
};
const fechaOcurrencia = txt("Día de la repetición concreta (AAAA-MM-DD), el que sale en ver_agenda. Necesario con solo_este o este_y_siguientes.");
const color = { type: "string", enum: COLORES, description: "Color" };

export const HERRAMIENTAS = [
  {
    name: "ver_agenda",
    description:
      "Muestra la agenda (eventos del calendario y recordatorios con fecha) día a día entre dos fechas, incluidas las repeticiones. " +
      "Si el rango incluye hoy, añade también los recordatorios vencidos. Cada día lleva también sus festivos (España, Comunidad de Madrid y Madrid capital) " +
      "y días importantes (Día de la Madre, cambio de hora, Nochebuena…). Todas las horas son de Madrid. Úsala antes de crear algo para ver huecos o evitar duplicados.",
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
        dias_semana: diasSemana,
        repetir_hasta: repetirHasta,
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
      "Si es repetido, elige el alcance: toda_la_serie (por defecto), solo_este (esa repetición pasa a ser un evento suelto) " +
      "o este_y_siguientes (la serie se parte en ese día). Para quitar el aviso, aviso_minutos = -1.",
    inputSchema: {
      type: "object",
      properties: {
        id: txt("id del evento"),
        alcance,
        fecha: fechaOcurrencia,
        titulo: txt("Título"),
        inicio: txt("Inicio"),
        fin: txt("Fin"),
        todo_el_dia: bool("Evento de día completo"),
        lugar: txt("Lugar"),
        notas: txt("Notas"),
        calendario: txt("Nombre o id del calendario; \"\" lo saca del calendario"),
        color,
        repetir,
        dias_semana: diasSemana,
        repetir_hasta: repetirHasta,
        aviso_minutos: { type: "integer", minimum: -1, description: "Minutos antes; -1 quita el aviso" },
        alarma: bool("Aviso como alarma"),
      },
      required: ["id"],
    },
    annotations: { title: "Editar evento", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "borrar_evento",
    description:
      "Manda un evento a la papelera (se recupera 30 días con restaurar). Si es repetido, alcance elige: toda_la_serie (por defecto), " +
      "solo_este o este_y_siguientes, con «fecha» del día. Confírmalo con el usuario antes si no lo pidió claramente.",
    inputSchema: { type: "object", properties: { id: txt("id del evento"), alcance, fecha: fechaOcurrencia }, required: ["id"] },
    annotations: { title: "Borrar evento", readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
  {
    name: "ver_calendarios",
    description:
      "Lista los calendarios del usuario (p. ej. Universidad, Entrenos, Personal) con su color. " +
      "«Festivos» y «Días importantes» vienen incluidos en la app y no se pueden cambiar.",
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
    name: "editar_calendario",
    description: "Cambia el nombre o el color de un calendario (el color nuevo pasa a todos sus eventos).",
    inputSchema: {
      type: "object",
      properties: { calendario: txt("Nombre o id del calendario"), nombre: txt("Nombre nuevo"), color },
      required: ["calendario"],
    },
    annotations: { title: "Editar calendario", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "borrar_calendario",
    description:
      "Elimina un calendario y manda todos sus eventos a la papelera (se pueden restaurar 30 días). " +
      "Pide siempre confirmación al usuario antes, diciéndole cuántos eventos tiene.",
    inputSchema: { type: "object", properties: { calendario: txt("Nombre o id del calendario") }, required: ["calendario"] },
    annotations: { title: "Borrar calendario", readOnlyHint: false, destructiveHint: true, idempotentHint: true },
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
        dias_semana: diasSemana,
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
        dias_semana: diasSemana,
        alarma: bool("Aviso como alarma"),
        completado: bool("Hecho o pendiente"),
      },
      required: ["id"],
    },
    annotations: { title: "Editar recordatorio", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "borrar_recordatorio",
    description:
      "Manda un recordatorio y sus subtareas a la papelera (se recupera 30 días con restaurar). Confírmalo con el usuario antes si no lo pidió claramente.",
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
    name: "editar_lista",
    description: "Cambia el nombre o el color de una lista de recordatorios.",
    inputSchema: {
      type: "object",
      properties: { lista: txt("Nombre o id de la lista"), nombre: txt("Nombre nuevo"), color },
      required: ["lista"],
    },
    annotations: { title: "Editar lista", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "borrar_lista",
    description:
      "Elimina una lista y manda sus recordatorios a la papelera (se pueden restaurar 30 días). Pide siempre confirmación antes.",
    inputSchema: { type: "object", properties: { lista: txt("Nombre o id de la lista") }, required: ["lista"] },
    annotations: { title: "Borrar lista", readOnlyHint: false, destructiveHint: true, idempotentHint: true },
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
    description:
      "Crea una nota. El contenido admite formato Markdown, que la app muestra con estilo: # Título, ## Subtítulo, ### Apartado, " +
      "**negrita**, `código`, listas con - o 1., casillas - [ ] y - [x], citas con >, enlaces [texto](https://…), " +
      "enlaces a otras notas [[Título de la nota]] e imágenes de internet ![descripción](https://…/foto.jpg) (se ven dentro de la nota).",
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
  {
    name: "crear_carpeta",
    description: "Crea una carpeta de notas.",
    inputSchema: { type: "object", properties: { nombre: txt("Nombre") }, required: ["nombre"] },
    annotations: { title: "Crear carpeta", readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "editar_carpeta",
    description: "Cambia el nombre de una carpeta de notas.",
    inputSchema: {
      type: "object",
      properties: { carpeta: txt("Nombre o id de la carpeta"), nombre: txt("Nombre nuevo") },
      required: ["carpeta", "nombre"],
    },
    annotations: { title: "Renombrar carpeta", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "borrar_carpeta",
    description: "Elimina una carpeta y manda sus notas a la papelera (se pueden restaurar 30 días). Pide siempre confirmación antes.",
    inputSchema: { type: "object", properties: { carpeta: txt("Nombre o id de la carpeta") }, required: ["carpeta"] },
    annotations: { title: "Borrar carpeta", readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
  {
    name: "ver_papelera",
    description: "Lista lo que hay en la papelera (eventos, recordatorios y notas) y cuándo se borrará para siempre.",
    inputSchema: { type: "object", properties: {} },
    annotations: { title: "Ver papelera", readOnlyHint: true },
  },
  {
    name: "restaurar",
    description: "Saca de la papelera un evento, recordatorio (con sus subtareas) o nota (id de ver_papelera).",
    inputSchema: {
      type: "object",
      properties: { tipo: { type: "string", enum: ["evento", "recordatorio", "nota"], description: "Qué es" }, id: txt("id") },
      required: ["tipo", "id"],
    },
    annotations: { title: "Restaurar", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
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
  const ds = a.dias_semana;
  let r: Repeticion | undefined;
  if (v !== undefined && v !== null) {
    r = REPETICIONES[String(v).trim().toLowerCase()];
    if (!r) throw new ErrorUso("«repetir» debe ser no, diaria, semanal, mensual o anual.");
  }
  if (ds === undefined || ds === null || (Array.isArray(ds) && !ds.length)) return r;
  if (!Array.isArray(ds)) throw new ErrorUso("«dias_semana» debe ser una lista, p. ej. [\"lunes\", \"miércoles\"].");
  if (r !== undefined && r !== "weekly") throw new ErrorUso("«dias_semana» solo vale con repetir = semanal.");
  const nums = ds.map((d) => {
    const i = DIAS_SEMANA.map(sinTildes).indexOf(sinTildes(String(d).trim()));
    if (i < 0) throw new ErrorUso(`Día de la semana no válido: «${d}».`);
    return i + 1;
  });
  return normalizar(`weekly:${nums.join(",")}`);
}

function textoRepeticion(r: Repeticion): Fila {
  if (r === "none") return {};
  const d = diasDe(r);
  return d ? { repetir: "semanal", dias_semana: d.map((x) => DIAS_SEMANA[x - 1]) } : { repetir: nombreRep(r) };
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
  Object.assign(o, textoRepeticion(e.repeat as Repeticion));
  if (e.repeat !== "none" && e.repeat_until) o.repetir_hasta = e.repeat_until;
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
  Object.assign(o, textoRepeticion(r.repeat as Repeticion));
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

  /** Filas no borradas; en eventos, recordatorios y notas, sin las de la papelera ([papelera] = solo esas). */
  private async vivos(t: string, columnas = "*", papelera = false): Promise<Fila[]> {
    let q = this.tabla(t).select(columnas).eq("user_id", this.uid).is("deleted_at", null);
    if (CON_PAPELERA.has(t)) q = papelera ? q.not("trashed_at", "is", null) : q.is("trashed_at", null);
    return comprobar(await q.limit(5000));
  }

  private async uno(t: string, id: unknown, que: string, papelera = false): Promise<Fila> {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new ErrorUso(`id de ${que} no válido.`);
    const filas: Fila[] = comprobar(
      await this.tabla(t).select("*").eq("user_id", this.uid).eq("id", id).is("deleted_at", null).limit(1),
    );
    if (!filas.length) throw new ErrorUso(`No existe ese ${que} (puede que se haya borrado).`);
    if (CON_PAPELERA.has(t) && t !== "notes") {
      if (!papelera && filas[0].trashed_at) throw new ErrorUso(`Ese ${que} está en la papelera (usa restaurar).`);
      if (papelera && !filas[0].trashed_at) throw new ErrorUso(`Ese ${que} no está en la papelera.`);
    }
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
      case "editar_calendario": return await this.editarCalendario(a);
      case "borrar_calendario": return await this.borrarCalendario(a);
      case "editar_lista": return await this.editarLista(a);
      case "borrar_lista": return await this.borrarLista(a);
      case "crear_carpeta": return await this.crearCarpeta(a);
      case "editar_carpeta": return await this.editarCarpeta(a);
      case "borrar_carpeta": return await this.borrarCarpeta(a);
      case "ver_papelera": return await this.verPapelera();
      case "restaurar": return await this.restaurar(a);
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

    const dias = new Map<string, { eventos: Fila[]; recordatorios: Fila[]; festivos: string[]; importantes: string[] }>();
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) dias.set(f, { eventos: [], recordatorios: [], festivos: [], importantes: [] });
    for (const d of diasEspeciales(desde, hasta)) (d.festivo ? dias.get(d.fecha)!.festivos : dias.get(d.fecha)!.importantes).push(d.nombre);

    const cals = await this.mapaCalendarios();
    for (const e of await this.vivos("events")) {
      const rep = (e.repeat as Repeticion) ?? "none";
      const lim = (e.repeat_until as string | null) ?? null;
      const exc = excluidasDe(e.excluded_dates);
      if (e.all_day) {
        const ini = e.start_date as string, fin = e.end_date as string;
        const dur = diasEntre(ini, fin);
        for (const f of ocurrenciasEnRango(ini, rep, desde, hasta, dur, lim, exc)) {
          const o = { ...eventoSalida(e, cals), inicio: f, fin: sumarDias(f, dur) };
          dias.get(f < desde ? desde : f)!.eventos.push(o);
        }
      } else {
        const ini = local(e.start_at as string), fin = local(e.end_at as string);
        const dur = diasEntre(ini.slice(0, 10), fin.slice(0, 10));
        const durRango = dur > 0 && fin.slice(11) === "00:00" ? dur - 1 : dur;
        for (const f of ocurrenciasEnRango(ini.slice(0, 10), rep, desde, hasta, durRango, lim, exc)) {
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
        .filter(([, d]) => d.eventos.length || d.recordatorios.length || d.festivos.length || d.importantes.length)
        .map(([f, d]) => ({
          fecha: f,
          dia: diaSemana(f),
          ...(d.festivos.length ? { festivo: d.festivos.join(" · ") } : {}),
          ...(d.importantes.length ? { dia_importante: d.importantes.join(" · ") } : {}),
          ...(d.eventos.length ? { eventos: d.eventos.sort((x, y) => (x.todo_el_dia ? -1 : y.todo_el_dia ? 1 : orden(x, y))) } : {}),
          ...(d.recordatorios.length ? { recordatorios: d.recordatorios.sort(orden) } : {}),
        })),
      nota: "Los días que no aparecen están libres. En un evento repetido, la «fecha» de cada repetición es el día de su inicio.",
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

    for (const d of diasEspeciales(desde, hasta)) {
      if (d.festivo) items.push({ k: "e", t: d.nombre, dia: d.fecha, ult: d.fecha, ini: null, fin: null, col: HEX_FESTIVOS });
    }
    for (const e of await this.vivos("events")) {
      const rep = (e.repeat as Repeticion) ?? "none";
      const lim = (e.repeat_until as string | null) ?? null;
      const exc = excluidasDe(e.excluded_dates);
      const col = HEX[e.color as number] ?? HEX[0];
      if (e.all_day) {
        const ini = e.start_date as string | null, fin = e.end_date as string | null;
        if (!ini || !fin) continue;
        const dur = diasEntre(ini, fin);
        for (const f of ocurrenciasEnRango(ini, rep, desde, hasta, dur, lim, exc)) {
          items.push({ k: "e", t: titulo(e.title), dia: f, ult: sumarDias(f, dur), ini: null, fin: null, col });
        }
      } else {
        if (!e.start_at || !e.end_at) continue;
        const a = ms(e.start_at as string), b = ms(e.end_at as string);
        const ini = local(e.start_at as string);
        const durDias = Math.max(diasEntre(ini.slice(0, 10), ultimoDia(b)), 0);
        for (const f of ocurrenciasEnRango(ini.slice(0, 10), rep, desde, hasta, durDias, lim, exc)) {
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

  /** Widget de la app Recordatorios: lo pendiente (primero lo que tiene fecha, por fecha). */
  async datosWidgetRecordatorios(max = 40) {
    const listas = new Map<string, { n: string; col: string; o: number }>();
    for (const l of await this.vivos("reminder_lists", "id,name,color,sort_order")) {
      listas.set(l.id as string, { n: (l.name as string) || "Lista", col: HEX[l.color as number] ?? HEX[0], o: Number(l.sort_order) || 0 });
    }
    const pendientes = (await this.vivos("reminders")).filter((r) => !r.parent_id && !r.completed_at);
    const clave = (r: Fila) => {
      const dia = r.due_at ? fechaLocal(r.due_at as string) : (r.due_date as string | null);
      return { dia, ini: r.due_at ? Date.parse(r.due_at as string) : null };
    };
    const filas = pendientes.map((r) => ({ r, ...clave(r), l: listas.get(r.list_id as string) }));
    filas.sort((a, b) =>
      (a.dia ? 0 : 1) - (b.dia ? 0 : 1) ||
      (a.dia ?? "").localeCompare(b.dia ?? "") ||
      (a.ini ?? 0) - (b.ini ?? 0) ||
      (a.l?.o ?? 0) - (b.l?.o ?? 0) ||
      (Number(a.r.sort_order) || 0) - (Number(b.r.sort_order) || 0)
    );
    return {
      v: 1,
      n: filas.length,
      items: filas.slice(0, max).map(({ r, dia, ini, l }) => ({
        t: typeof r.title === "string" && r.title.trim() ? r.title : "Sin título",
        l: l?.n ?? "",
        col: l?.col ?? HEX[0],
        dia,
        ini,
      })),
    };
  }

  /** Widget de la app Notas: las notas más recientes (las fijadas primero). */
  async datosWidgetNotas(max = 12) {
    const carpetas = new Map((await this.vivos("folders", "id,name")).map((c) => [c.id as string, c.name as string]));
    const notas = (await this.vivos("notes", "id,title,content,pinned,folder_id,updated_at"))
      .sort((x, y) => Number(y.pinned) - Number(x.pinned) || String(y.updated_at).localeCompare(String(x.updated_at)));
    return {
      v: 1,
      n: notas.length,
      items: notas.slice(0, max).map((n) => {
        const lineas = String(n.content ?? "").split("\n").map(textoPlano).filter((x) => x);
        const titulo = typeof n.title === "string" && n.title.trim() ? n.title.trim() : (lineas.shift() ?? "Nota nueva");
        if (lineas[0] === titulo) lineas.shift();
        return {
          id: n.id,
          t: titulo,
          p: lineas.join(" ").slice(0, 160),
          f: (n.folder_id && carpetas.get(n.folder_id as string)) || "Notas",
          act: Date.parse(n.updated_at as string),
          fij: Boolean(n.pinned),
        };
      }),
    };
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
    const rh = texto(a, "repetir_hasta");
    if (rh !== undefined) {
      if (rh !== "" && !esFecha(rh)) throw new ErrorUso("«repetir_hasta» debe ser AAAA-MM-DD.");
      c.repeat_until = rh || null;
    }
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

  /** Alcance pedido y, si no es toda la serie, el día de la repetición (comprobado). */
  private alcanceDe(a: Args, e: Fila): { alcance: string; fecha?: string } {
    const al = texto(a, "alcance") || "toda_la_serie";
    if (!["toda_la_serie", "solo_este", "este_y_siguientes"].includes(al)) {
      throw new ErrorUso("«alcance» debe ser toda_la_serie, solo_este o este_y_siguientes.");
    }
    if (al === "toda_la_serie") return { alcance: al };
    if (e.repeat === "none") return { alcance: "toda_la_serie" };
    const f = texto(a, "fecha");
    if (!f || !esFecha(f)) throw new ErrorUso("Con ese alcance hace falta «fecha» (AAAA-MM-DD) de la repetición.");
    const ancla = this.ancla(e);
    const ok = ocurrenciasEnRango(ancla, e.repeat as Repeticion, f, f, 0, (e.repeat_until as string | null) ?? null, excluidasDe(e.excluded_dates));
    if (!ok.includes(f)) throw new ErrorUso(`El evento no tiene ninguna repetición que empiece el ${f}.`);
    return { alcance: al, fecha: f };
  }

  private ancla(e: Fila): string {
    return e.all_day ? (e.start_date as string) : fechaLocal(e.start_at as string);
  }

  /** El evento tal como es en la repetición del día [f] (mismas horas, ese día). */
  private enFecha(e: Fila, f: string): Fila {
    if (e.all_day) {
      const dur = diasEntre(e.start_date as string, e.end_date as string);
      return { ...e, start_date: f, end_date: sumarDias(f, dur) };
    }
    const ini = aUtc(`${f}T${local(e.start_at as string).slice(11)}`);
    const fin = new Date(Date.parse(ini) + Date.parse(e.end_at as string) - Date.parse(e.start_at as string)).toISOString();
    return { ...e, start_at: ini, end_at: fin };
  }

  /** Copia insertable de un evento (sin id ni campos del servidor). */
  private static copiable(e: Fila): Fila {
    const { id: _i, user_id: _u, created_at: _c, updated_at: _up, deleted_at: _d, trashed_at: _t, ...resto } = e;
    return resto;
  }

  async editarEvento(a: Args) {
    const previo = await this.uno("events", a.id, "evento");
    const { alcance, fecha } = this.alcanceDe(a, previo);
    const id = previo.id as string;
    const cals = () => this.mapaCalendarios();
    if (alcance === "toda_la_serie" || (alcance === "este_y_siguientes" && fecha === this.ancla(previo))) {
      const cambios = { ...this.camposEvento(a), ...this.tiempoEvento(a, previo), ...(await this.calendarioEvento(a)) };
      if (!Object.keys(cambios).length) throw new ErrorUso("No has indicado nada que cambiar.");
      await this.cambiar("events", id, cambios);
      return { actualizado: eventoSalida(await this.uno("events", id, "evento"), await cals()) };
    }
    const base = this.enFecha(previo, fecha!);
    const cambios = { ...this.camposEvento(a), ...this.tiempoEvento(a, base), ...(await this.calendarioEvento(a)) };
    if (!Object.keys(cambios).length) throw new ErrorUso("No has indicado nada que cambiar.");
    if (alcance === "solo_este") {
      const nuevo = { ...Agenda.copiable(base), repeat: "none", repeat_until: null, excluded_dates: "", ...cambios };
      if (nuevo.repeat !== "none") throw new ErrorUso("Con solo_este no se puede cambiar la repetición.");
      const nid = await this.insertar("events", nuevo);
      const exc = excluidasDe(previo.excluded_dates).add(fecha!);
      await this.cambiar("events", id, { excluded_dates: [...exc].sort().join(",") });
      return {
        actualizado: eventoSalida(await this.uno("events", nid, "evento"), await cals()),
        nota: `La repetición del ${fecha} ahora es un evento suelto (id nuevo); el resto de la serie no cambia.`,
      };
    }
    // este_y_siguientes: la serie original termina el día anterior y empieza otra desde esa fecha.
    const exc = [...excluidasDe(previo.excluded_dates)];
    const nuevo = {
      ...Agenda.copiable(base),
      excluded_dates: exc.filter((x) => x >= fecha!).sort().join(","),
      ...cambios,
    };
    const nid = await this.insertar("events", nuevo);
    await this.cambiar("events", id, {
      repeat_until: sumarDias(fecha!, -1),
      excluded_dates: exc.filter((x) => x < fecha!).sort().join(","),
    });
    return {
      actualizado: eventoSalida(await this.uno("events", nid, "evento"), await cals()),
      nota: `Desde el ${fecha} es una serie nueva (id nuevo); las repeticiones anteriores no cambian.`,
    };
  }

  async borrarEvento(a: Args) {
    const e = await this.uno("events", a.id, "evento");
    const { alcance, fecha } = this.alcanceDe(a, e);
    const id = e.id as string;
    if (alcance === "solo_este") {
      const exc = excluidasDe(e.excluded_dates).add(fecha!);
      await this.cambiar("events", id, { excluded_dates: [...exc].sort().join(",") });
      return { borrada_repeticion: { ...eventoSalida(this.enFecha(e, fecha!)), fecha }, nota: "El resto de la serie sigue igual." };
    }
    if (alcance === "este_y_siguientes" && fecha! > this.ancla(e)) {
      await this.cambiar("events", id, { repeat_until: sumarDias(fecha!, -1) });
      return { serie_termina: sumarDias(fecha!, -1), evento: eventoSalida(e) };
    }
    await this.cambiar("events", id, { trashed_at: ahora() });
    return { en_papelera: eventoSalida(e), nota: "Se puede recuperar durante 30 días con restaurar." };
  }

  // ----- Calendarios -----

  async verCalendarios() {
    const l = await this.vivos("calendars", "id,name,color,sort_order");
    return {
      calendarios: l.sort((x, y) => (x.sort_order as number) - (y.sort_order as number))
        .map((c) => ({ id: c.id, nombre: c.name, color: COLORES[c.color as number] ?? "azul" })),
      incluidos_en_la_app: [
        { nombre: "Festivos", color: "gris pizarra (fijo)", nota: "España, Comunidad de Madrid y Madrid capital; salen en ver_agenda" },
        { nombre: "Días importantes", color: "gris piedra (fijo)", nota: "Día de la Madre, cambio de hora, Nochebuena…; salen en ver_agenda" },
      ],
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

  async editarCalendario(a: Args) {
    const id = await this.resolver("calendars", texto(a, "calendario", { requerido: true })!, "ningún calendario llamado");
    const cambios: Fila = {};
    const n = texto(a, "nombre", { max: 100 });
    if (n !== undefined) {
      if (!n) throw new ErrorUso("El nombre no puede estar vacío.");
      const otros = (await this.vivos("calendars", "id,name")).filter((c) => c.id !== id);
      if (otros.some((c) => sinTildes(c.name as string) === sinTildes(n))) throw new ErrorUso(`Ya hay un calendario «${n}».`);
      cambios.name = n;
    }
    const col = colorDe(a);
    if (col !== undefined) cambios.color = col;
    if (!Object.keys(cambios).length) throw new ErrorUso("No has indicado nada que cambiar.");
    await this.cambiar("calendars", id!, cambios);
    if (col !== undefined) {
      comprobar(
        await this.tabla("events").update({ color: col }).eq("user_id", this.uid).eq("calendar_id", id).is("deleted_at", null)
          .neq("color", col),
      );
    }
    return { actualizado: (await this.verCalendarios()).calendarios.find((c) => c.id === id) };
  }

  async borrarCalendario(a: Args) {
    const id = await this.resolver("calendars", texto(a, "calendario", { requerido: true })!, "ningún calendario llamado");
    const nombre = (await this.mapaCalendarios()).get(id!);
    const evs: Fila[] = comprobar(
      await this.tabla("events").update({ trashed_at: ahora() }).eq("user_id", this.uid).eq("calendar_id", id)
        .is("deleted_at", null).is("trashed_at", null).select("id"),
    );
    await this.cambiar("calendars", id!, { deleted_at: ahora() });
    return { borrado: nombre, eventos_a_la_papelera: evs.length };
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
    comprobar(
      await this.tabla("reminders").update({ trashed_at: t }).eq("user_id", this.uid).eq("parent_id", r.id)
        .is("deleted_at", null).is("trashed_at", null),
    );
    await this.cambiar("reminders", r.id as string, { trashed_at: t });
    return { en_papelera: recordatorioSalida(r, await this.mapaListas()), nota: "Se puede recuperar durante 30 días con restaurar." };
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

  async editarLista(a: Args) {
    const id = await this.resolver("reminder_lists", texto(a, "lista", { requerido: true })!, "ninguna lista llamada");
    const cambios: Fila = {};
    const n = texto(a, "nombre", { max: 100 });
    if (n !== undefined) {
      if (!n) throw new ErrorUso("El nombre no puede estar vacío.");
      const otras = (await this.vivos("reminder_lists", "id,name")).filter((l) => l.id !== id);
      if (otras.some((l) => sinTildes(l.name as string) === sinTildes(n))) throw new ErrorUso(`Ya hay una lista «${n}».`);
      cambios.name = n;
    }
    const col = colorDe(a);
    if (col !== undefined) cambios.color = col;
    if (!Object.keys(cambios).length) throw new ErrorUso("No has indicado nada que cambiar.");
    await this.cambiar("reminder_lists", id!, cambios);
    return { actualizada: { id, ...(n ? { nombre: n } : {}), ...(col !== undefined ? { color: COLORES[col] } : {}) } };
  }

  async borrarLista(a: Args) {
    const id = await this.resolver("reminder_lists", texto(a, "lista", { requerido: true })!, "ninguna lista llamada");
    const nombre = (await this.mapaListas()).get(id!);
    const rs: Fila[] = comprobar(
      await this.tabla("reminders").update({ trashed_at: ahora() }).eq("user_id", this.uid).eq("list_id", id)
        .is("deleted_at", null).is("trashed_at", null).select("id"),
    );
    await this.cambiar("reminder_lists", id!, { deleted_at: ahora() });
    return { borrada: nombre, recordatorios_a_la_papelera: rs.length };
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

  // ----- Carpetas -----

  async crearCarpeta(a: Args) {
    const nombre = texto(a, "nombre", { requerido: true, max: 100 })!;
    const existentes = await this.vivos("folders", "id,name");
    if (existentes.some((c) => sinTildes(c.name as string) === sinTildes(nombre))) throw new ErrorUso(`Ya hay una carpeta «${nombre}».`);
    const id = await this.insertar("folders", { name: nombre });
    return { creada: { id, nombre } };
  }

  async editarCarpeta(a: Args) {
    const id = await this.resolver("folders", texto(a, "carpeta", { requerido: true })!, "ninguna carpeta llamada");
    const nombre = texto(a, "nombre", { requerido: true, max: 100 })!;
    const otras = (await this.vivos("folders", "id,name")).filter((c) => c.id !== id);
    if (otras.some((c) => sinTildes(c.name as string) === sinTildes(nombre))) throw new ErrorUso(`Ya hay una carpeta «${nombre}».`);
    await this.cambiar("folders", id!, { name: nombre });
    return { renombrada: { id, nombre } };
  }

  async borrarCarpeta(a: Args) {
    const id = await this.resolver("folders", texto(a, "carpeta", { requerido: true })!, "ninguna carpeta llamada");
    const notas: Fila[] = comprobar(
      await this.tabla("notes").update({ trashed_at: ahora() }).eq("user_id", this.uid).eq("folder_id", id)
        .is("deleted_at", null).is("trashed_at", null).select("id"),
    );
    await this.cambiar("folders", id!, { deleted_at: ahora() });
    return { borrada: id, notas_a_la_papelera: notas.length };
  }

  // ----- Papelera -----

  async verPapelera() {
    const caduca = (t: unknown) => fechaLocal(new Date(Date.parse(t as string) + DIAS_PAPELERA * 86400000).toISOString());
    const meta = (x: Fila) => ({ borrado: local(x.trashed_at as string), se_borra_para_siempre: caduca(x.trashed_at) });
    const cals = await this.mapaCalendarios();
    const listas = await this.mapaListas();
    const eventos = (await this.vivos("events", "*", true)).map((e) => ({ ...eventoSalida(e, cals), ...meta(e) }));
    const recordatorios = (await this.vivos("reminders", "*", true)).filter((r) => !r.parent_id)
      .map((r) => ({ ...recordatorioSalida(r, listas), ...meta(r) }));
    const notas = (await this.vivos("notes", "id,title,trashed_at", true))
      .map((n) => ({ id: n.id, titulo: n.title || "(sin título)", ...meta(n) }));
    return { eventos, recordatorios, notas };
  }

  async restaurar(a: Args) {
    const tipo = texto(a, "tipo", { requerido: true });
    if (tipo === "evento") {
      const e = await this.uno("events", a.id, "evento", true);
      const sinCal = e.calendar_id && !(await this.mapaCalendarios()).has(e.calendar_id as string);
      await this.cambiar("events", e.id as string, { trashed_at: null, ...(sinCal ? { calendar_id: null } : {}) });
      return { restaurado: eventoSalida(await this.uno("events", e.id, "evento"), await this.mapaCalendarios()) };
    }
    if (tipo === "recordatorio") {
      const r = await this.uno("reminders", a.id, "recordatorio", true);
      const sinLista = r.list_id && !(await this.mapaListas()).has(r.list_id as string);
      const extra = sinLista ? { list_id: null } : {};
      const desde = new Date(Date.parse(r.trashed_at as string) - 5000).toISOString();
      comprobar(
        await this.tabla("reminders").update({ trashed_at: null, ...extra }).eq("user_id", this.uid).eq("parent_id", r.id)
          .is("deleted_at", null).gte("trashed_at", desde),
      );
      await this.cambiar("reminders", r.id as string, { trashed_at: null, ...extra });
      return { restaurado: recordatorioSalida(await this.uno("reminders", r.id, "recordatorio"), await this.mapaListas()) };
    }
    if (tipo === "nota") {
      const n = await this.uno("notes", a.id, "nota");
      if (!n.trashed_at) throw new ErrorUso("Esa nota no está en la papelera.");
      const carpetas = new Set((await this.vivos("folders", "id")).map((c) => c.id));
      const sinCarpeta = n.folder_id && !carpetas.has(n.folder_id);
      await this.cambiar("notes", n.id as string, { trashed_at: null, ...(sinCarpeta ? { folder_id: null } : {}) });
      return { restaurada: { id: n.id, titulo: n.title } };
    }
    throw new ErrorUso("«tipo» debe ser evento, recordatorio o nota.");
  }
}
