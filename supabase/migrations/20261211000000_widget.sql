-- Enlace del widget del iPhone: un token como los del conector de IA, pero de solo lectura.
-- El widget lo usa para pedir sus datos a la función «asistente» (GET .../asistente/<token>/widget)
-- sin depender de la carpeta compartida (App Group), que Sideloadly no siempre activa.

alter table public.ai_tokens
  add column alcance text not null default 'ia' check (alcance in ('ia', 'widget'));

grant select (alcance) on public.ai_tokens to authenticated;

-- El límite de 10 enlaces cuenta solo los de IA.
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
  if (select count(*) from public.ai_tokens
      where user_id = v_uid and revoked_at is null and alcance = 'ia') >= 10 then
    raise exception 'Máximo 10 enlaces activos: quita alguno antes';
  end if;
  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.ai_tokens (user_id, name, token_hash)
  values (v_uid, left(coalesce(nullif(trim(p_nombre), ''), 'Asistente'), 60),
          encode(extensions.digest(v_token, 'sha256'), 'hex'));
  return v_token;
end;
$$;

-- Crea el enlace del widget y desactiva el anterior (solo hay uno activo por usuario).
create or replace function public.widget_crear_enlace()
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
  update public.ai_tokens set revoked_at = now()
  where user_id = v_uid and alcance = 'widget' and revoked_at is null;
  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.ai_tokens (user_id, name, token_hash, alcance)
  values (v_uid, 'Widget del iPhone', encode(extensions.digest(v_token, 'sha256'), 'hex'), 'widget');
  return v_token;
end;
$$;

revoke execute on function public.widget_crear_enlace() from public, anon;
grant execute on function public.widget_crear_enlace() to authenticated;
