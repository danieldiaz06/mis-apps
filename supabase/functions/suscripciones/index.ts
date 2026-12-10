// Calendarios suscritos por enlace (.ics: Canvas, Google, Outlook, iCloud…).
// URL: https://<proyecto>.supabase.co/functions/v1/suscripciones
//
//   POST {accion:"crear", url, nombre?, color?}   (con la sesión de la app) → crea el calendario y lo importa
//   POST {accion:"actualizar", id?}               (con la sesión)           → vuelve a leer los suyos ahora
//   POST {accion:"cron"}                          (sin sesión, pg_cron)      → los de todos que lleven > 50 min
//
// Los eventos van a la tabla `events` del usuario, en su calendario, con ids fijos por evento del .ics:
// se actualizan solo los que cambian y se borran (deleted_at) los que desaparecen del enlace.
// Las apps los reciben por la sincronización normal y no dejan editarlos.

import { createClient } from "npm:@supabase/supabase-js@2";
import { aFilas, enMadrid, type Fila, leerCalendario } from "./ics.ts";

// Sin tipos generados del esquema: los tipos que deduce supabase-js de las consultas dinámicas
// no ayudan aquí (igual que en asistente/herramientas.ts).
// deno-lint-ignore no-explicit-any
const bd: any = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
};

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_SUSCRIPCIONES = 20;
const CADA_MIN = 50;

class ErrorUso extends Error {}

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

/** webcal:// → https://; solo http(s) y nunca direcciones locales o privadas. */
export function normalizarUrl(entrada: string): URL {
  let s = (entrada ?? "").trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, "https://");
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new ErrorUso("El enlace no es válido");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new ErrorUso("El enlace tiene que empezar por https:// o webcal://");
  if (u.username || u.password) throw new ErrorUso("El enlace no puede llevar usuario ni contraseña");
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const privada =
    h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") ||
    !h.includes(".") && !h.includes(":") ||
    /^(127|10|0)\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
    h === "::1" || /^f[cd]/.test(h) || /^fe80/.test(h) || h.startsWith("::ffff:");
  if (privada) throw new ErrorUso("Ese enlace no se puede usar");
  if (s.length > 2000) throw new ErrorUso("El enlace es demasiado largo");
  return u;
}

/** Descarga el .ics (siguiendo hasta 5 redirecciones, comprobando cada una). */
async function descargar(url: string): Promise<string> {
  let actual = normalizarUrl(url);
  for (let i = 0; i < 6; i++) {
    let r: Response;
    try {
      r = await fetch(actual, {
        redirect: "manual",
        headers: { "Accept": "text/calendar, text/plain;q=0.8, */*;q=0.5", "User-Agent": "Agenda (suscripciones de calendario)" },
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      throw new ErrorUso(`No se pudo descargar el calendario (${e instanceof Error ? e.message : e})`);
    }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      await r.body?.cancel();
      actual = normalizarUrl(new URL(r.headers.get("location")!, actual).toString());
      continue;
    }
    if (!r.ok) {
      await r.body?.cancel();
      throw new ErrorUso(r.status === 401 || r.status === 403 || r.status === 404
        ? `El enlace no da acceso al calendario (${r.status}). Comprueba que sea el enlace de suscripción.`
        : `El servidor del calendario respondió ${r.status}`);
    }
    const lector = r.body?.getReader();
    if (!lector) return "";
    const trozos: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) {
        await lector.cancel();
        throw new ErrorUso("El calendario es demasiado grande (más de 8 MB)");
      }
      trozos.push(value);
    }
    const todo = new Uint8Array(total);
    let o = 0;
    for (const t of trozos) {
      todo.set(t, o);
      o += t.length;
    }
    return new TextDecoder().decode(todo);
  }
  throw new ErrorUso("Demasiadas redirecciones");
}

type Cal = { id: string; user_id: string; name: string; color: number; source_url: string };

const CAMPOS = ["title", "location", "notes", "color", "all_day", "start_at", "end_at", "start_date", "end_date", "repeat",
  "repeat_until", "excluded_dates"] as const;

function mismo(a: Record<string, unknown>, b: Fila): boolean {
  if (a.deleted_at || a.trashed_at) return false;
  for (const k of CAMPOS) {
    const x = a[k] ?? null, y = (b as Record<string, unknown>)[k] ?? null;
    if ((k === "start_at" || k === "end_at") && x && y) {
      if (Date.parse(x as string) !== Date.parse(y as string)) return false;
    } else if ((x ?? "") !== (y ?? "")) return false;
  }
  return true;
}

