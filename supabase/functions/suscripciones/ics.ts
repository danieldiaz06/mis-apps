// Lector de calendarios iCalendar (.ics, RFC 5545) para las suscripciones.
// Convierte cada VEVENT en filas de la tabla `events` con el formato de la app:
//   - todo el día: start_date/end_date (inclusive); con hora: start_at/end_at en UTC.
//   - repeticiones sencillas (cada día/semana/mes/año, días concretos de la semana) como `repeat`
//     con `repeat_until` y `excluded_dates`; las demás se despliegan en eventos sueltos.
// Sin dependencias ni APIs de Deno: se prueba también con Node (`node ics_test.ts`).

export const ZONA_APP = "Europe/Madrid";

/** Una propiedad de una línea: NOMBRE;PARAM=valor:valor. */
type Prop = { nombre: string; params: Record<string, string>; valor: string };

/** Fecha u hora tal como viene: día suelto, instante UTC u hora local de una zona. */
export type Momento =
  | { tipo: "dia"; f: string } // yyyy-mm-dd
  | { tipo: "hora"; f: string; h: number; m: number; s: number; zona: string }; // hora local en `zona`

export type Regla = {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  intervalo: number;
  hasta?: Momento;
  cuenta?: number;
  porDia: { n: number; d: number }[]; // BYDAY: n = 0 (todos) o ±n-ésimo; d = 1 (lunes) … 7 (domingo)
  porDiaMes: number[]; // BYMONTHDAY
  porMes: number[]; // BYMONTH
  otras: boolean; // BYSETPOS, BYWEEKNO, BYYEARDAY, BYHOUR…: no se entienden, se despliega lo que se pueda
};

export type EventoIcs = {
  uid: string;
  recurrencia?: Momento; // RECURRENCE-ID: cambia una repetición de otro evento
  titulo: string;
  lugar: string;
  notas: string;
  inicio: Momento;
  fin?: Momento;
  duracionSeg?: number;
  regla?: Regla;
  excluidas: Momento[];
  cancelado: boolean;
};

export type Calendario = { nombre?: string; eventos: EventoIcs[] };

// ------------------------------------------------------------------ lectura

/** Junta las líneas dobladas (las que empiezan por espacio o tabulador continúan la anterior). */
function lineas(texto: string): string[] {
  const res: string[] = [];
  for (const l of texto.replace(/\r\n?/g, "\n").split("\n")) {
    if ((l.startsWith(" ") || l.startsWith("\t")) && res.length) res[res.length - 1] += l.slice(1);
    else if (l.trim()) res.push(l);
  }
  return res;
}

function leerProp(linea: string): Prop | null {
  // El nombre y los parámetros acaban en el primer «:» que no está entre comillas.
  let enComillas = false, corte = -1;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (c === '"') enComillas = !enComillas;
    else if (c === ":" && !enComillas) { corte = i; break; }
  }
  if (corte < 0) return null;
  const cabeza = linea.slice(0, corte), valor = linea.slice(corte + 1);
  const partes = cabeza.split(";");
  const params: Record<string, string> = {};
  for (const p of partes.slice(1)) {
    const i = p.indexOf("=");
    if (i > 0) params[p.slice(0, i).toUpperCase()] = p.slice(i + 1).replace(/^"|"$/g, "");
  }
  return { nombre: partes[0].toUpperCase(), params, valor };
}

/** Texto con los escapes de iCalendar (\n, \, \; \\). */
export function texto(v: string): string {
  return v.replace(/\\([nN,;\\])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c)).trim();
}

const ZONAS_WINDOWS: Record<string, string> = {
  "romance standard time": "Europe/Madrid",
  "w. europe standard time": "Europe/Berlin",
  "central europe standard time": "Europe/Budapest",
  "gmt standard time": "Europe/London",
  "greenwich standard time": "Atlantic/Reykjavik",
  "utc": "UTC",
  "eastern standard time": "America/New_York",
  "pacific standard time": "America/Los_Angeles",
};

