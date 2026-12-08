// Festivos (España + Comunidad de Madrid + Madrid capital) y días importantes.
// Es la misma lista que la app (packages/datos/lib/src/logica/festivos.dart): si cambias una, cambia la otra.

import { diaIso, sumarDias } from "./tiempo.ts";

export interface DiaEspecial {
  fecha: string;
  nombre: string;
  festivo: boolean;
}

const f2 = (n: number) => String(n).padStart(2, "0");
const fecha = (a: number, m: number, d: number) => `${a}-${f2(m)}-${f2(d)}`;

export function domingoDePascua(anio: number): string {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return fecha(anio, mes, dia);
}

/** Último [dia] (1 = lunes … 7 = domingo) del mes. */
function ultimo(anio: number, mes: number, dia: number): string {
  let x = sumarDias(fecha(mes === 12 ? anio + 1 : anio, mes === 12 ? 1 : mes + 1, 1), -1);
  while (diaIso(x) !== dia) x = sumarDias(x, -1);
  return x;
}

/** [n]-ésimo [dia] del mes. */
function enesimo(anio: number, mes: number, dia: number, n: number): string {
  let x = fecha(anio, mes, 1);
  while (diaIso(x) !== dia) x = sumarDias(x, 1);
  return sumarDias(x, 7 * (n - 1));
}

/** Calendarios laborales oficiales publicados (BOE y BOCM). */
const OFICIALES: Record<number, [number, number, string][]> = {
  2026: [
    [1, 1, "Año Nuevo"],
    [1, 6, "Epifanía del Señor (Reyes)"],
    [4, 2, "Jueves Santo"],
    [4, 3, "Viernes Santo"],
    [5, 1, "Fiesta del Trabajo"],
    [5, 2, "Fiesta de la Comunidad de Madrid"],
    [5, 15, "San Isidro (Madrid capital)"],
    [8, 15, "Asunción de la Virgen"],
    [10, 12, "Fiesta Nacional de España"],
    [11, 1, "Todos los Santos"],
    [11, 2, "Lunes siguiente a Todos los Santos"],
    [11, 9, "La Almudena (Madrid capital)"],
    [12, 6, "Día de la Constitución"],
    [12, 7, "Lunes siguiente al Día de la Constitución"],
    [12, 8, "Inmaculada Concepción"],
    [12, 25, "Navidad"],
  ],
  2027: [
    [1, 1, "Año Nuevo"],
    [1, 6, "Epifanía del Señor (Reyes)"],
    [3, 19, "San José"],
    [3, 25, "Jueves Santo"],
    [3, 26, "Viernes Santo"],
    [5, 1, "Fiesta del Trabajo"],
    [5, 15, "San Isidro (Madrid capital)"],
    [8, 15, "Asunción de la Virgen"],
    [8, 16, "Lunes siguiente a la Asunción"],
    [10, 12, "Fiesta Nacional de España"],
    [11, 1, "Todos los Santos"],
    [11, 9, "La Almudena (Madrid capital)"],
    [12, 6, "Día de la Constitución"],
    [12, 8, "Inmaculada Concepción"],
    [12, 25, "Navidad"],
  ],
};

export function festivosDe(anio: number): DiaEspecial[] {
  const of = OFICIALES[anio];
  if (of) return of.map(([m, d, nombre]) => ({ fecha: fecha(anio, m, d), nombre, festivo: true }));
  const p = domingoDePascua(anio);
  const l: [string, string][] = [
    [fecha(anio, 1, 1), "Año Nuevo"],
    [fecha(anio, 1, 6), "Epifanía del Señor (Reyes)"],
    [sumarDias(p, -3), "Jueves Santo"],
    [sumarDias(p, -2), "Viernes Santo"],
    [fecha(anio, 5, 1), "Fiesta del Trabajo"],
    [fecha(anio, 5, 2), "Fiesta de la Comunidad de Madrid"],
    [fecha(anio, 5, 15), "San Isidro (Madrid capital)"],
    [fecha(anio, 8, 15), "Asunción de la Virgen"],
    [fecha(anio, 10, 12), "Fiesta Nacional de España"],
    [fecha(anio, 11, 1), "Todos los Santos"],
    [fecha(anio, 11, 9), "La Almudena (Madrid capital)"],
    [fecha(anio, 12, 6), "Día de la Constitución"],
    [fecha(anio, 12, 8), "Inmaculada Concepción"],
    [fecha(anio, 12, 25), "Navidad"],
  ];
  return l.map(([f, nombre]) => ({ fecha: f, nombre, festivo: true }));
}

export function diasImportantesDe(anio: number): DiaEspecial[] {
  const p = domingoDePascua(anio);
  const l: [string, string][] = [
    [fecha(anio, 1, 5), "Noche de Reyes"],
    [fecha(anio, 2, 14), "San Valentín"],
    [sumarDias(p, -47), "Carnaval"],
    [fecha(anio, 3, 8), "Día de la Mujer"],
    [fecha(anio, 3, 19), "Día del Padre"],
    [ultimo(anio, 3, 7), "Cambio de hora: se adelanta 1 hora"],
    [sumarDias(p, -7), "Domingo de Ramos"],
    [p, "Domingo de Pascua"],
    [fecha(anio, 4, 23), "Día del Libro"],
    [enesimo(anio, 5, 7, 1), "Día de la Madre"],
    [ultimo(anio, 10, 7), "Cambio de hora: se retrasa 1 hora"],
    [fecha(anio, 10, 31), "Halloween"],
    [sumarDias(enesimo(anio, 11, 4, 4), 1), "Black Friday"],
    [fecha(anio, 12, 24), "Nochebuena"],
    [fecha(anio, 12, 28), "Día de los Inocentes"],
    [fecha(anio, 12, 31), "Nochevieja"],
  ];
  return l.map(([f, nombre]) => ({ fecha: f, nombre, festivo: false }));
}

/** Festivos y días importantes entre [desde] y [hasta] (inclusive), por fecha. */
export function diasEspeciales(desde: string, hasta: string): DiaEspecial[] {
  const res: DiaEspecial[] = [];
  for (let a = +desde.slice(0, 4); a <= +hasta.slice(0, 4); a++) res.push(...festivosDe(a), ...diasImportantesDe(a));
  return res.filter((d) => d.fecha >= desde && d.fecha <= hasta).sort((x, y) => x.fecha.localeCompare(y.fecha));
}