/** Lee el enlace de un calendario y deja sus eventos igual que en él. */
async function sincronizar(cal: Cal, textoYa?: string): Promise<{ eventos: number; cambios: number; borrados: number }> {
  const ahora = new Date().toISOString();
  try {
    const texto = textoYa ?? await descargar(cal.source_url);
    const leido = leerCalendario(texto);
    const filas = await aFilas(leido, {
      calendarId: cal.id, userId: cal.user_id, color: cal.color, hoy: enMadrid(Date.now()).f,
    });

    const existentes = new Map<string, Record<string, unknown>>();
    for (let desde = 0;; desde += 1000) {
      const { data, error } = await bd.from("events")
        .select(`id,deleted_at,trashed_at,${CAMPOS.join(",")}`)
        .eq("user_id", cal.user_id).eq("calendar_id", cal.id)
        .range(desde, desde + 999);
      if (error) throw new Error(error.message);
      for (const e of (data ?? []) as Record<string, unknown>[]) existentes.set(e.id as string, e);
      if (!data || data.length < 1000) break;
    }

    const nuevos = new Set(filas.map((f) => f.id));
    const cambiar = filas.filter((f) => {
      const e = existentes.get(f.id);
      return !e || !mismo(e, f);
    });
    for (let i = 0; i < cambiar.length; i += 200) {
      const lote = cambiar.slice(i, i + 200).map((f) => ({ ...f, deleted_at: null, trashed_at: null }));
      const { error } = await bd.from("events").upsert(lote, { onConflict: "id" });
      if (error) throw new Error(error.message);
    }
    const quitar = [...existentes.values()].filter((e) => !e.deleted_at && !nuevos.has(e.id as string)).map((e) => e.id as string);
    for (let i = 0; i < quitar.length; i += 200) {
      const { error } = await bd.from("events").update({ deleted_at: ahora })
        .eq("user_id", cal.user_id).in("id", quitar.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
    await bd.from("calendars").update({ source_synced_at: ahora, source_error: null }).eq("id", cal.id);
    return { eventos: filas.length, cambios: cambiar.length, borrados: quitar.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await bd.from("calendars").update({ source_synced_at: ahora, source_error: msg.slice(0, 300) }).eq("id", cal.id);
    throw e;
  }
}

async function usuarioDe(req: Request): Promise<string | null> {
  const m = /^Bearer\s+(eyJ\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const { data, error } = await bd.auth.getUser(m[1]);
  if (error || !data.user) return null;
  return data.user.id;
}

const SELECT_CAL = "id,user_id,name,color,source_url";

async function atender(req: Request): Promise<Response> {
  let cuerpo: Record<string, unknown> = {};
  try {
    cuerpo = await req.json();
  } catch {
    // sin cuerpo: como cron
  }
  const accion = String(cuerpo.accion ?? "cron");
  const uid = await usuarioDe(req);

  if (accion === "cron") {
    const limite = new Date(Date.now() - CADA_MIN * 60000).toISOString();
    const { data, error } = await bd.from("calendars").select(SELECT_CAL)
      .not("source_url", "is", null).is("deleted_at", null)
      .or(`source_synced_at.is.null,source_synced_at.lt.${limite}`)
      .order("source_synced_at", { ascending: true, nullsFirst: true }).limit(40);
    if (error) throw new Error(error.message);
    let bien = 0, mal = 0;
    for (const c of (data ?? []) as Cal[]) {
      try {
        await sincronizar(c);
        bien++;
      } catch {
        mal++;
      }
    }
    return json({ actualizados: bien, con_error: mal });
  }

  if (!uid) return json({ error: "Hace falta iniciar sesión" }, 401);

  if (accion === "crear") {
    const url = normalizarUrl(String(cuerpo.url ?? "")).toString();
    const color = Math.max(0, Math.min(9, Math.trunc(Number(cuerpo.color ?? 0)) || 0));
    const { data: suyos, error: e1 } = await bd.from("calendars").select("id,source_url,sort_order")
      .eq("user_id", uid).is("deleted_at", null);
    if (e1) throw new Error(e1.message);
    if ((suyos ?? []).filter((c: Cal) => c.source_url).length >= MAX_SUSCRIPCIONES) {
      throw new ErrorUso(`Como mucho ${MAX_SUSCRIPCIONES} calendarios suscritos`);
    }
    if ((suyos ?? []).some((c: Cal) => c.source_url === url)) throw new ErrorUso("Ya estás suscrito a ese calendario");
    // Primero se comprueba que el enlace es un calendario de verdad.
    const texto = await descargar(url);
    let nombreIcs: string | undefined;
    try {
      nombreIcs = leerCalendario(texto).nombre;
    } catch (e) {
      throw new ErrorUso(e instanceof Error ? e.message : String(e));
    }
    const nombre = (String(cuerpo.nombre ?? "").trim() || nombreIcs || new URL(url).hostname).slice(0, 60);
    const orden = Math.max(-1, ...(suyos ?? []).map((c: { sort_order: unknown }) => Number(c.sort_order) || 0)) + 1;
    const cal: Cal = { id: crypto.randomUUID(), user_id: uid, name: nombre, color, source_url: url };
    const { error: e2 } = await bd.from("calendars").insert({ ...cal, sort_order: orden });
    if (e2) throw new Error(e2.message);
    const r = await sincronizar(cal, texto);
    return json({ id: cal.id, nombre, eventos: r.eventos });
  }

  if (accion === "actualizar") {
    let q = bd.from("calendars").select(SELECT_CAL).eq("user_id", uid).not("source_url", "is", null).is("deleted_at", null);
    if (cuerpo.id) q = q.eq("id", String(cuerpo.id));
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const res: Record<string, unknown>[] = [];
    for (const c of (data ?? []) as Cal[]) {
      try {
        res.push({ id: c.id, ...(await sincronizar(c)) });
      } catch (e) {
        res.push({ id: c.id, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return json({ calendarios: res });
  }

  return json({ error: "Acción no válida" }, 400);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Usa POST" }, 405);
  try {
    return await atender(req);
  } catch (e) {
    if (e instanceof ErrorUso) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: "Error del servidor" }, 500);
  }
});