function zonaValida(z: string | undefined): string {
  if (!z) return ZONA_APP;
  const limpia = z.replace(/^\/+/, "").trim();
  const w = ZONAS_WINDOWS[limpia.toLowerCase()];
  if (w) return w;
  try {
    new Intl.DateTimeFormat("en", { timeZone: limpia });
    return limpia;
  } catch {
    return ZONA_APP;
  }
}

/** DTSTART, DTEND, RECURRENCE-ID, EXDATE (un valor). */
export function leerMomento(valor: string, params: Record<string, string>): Momento | null {
  const v = valor.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const f = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4] || (params["VALUE"] ?? "").toUpperCase() === "DATE") return { tipo: "dia", f };
  return {
    tipo: "hora",
    f,
    h: +m[4],
    m: +m[5],
    s: m[6] ? +m[6] : 0,
    zona: m[7] ? "UTC" : zonaValida(params["TZID"]), // sin zona («flotante»): hora de Madrid
  };
}

/** DURATION: P1D, PT1H30M, P1W… en segundos. */
export function leerDuracion(v: string): number | undefined {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return undefined;
  const s = (+(m[2] ?? 0)) * 604800 + (+(m[3] ?? 0)) * 86400 + (+(m[4] ?? 0)) * 3600 + (+(m[5] ?? 0)) * 60 + (+(m[6] ?? 0));
  return m[1] === "-" ? -s : s;
}

const DIAS_ICS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export function leerRegla(v: string, params: Record<string, string> = {}): Regla | undefined {
  const partes: Record<string, string> = {};
  for (const p of v.split(";")) {
    const i = p.indexOf("=");
    if (i > 0) partes[p.slice(0, i).toUpperCase()] = p.slice(i + 1);
  }
  const freq = (partes["FREQ"] ?? "").toUpperCase();
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") return undefined;
  const porDia: { n: number; d: number }[] = [];
  for (const x of (partes["BYDAY"] ?? "").split(",").filter(Boolean)) {
    const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/i.exec(x.trim());
    if (m) porDia.push({ n: m[1] ? +m[1] : 0, d: DIAS_ICS.indexOf(m[2].toUpperCase()) + 1 });
  }
  const nums = (k: string) => (partes[k] ?? "").split(",").filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n !== 0);
  const hasta = partes["UNTIL"] ? leerMomento(partes["UNTIL"], params) ?? undefined : undefined;
  const cuenta = partes["COUNT"] ? Math.max(1, Math.min(5000, +partes["COUNT"] || 1)) : undefined;
  return {
    freq,
    intervalo: Math.max(1, +(partes["INTERVAL"] ?? 1) || 1),
    hasta,
    cuenta,
    porDia,
    porDiaMes: nums("BYMONTHDAY"),
    porMes: nums("BYMONTH"),
    otras: ["BYSETPOS", "BYWEEKNO", "BYYEARDAY", "BYHOUR", "BYMINUTE", "BYSECOND"].some((k) => k in partes),
  };
}

