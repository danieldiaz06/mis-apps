// Fechas y horas en la zona de la app (Madrid), igual que en la app.
// - Fecha: "AAAA-MM-DD".
// - Fecha y hora local: "AAAA-MM-DDTHH:MM" (hora de Madrid).

export const ZONA = "Europe/Madrid";

const formato = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONA,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function partes(ms: number): Record<string, string> {
  const o: Record<string, string> = {};
  for (const p of formato.formatToParts(new Date(ms))) o[p.type] = p.value;
  return o;
}

/** Minutos que Madrid va por delante de UTC en ese instante. */
function desfase(ms: number): number {
  const s = Math.floor(ms / 1000) * 1000;
  const p = partes(s);
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - s) / 60000;
}

export function esFecha(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [a, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d));
  return t.getUTCFullYear() === a && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function esFechaHora(s: unknown): s is string {
  return typeof s === "string" &&
    /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([zZ]|[+-]\d{2}:?\d{2})?$/.test(s.trim());
}

/** Hora local de Madrid (o con zona explícita) → instante UTC ISO. */
export function aUtc(s: string): string {
  const t = s.trim().replace(" ", "T");
  if (/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?([zZ]|[+-]\d{2}:?\d{2})$/.test(t)) {
    const d = new Date(t);
    if (isNaN(+d)) throw new Error(`Fecha y hora no válida: «${s}».`);
    return d.toISOString();
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (!m || !esFecha(`${m[1]}-${m[2]}-${m[3]}`) || +m[4] > 23 || +m[5] > 59) {
    throw new Error(`Fecha y hora no válida: «${s}». Usa AAAA-MM-DDTHH:MM (hora de Madrid).`);
  }
  const ingenuo = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const d1 = desfase(ingenuo);
  let utc = ingenuo - d1 * 60000;
  const d2 = desfase(utc);
  if (d2 !== d1) utc = ingenuo - d2 * 60000;
  return new Date(utc).toISOString();
}

/** Instante UTC → "AAAA-MM-DDTHH:MM" en Madrid. */
export function local(iso: string): string {
  const p = partes(Date.parse(iso));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function fechaLocal(iso: string): string {
  return local(iso).slice(0, 10);
}

export function hoy(ahora = Date.now()): string {
  const p = partes(ahora);
  return `${p.year}-${p.month}-${p.day}`;
}

export function sumarDias(fecha: string, n: number): string {
  const [a, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

/** Suma meses conservando el día deseado; si no existe, el último del mes (31 → 30, 28/29). */
export function sumarMeses(fecha: string, n: number, diaDeseado?: number): string {
  const [a, m, d] = fecha.split("-").map(Number);
  const total = a * 12 + (m - 1) + n;
  const na = Math.floor(total / 12);
  const nm = total % 12;
  const ultimo = new Date(Date.UTC(na, nm + 1, 0)).getUTCDate();
  const dia = Math.min(diaDeseado ?? d, ultimo);
  return `${na}-${String(nm + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export function diaSemana(fecha: string): string {
  return DIAS[new Date(fecha + "T12:00:00Z").getUTCDay()];
}

/** 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'weekly:1,3' (1 = lunes … 7 = domingo). */
export type Repeticion = string;

/** Día de la semana ISO: 1 = lunes … 7 = domingo. */
export function diaIso(fecha: string): number {
  const d = new Date(fecha + "T12:00:00Z").getUTCDay();
  return d === 0 ? 7 : d;
}

/** Días de la semana de una repetición «weekly:1,3», o null si no es de ese tipo. */
export function diasDe(r: Repeticion): number[] | null {
  if (!r.startsWith("weekly:")) return null;
  const l = [...new Set(r.slice(7).split(",").map(Number).filter((x) => x >= 1 && x <= 7))].sort();
  return l.length > 1 ? l : null;
}

/** Normaliza: «weekly:» con un solo día es «weekly». */
export function normalizar(r: Repeticion): Repeticion {
  if (!r.startsWith("weekly:")) return r;
  const d = diasDe(r);
  return d ? `weekly:${d.join(",")}` : "weekly";
}

export function ocurrencia(ancla: string, r: Repeticion, n: number): string {
  const dias = diasDe(r);
  if (dias) {
    let f = ancla;
    let i = dias.includes(diaIso(ancla)) ? 0 : -1;
    while (i < n) {
      f = siguienteDiaDe(f, dias);
      i++;
    }
    return f;
  }
  switch (r) {
    case "daily":
      return sumarDias(ancla, n);
    case "weekly":
      return sumarDias(ancla, 7 * n);
    case "monthly":
      return sumarMeses(ancla, n, +ancla.slice(8, 10));
    case "yearly":
      return sumarMeses(ancla, 12 * n, +ancla.slice(8, 10));
    default:
      return ancla;
  }
}

function siguienteDiaDe(f: string, dias: number[]): string {
  let x = sumarDias(f, 1);
  while (!dias.includes(diaIso(x))) x = sumarDias(x, 1);
  return x;
}

/** Días quitados de una serie ("AAAA-MM-DD,AAAA-MM-DD"). */
export function excluidasDe(t: unknown): Set<string> {
  return new Set(String(t ?? "").split(",").map((x) => x.trim()).filter(Boolean));
}

/**
 * Fechas de inicio de las repeticiones que tocan [desde, hasta] (inclusive).
 * [limite]: último día en que puede empezar una repetición; [excluidas]: días quitados de la serie.
 */
export function ocurrenciasEnRango(
  ancla: string,
  r: Repeticion,
  desde: string,
  hasta: string,
  duracionDias = 0,
  limite: string | null = null,
  excluidas: Set<string> = new Set(),
): string[] {
  const res: string[] = [];
  if (limite && limite < hasta) hasta = limite;
  const vale = (f: string) => sumarDias(f, duracionDias) >= desde && !excluidas.has(f);
  if (r === "none" || !r) {
    if (ancla <= hasta && vale(ancla)) res.push(ancla);
    return res;
  }
  const dias = diasDe(r);
  if (dias) {
    let f = sumarDias(desde, -duracionDias);
    if (f < ancla) f = ancla;
    for (; f <= hasta; f = sumarDias(f, 1)) if (dias.includes(diaIso(f)) && vale(f)) res.push(f);
    return res;
  }
  const ini = sumarDias(desde, -duracionDias);
  let n = 0;
  if (ini > ancla) {
    const d = diasEntre(ancla, ini);
    n = r === "daily" ? d - 1 : r === "weekly" ? Math.floor(d / 7) - 1 : r === "yearly" ? Math.floor(d / 366) - 1 : Math.floor(d / 31) - 1;
    if (n < 0) n = 0;
  }
  for (let i = 0; i < 5000; i++, n++) {
    const f = ocurrencia(ancla, r, n);
    if (f > hasta) break;
    if (vale(f)) res.push(f);
  }
  return res;
}

/** Siguiente repetición estrictamente posterior a [actual]. */
export function siguiente(ancla: string, r: Repeticion, actual: string): string | null {
  if (r === "none" || !r) return null;
  const dias = diasDe(r);
  if (dias) return siguienteDiaDe(actual < ancla ? sumarDias(ancla, -1) : actual, dias);
  for (let n = 1; n < 100000; n++) {
    const f = ocurrencia(ancla, r, n);
    if (f > actual) return f;
  }
  return null;
}
