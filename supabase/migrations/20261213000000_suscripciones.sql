-- Calendarios suscritos por enlace .ics (Canvas, Google, Outlook…).
-- Un calendario con source_url es una suscripción: la función «suscripciones» lee el enlace
-- (al crearla, cada hora con pg_cron y cuando la app lo pide) y deja sus eventos igual que en él.
-- Las apps no sincronizan estas columnas (no están en su esquema local): las leen aparte.

alter table public.calendars
  add column source_url text check (source_url is null or (length(source_url) <= 2000 and source_url ~ '^https?://')),
  add column source_synced_at timestamptz,
  add column source_error text;

create index calendars_suscripciones on public.calendars (source_synced_at)
  where source_url is not null and deleted_at is null;

-- Cada hora (minuto 7): la función actualiza las suscripciones que lleven más de 50 minutos sin leerse.
-- La dirección de las funciones está en Vault («url_funciones», p. ej. https://<ref>.supabase.co/functions/v1);
-- sin ese secreto (Supabase local, CI) no se programa nada.
create extension if not exists pg_net;
create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from vault.decrypted_secrets where name = 'url_funciones') then
    perform cron.schedule(
      'suscripciones-ics',
      '7 * * * *',
      $cron$
        select net.http_post(
          url := (select decrypted_secret from vault.decrypted_secrets where name = 'url_funciones') || '/suscripciones',
          body := '{"accion":"cron"}'::jsonb,
          headers := '{"Content-Type":"application/json"}'::jsonb,
          timeout_milliseconds := 120000
        );
      $cron$
    );
  end if;
end;
$$;