export function leerCalendario(entrada: string): Calendario {
  const ls = lineas(entrada);
  if (!ls.length || !/^BEGIN:VCALENDAR$/i.test(ls[0].trim())) {
    throw new Error("No es un calendario .ics (no empieza por BEGIN:VCALENDAR)");
  }
  const cal: Calendario = { eventos: [] };
  let ev: Partial<EventoIcs> & { excluidas: Momento[] } | null = null;
  let anidado = 0; // VALARM dentro de un VEVENT
  for (const l of ls) {
    const p = leerProp(l);
    if (!p) continue;
    if (p.nombre === "BEGIN") {
      const que = p.valor.trim().toUpperCase();
      if (que === "VEVENT" && !ev) ev = { excluidas: [], titulo: "", lugar: "", notas: "", cancelado: false };
      else if (ev) anidado++;
      continue;
    }
    if (p.nombre === "END") {
      const que = p.valor.trim().toUpperCase();
      if (ev && anidado > 0) anidado--;
      else if (ev && que === "VEVENT") {
        if (ev.inicio && ev.uid !== undefined) cal.eventos.push(ev as EventoIcs);
        ev = null;
      }
      continue;
    }
    if (!ev) {
      if (p.nombre === "X-WR-CALNAME" && !cal.nombre) cal.nombre = texto(p.valor);
      continue;
    }
    if (anidado > 0) continue;
    switch (p.nombre) {
      case "UID": ev.uid = p.valor.trim(); break;
      case "SUMMARY": ev.titulo = texto(p.valor); break;
      case "LOCATION": ev.lugar = texto(p.valor); break;
      case "DESCRIPTION": ev.notas = texto(p.valor); break;
      case "URL": {
        const url = p.valor.trim();
        if (/^https?:\/\//i.test(url) && !(ev.notas ?? "").includes(url)) ev.notas = `${ev.notas ? ev.notas + "\n\n" : ""}${url}`;
        break;
      }
      case "STATUS": ev.cancelado = p.valor.trim().toUpperCase() === "CANCELLED"; break;
      case "DTSTART": ev.inicio = leerMomento(p.valor, p.params) ?? undefined; break;
      case "DTEND": ev.fin = leerMomento(p.valor, p.params) ?? undefined; break;
      case "DURATION": ev.duracionSeg = leerDuracion(p.valor); break;
      case "RRULE": ev.regla = leerRegla(p.valor, p.params); break;
      case "RECURRENCE-ID": ev.recurrencia = leerMomento(p.valor, p.params) ?? undefined; break;
      case "EXDATE":
        for (const x of p.valor.split(",")) {
          const m = leerMomento(x, p.params);
          if (m) ev.excluidas.push(m);
        }
        break;
    }
  }
  // Sin UID (no debería pasar): uno estable a partir del contenido.
  for (const e of cal.eventos) if (!e.uid) e.uid = `${e.titulo}|${claveMomento(e.inicio)}`;
  return cal;
}

// ------------------------------------------------------------------ fechas y zonas

export function claveMomento(m: Momento): string {
  return m.tipo === "dia" ? m.f : `${m.f}T${dos(m.h)}${dos(m.m)}${dos(m.s)}@${m.zona}`;
}

function dos(n: number): string {
  return String(n).padStart(2, "0");
}

/** Días desde 1970-01-01 de una fecha yyyy-mm-dd (calendario civil, sin zonas). */
export function diaNum(f: string): number {
  const [a, m, d] = f.split("-").map(Number);
  return Math.floor(Date.UTC(a, m - 1, d) / 86400000);
}

export function fechaDe(n: number): string {
  return new Date(n * 86400000).toISOString().slice(0, 10);
}

/** 1 = lunes … 7 = domingo. */
export function diaSemana(f: string): number {
  return ((diaNum(f) + 3) % 7 + 7) % 7 + 1; // 1970-01-01 fue jueves
}

const formatos = new Map<string, Intl.DateTimeFormat>();

/** Desfase (ms) de una zona en un instante: hora local − UTC. */
function desfase(zona: string, instante: number): number {
  if (zona === "UTC") return 0;
  let fmt = formatos.get(zona);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: zona, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    formatos.set(zona, fmt);
  }
  const p: Record<string, number> = {};
  for (const x of fmt.formatToParts(new Date(instante))) if (x.type !== "literal") p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - instante;
}

/** Instante UTC (ms) de una hora local de una zona. */
export function aUtc(f: string, h: number, m: number, s: number, zona: string): number {
  const [a, me, d] = f.split("-").map(Number);
  const local = Date.UTC(a, me - 1, d, h, m, s);
  let t = local - desfase(zona, local);
  t = local - desfase(zona, t); // segunda vuelta para los cambios de hora
  return t;
}

/** Fecha y hora local en Madrid (la zona de la app) de un instante. */
export function enMadrid(ms: number): { f: string; h: number; m: number } {
  const l = new Date(ms + desfase(ZONA_APP, ms));
  return { f: l.toISOString().slice(0, 10), h: l.getUTCHours(), m: l.getUTCMinutes() };
}

function instante(m: Momento): number {
  return m.tipo === "dia" ? aUtc(m.f, 0, 0, 0, ZONA_APP) : aUtc(m.f, m.h, m.m, m.s, m.zona);
}

/** Día (en Madrid si tiene hora) en que cae un momento: así se guardan las excepciones. */
export function diaDe(m: Momento): string {
  return m.tipo === "dia" ? m.f : enMadrid(instante(m)).f;
}

