-- Conector para asistentes de IA (MCP).
-- Cada enlace lleva un token secreto. Aquí solo se guarda su huella SHA-256:
-- el token en claro se muestra una vez al crearlo y no se puede recuperar.
-- La función Edge «asistente» busca la huella y actúa solo sobre los datos de ese usuario.

create extension if not exists pgcrypto with schema extensions;

create table public.ai_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index ai_tokens_user on public.ai_tokens (user_id);

alter table public.ai_tokens enable row level security;
alter table public.ai_tokens force row level security;

create policy "ai_tokens: ver los míos" on public.ai_tokens for select to authenticated
  using ((select auth.uid()) = user_id);

-- Nadie lee ni escribe la tabla directamente salvo esa lectura (sin la huella).
revoke all on public.ai_tokens from anon, authenticated;
grant select (id, name, created_at, last_used_at, revoked_at) on public.ai_tokens to authenticated;

-- Crea un enlace y devuelve el token en claro (única vez que existe fuera del dispositivo).
create or replace function public.asistente_crear_enlace(p_nombre text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    raise exception 'Hace falta iniciar sesión';
  end if;
  if (select count(*) from public.ai_tokens where user_id = v_uid and revoked_at is null) >= 10 then
    raise exception 'Máximo 10 enlaces activos: quita alguno antes';
  end if;
  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.ai_tokens (user_id, name, token_hash)
  values (v_uid, left(coalesce(nullif(trim(p_nombre), ''), 'Asistente'), 60),
          encode(extensions.digest(v_token, 'sha256'), 'hex'));
  return v_token;
end;
$$;

-- Desactiva un enlace propio.
create or replace function public.asistente_revocar(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ai_tokens set revoked_at = now()
  where id = p_id and user_id = auth.uid() and revoked_at is null;
end;
$$;

revoke execute on function public.asistente_crear_enlace(text) from public, anon;
revoke execute on function public.asistente_revocar(uuid) from public, anon;
grant execute on function public.asistente_crear_enlace(text) to authenticated;
grant execute on function public.asistente_revocar(uuid) to authenticated;
