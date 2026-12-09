// Conector MCP de la Agenda para asistentes de IA (Claude, ChatGPT...).
// URL: https://<proyecto>.supabase.co/functions/v1/asistente/<token>
// Widget del iPhone (solo lectura): GET .../asistente/<token>/widget
// El token se crea en la app («Conectar una IA») y aquí solo se compara su huella SHA-256.
// Transporte: MCP «Streamable HTTP» sin estado, respuestas JSON (sin SSE).
//
// La clave de servidor (SUPABASE_SERVICE_ROLE_KEY) la pone Supabase en el entorno de la
// función; no está en el repositorio ni en las apps. Cada consulta filtra por el user_id
// al que pertenece el token (ver herramientas.ts).

import { createClient } from "npm:@supabase/supabase-js@2";
import { Agenda, ErrorUso, HERRAMIENTAS } from "./herramientas.ts";

const VERSIONES = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCCIONES =
  "Acceso a la Agenda personal del usuario: calendario (eventos), recordatorios (tareas) y notas. " +
  "Todas las horas son de Madrid (Europe/Madrid) y se escriben AAAA-MM-DDTHH:MM. " +
  "Para fechas relativas («mañana», «el viernes») usa la fecha de hoy que devuelve ver_agenda. " +
  "Antes de editar o borrar, localiza el elemento con ver_agenda, ver_recordatorios, ver_notas o buscar para obtener su id. " +
  "En eventos repetidos puedes cambiar o borrar solo una repetición, desde una en adelante o toda la serie (alcance + fecha). " +
  "Lo que se borra va a la papelera durante 30 días (ver_papelera, restaurar). " +
  "Las notas admiten Markdown e imágenes de internet. ver_agenda incluye los festivos de Madrid y días importantes. " +
  "Los cambios aparecen en las apps del usuario en unos segundos.";

const bd = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id",
};

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function huella(token: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

type Acceso = { uid: string; alcance: string };

/** Usuario y alcance («ia» o «widget») del token, o null si no vale o está revocado. */
async function usuarioDe(token: string): Promise<Acceso | null> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
  const { data, error } = await bd.from("ai_tokens").select("id,user_id,last_used_at,alcance")
    .eq("token_hash", await huella(token)).is("revoked_at", null).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  if (!data.last_used_at || Date.now() - Date.parse(data.last_used_at) > 10 * 60000) {
    await bd.from("ai_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  }
  return { uid: data.user_id as string, alcance: (data.alcance as string) ?? "ia" };
}

function tokenDe(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  if (m && !m[1].startsWith("eyJ")) return m[1];
  const partes = new URL(req.url).pathname.split("/").filter(Boolean);
  const i = partes.lastIndexOf("asistente");
  return i >= 0 && partes[i + 1] ? partes[i + 1] : "";
}

type Peticion = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

async function atender(p: Peticion, agenda: Agenda): Promise<unknown | null> {
  const esNotificacion = p.id === undefined || p.id === null;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: p.id, result });
  const fallo = (code: number, message: string) => ({ jsonrpc: "2.0", id: p.id ?? null, error: { code, message } });

  if (typeof p !== "object" || p === null || typeof p.method !== "string") {
    return fallo(-32600, "Petición no válida");
  }
  if (esNotificacion) return null; // notifications/initialized, cancelled...

  switch (p.method) {
    case "initialize": {
      const pedida = String(p.params?.protocolVersion ?? "");
      return ok({
        protocolVersion: VERSIONES.includes(pedida) ? pedida : VERSIONES[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "agenda", title: "Agenda", version: "1.1.0" },
        instructions: INSTRUCCIONES,
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: HERRAMIENTAS });
    case "tools/call": {
      const nombre = String(p.params?.name ?? "");
      const args = (p.params?.arguments ?? {}) as Record<string, unknown>;
      if (!HERRAMIENTAS.some((h) => h.name === nombre)) return fallo(-32602, `Herramienta desconocida: ${nombre}`);
      try {
        const r = await agenda.ejecutar(nombre, typeof args === "object" && args ? args : {});
        return ok({ content: [{ type: "text", text: JSON.stringify(r, null, 1) }] });
      } catch (e) {
        const msg = e instanceof ErrorUso ? e.message : "Error del servidor al ejecutar la herramienta. Inténtalo de nuevo.";
        if (!(e instanceof ErrorUso)) console.error(nombre, e);
        return ok({ content: [{ type: "text", text: msg }], isError: true });
      }
    }
    case "resources/list":
      return ok({ resources: [] });
    case "prompts/list":
      return ok({ prompts: [] });
    default:
      return fallo(-32601, `Método no disponible: ${p.method}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method === "GET" && new URL(req.url).pathname.replace(/\/+$/, "").endsWith("/widget")) {
    return await widget(req);
  }
  if (req.method !== "POST") {
    return new Response("Conector MCP de Agenda: usa POST (Streamable HTTP).", {
      status: 405,
      headers: { ...CORS, Allow: "POST, OPTIONS" },
    });
  }

  let acceso: Acceso | null;
  try {
    acceso = await usuarioDe(tokenDe(req));
  } catch (e) {
    console.error("token", e);
    return json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Error del servidor" } }, 500);
  }
  // El enlace del widget solo sirve para leer sus datos.
  const uid = acceso?.alcance === "ia" ? acceso.uid : null;
  if (!uid) {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Enlace no válido o desactivado. Crea uno nuevo en la app (Conectar una IA)." } }, 403);
  }

  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON no válido" } }, 400);
  }

  const agenda = new Agenda(bd, uid);
  if (Array.isArray(cuerpo)) {
    const r = (await Promise.all(cuerpo.map((p) => atender(p as Peticion, agenda)))).filter((x) => x !== null);
    return r.length ? json(r) : new Response(null, { status: 202, headers: CORS });
  }
  const r = await atender(cuerpo as Peticion, agenda);
  return r === null ? new Response(null, { status: 202, headers: CORS }) : json(r);
});

/** Datos del widget del iPhone (lo de los próximos 14 días). Vale cualquier enlace activo. */
async function widget(req: Request): Promise<Response> {
  try {
    const acceso = await usuarioDe(tokenDe(req));
    if (!acceso) return json({ error: "Enlace no válido o desactivado" }, 403);
    // ?tipo=recordatorios / ?tipo=notas: widgets de las apps separadas. Sin tipo: Agenda y Calendario.
    const tipo = new URL(req.url).searchParams.get("tipo");
    const agenda = new Agenda(bd, acceso.uid);
    const r = tipo === "recordatorios"
      ? await agenda.datosWidgetRecordatorios()
      : tipo === "notas"
      ? await agenda.datosWidgetNotas()
      : await agenda.datosWidget();
    return new Response(JSON.stringify(r), {
      headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (e) {
    console.error("widget", e);
    return json({ error: "Error del servidor" }, 500);
  }
}