// ------------------------------------------------------------------ repeticiones

function sumarMeses(f: string, meses: number, dia: number): string | null {
  const [a, m] = f.split("-").map(Number);
  const t = a * 12 + (m - 1) + meses;
  const an = Math.floor(t / 12), me = t % 12 + 1;
  const ultimo = new Date(Date.UTC(an, me, 0)).getUTCDate();
  if (dia > ultimo) return null; // 31 de un mes que no lo tiene: RFC 5545 lo salta
  return `${an}-${dos(me)}-${dos(dia)}`;
}

/** Días del mes [anio, mes] que cumplen BYDAY (con o sin ordinal) y BYMONTHDAY. */
function diasDelMes(anio: number, mes: number, r: Regla, diaBase: number): string[] {
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const todos: string[] = [];
  for (let d = 1; d <= ultimo; d++) todos.push(`${anio}-${dos(mes)}-${dos(d)}`);
  let res: string[];
  if (r.porDia.length) {
    res = [];
    for (const { n, d } of r.porDia) {
      const delDia = todos.filter((f) => diaSemana(f) === d);
      if (n === 0) res.push(...delDia);
      else {
        const x = n > 0 ? delDia[n - 1] : delDia[delDia.length + n];
        if (x) res.push(x);
      }
    }
  } else if (r.porDiaMes.length) {
    res = r.porDiaMes.map((n) => (n > 0 ? todos[n - 1] : todos[todos.length + n])).filter(Boolean) as string[];
  } else {
    res = diaBase <= ultimo ? [todos[diaBase - 1]] : [];
  }
  if (r.porDia.length && r.porDiaMes.length) res = res.filter((f) => r.porDiaMes.includes(+f.slice(8)));
  return [...new Set(res)].sort();
}

/**
 * Días en que empieza cada repetición, desde [inicio] (incluido) hasta [hastaDia] o [maximo] repeticiones.
 * Tiene en cuenta UNTIL y COUNT de la regla. No quita las excluidas (EXDATE): eso va aparte.
 */
export function diasDeRepeticion(inicio: string, r: Regla, hastaDia: string, maximo = 1000): string[] {
  const res: string[] = [];
  const limiteRegla = r.hasta ? diaDe(r.hasta) : undefined;
  const fin = limiteRegla && limiteRegla < hastaDia ? limiteRegla : hastaDia;
  const cuenta = r.cuenta ?? Infinity;
  const ini = diaNum(inicio);
  const [a0, m0, d0] = inicio.split("-").map(Number);
  let emitidas = 0;
  const meter = (f: string) => {
    if (f < inicio || emitidas >= cuenta) return;
    emitidas++; // COUNT cuenta también las que caen después del límite de despliegue
    if (f <= fin && res.length < maximo) res.push(f);
  };
  // Paramos al pasar del límite o tras muchas vueltas (reglas raras).
  for (let k = 0; k < 20000; k++) {
    let candidatos: string[] = [];
    if (r.freq === "DAILY") {
      candidatos = [fechaDe(ini + k * r.intervalo)];
    } else if (r.freq === "WEEKLY") {
      const lunes = ini - (diaSemana(inicio) - 1) + k * 7 * r.intervalo;
      const dias = r.porDia.length ? r.porDia.map((x) => x.d) : [diaSemana(inicio)];
      candidatos = [...new Set(dias)].sort().map((d) => fechaDe(lunes + d - 1));
    } else if (r.freq === "MONTHLY") {
      const t = (a0 * 12 + m0 - 1) + k * r.intervalo;
      candidatos = diasDelMes(Math.floor(t / 12), t % 12 + 1, r, d0);
    } else {
      const anio = a0 + k * r.intervalo;
      const meses = r.porMes.length ? r.porMes : [m0];
      for (const me of meses) {
        if (r.porDia.length || r.porDiaMes.length) candidatos.push(...diasDelMes(anio, me, r, d0));
        else {
          const f = sumarMeses(`${anio}-01-01`, me - 1, d0);
          if (f) candidatos.push(f);
        }
      }
      candidatos.sort();
    }
    if (r.freq === "MONTHLY" && r.porMes.length) candidatos = candidatos.filter((f) => r.porMes.includes(+f.slice(5, 7)));
    if (r.freq === "DAILY" && r.porDia.length) candidatos = candidatos.filter((f) => r.porDia.some((x) => x.d === diaSemana(f)));
    for (const f of candidatos) meter(f);
    const ultimo = candidatos.length ? candidatos[candidatos.length - 1] : fechaDe(ini + k);
    if (emitidas >= cuenta || res.length >= maximo || (ultimo > fin && k > 0)) break;
  }
  return res;
}

/** La regla tal como la entiende la app ('daily', 'weekly', 'weekly:1,3', 'monthly', 'yearly'), o null. */
export function reglaDeApp(r: Regla, inicio: string): string | null {
  if (r.intervalo !== 1 || r.otras) return null;
  switch (r.freq) {
    case "DAILY":
      return r.porDia.length || r.porDiaMes.length || r.porMes.length ? null : "daily";
    case "WEEKLY": {
      if (r.porDiaMes.length || r.porMes.length || r.porDia.some((x) => x.n !== 0)) return null;
      const dias = [...new Set(r.porDia.map((x) => x.d))].sort();
      if (dias.length === 0 || (dias.length === 1 && dias[0] === diaSemana(inicio))) return "weekly";
      // La app empieza la serie el día del inicio: tiene que ser uno de los elegidos.
      if (!dias.includes(diaSemana(inicio))) return null;
      return `weekly:${dias.join(",")}`;
    }
    case "MONTHLY": {
      if (r.porDia.length || r.porMes.length) return null;
      if (r.porDiaMes.length && !(r.porDiaMes.length === 1 && r.porDiaMes[0] === +inicio.slice(8))) return null;
      return "monthly";
    }
    case "YEARLY": {
      if (r.porDia.length || r.porDiaMes.length) return null;
      if (r.porMes.length && !(r.porMes.length === 1 && r.porMes[0] === +inicio.slice(5, 7))) return null;
      return "yearly";
    }
  }
  return null;
}

// ------------------------------------------------------------------ a filas de `events`

export type Fila = {
  id: string;
  user_id: string;
  calendar_id: string;
  title: string;
  location: string;
  notes: string;
  color: number;
  all_day: boolean;
  start_at: string | null;
  end_at: string | null;
  start_date: string | null;
  end_date: string | null;
  repeat: string;
  repeat_until: string | null;
  excluded_dates: string;
  alert_minutes: null;
  alarm: false;
};

/** UUID v5 (SHA-1) a partir de un texto: el mismo evento del .ics da siempre el mismo id. */
export async function uuidDe(nombre: string): Promise<string> {
  const ns = "6ba7b811-9dad-11d1-80b4-00c04fd430c8"; // espacio de nombres URL
  const nsBytes = ns.replace(/-/g, "").match(/../g)!.map((h) => parseInt(h, 16));
  const datos = new Uint8Array([...nsBytes, ...new TextEncoder().encode(nombre)]);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", datos)).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

export type Opciones = {
  calendarId: string;
  userId: string;
  color: number;
  /** Hoy (yyyy-mm-dd en Madrid): las repeticiones que hay que desplegar llegan hasta dos años después. */
  hoy: string;
  maxFilas?: number;
};

const recortar = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Las filas de `events` de un calendario leído. */
export async function aFilas(cal: Calendario, o: Opciones): Promise<Fila[]> {
  const max = o.maxFilas ?? 3000;
  const horizonte = fechaDe(diaNum(o.hoy) + 730);
  const filas: Fila[] = [];
  const vistos = new Set<string>();

  // Repeticiones cambiadas (RECURRENCE-ID): se quitan de su serie y van como eventos sueltos.
  const cambiadas = new Map<string, Momento[]>();
  for (const e of cal.eventos) {
    if (e.recurrencia) {
      const l = cambiadas.get(e.uid) ?? [];
      l.push(e.recurrencia);
      cambiadas.set(e.uid, l);
    }
  }

  const base = async (e: EventoIcs, clave: string) => ({
    id: await uuidDe(`${o.calendarId}|${e.uid}|${clave}`),
    user_id: o.userId,
    calendar_id: o.calendarId,
    title: recortar(e.titulo || "(Sin título)", 500),
    location: recortar(e.lugar, 500),
    notes: recortar(e.notas, 10000),
    color: o.color,
    alert_minutes: null,
    alarm: false as const,
  });

  for (const e of cal.eventos) {
    if (e.cancelado || filas.length >= max) continue;
    const todoElDia = e.inicio.tipo === "dia";

    // Duración del evento (días o milisegundos).
    let durDias = 0, durMs = 0;
    if (todoElDia) {
      if (e.fin) durDias = Math.max(0, diaNum(diaDe(e.fin)) - diaNum(e.inicio.f) - 1); // DTEND no se incluye
      else if (e.duracionSeg) durDias = Math.max(0, Math.ceil(e.duracionSeg / 86400) - 1);
    } else {
      const ini = instante(e.inicio);
      if (e.fin) durMs = Math.max(0, instante(e.fin) - ini);
      else if (e.duracionSeg) durMs = Math.max(0, e.duracionSeg * 1000);
    }

    // Una fila que empieza el día [f] (en la zona del evento) con su hora.
    const fila = async (f: string, clave: string, extra: Partial<Fila> = {}): Promise<Fila | null> => {
      const id = `${e.uid}|${clave}`;
      if (vistos.has(id)) return null;
      vistos.add(id);
      const b = await base(e, clave);
      if (todoElDia) {
        return {
          ...b, all_day: true, start_at: null, end_at: null,
          start_date: f, end_date: fechaDe(diaNum(f) + durDias),
          repeat: "none", repeat_until: null, excluded_dates: "", ...extra,
        };
      }
      const m = e.inicio as Extract<Momento, { tipo: "hora" }>;
      const ini = aUtc(f, m.h, m.m, m.s, m.zona);
      return {
        ...b, all_day: false,
        start_at: new Date(ini).toISOString(), end_at: new Date(ini + durMs).toISOString(),
        start_date: null, end_date: null,
        repeat: "none", repeat_until: null, excluded_dates: "", ...extra,
      };
    };

    if (e.recurrencia) {
      const f = await fila(e.inicio.f, `rec:${claveMomento(e.recurrencia)}`);
      if (f) filas.push(f);
      continue;
    }
    if (!e.regla) {
      const f = await fila(e.inicio.f, "unico");
      if (f) filas.push(f);
      continue;
    }

    const excluidas = new Set([...e.excluidas, ...(cambiadas.get(e.uid) ?? [])].map(diaDe));
    const nativa = reglaDeApp(e.regla, e.inicio.f);
    if (nativa) {
      // Una sola fila con la repetición; el fin (UNTIL o COUNT) va a repeat_until.
      let hasta: string | null = null;
      if (e.regla.cuenta !== undefined || e.regla.hasta) {
        const dias = diasDeRepeticion(e.inicio.f, e.regla, "9999-12-31", 5000);
        hasta = dias.length ? dias[dias.length - 1] : e.inicio.f;
      }
      // Las excepciones se guardan con el día de Madrid en que empieza la repetición.
      const exc = [...excluidas].sort().join(",");
      const f = await fila(e.inicio.f, "serie", { repeat: nativa, repeat_until: hasta, excluded_dates: exc });
      if (f) {
        if (!todoElDia && hasta) f.repeat_until = enMadrid(aUtc(hasta, (e.inicio as { h: number }).h, (e.inicio as { m: number }).m, 0, (e.inicio as { zona: string }).zona)).f;
        filas.push(f);
      }
      continue;
    }

    // Regla que la app no sabe repetir: cada repetición como evento suelto (hasta dos años vista).
    for (const d of diasDeRepeticion(e.inicio.f, e.regla, horizonte, 800)) {
      if (filas.length >= max) break;
      const f = await fila(d, `dia:${d}`);
      if (f && !excluidas.has(todoElDia ? d : enMadrid(Date.parse(f.start_at!)).f)) filas.push(f);
    }
  }
  return filas;
}
