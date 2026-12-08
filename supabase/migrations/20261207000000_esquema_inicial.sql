-- Esquema inicial de Notas, Recordatorios y Calendario.
-- Reglas comunes:
--   * id uuid creado en el cliente.
--   * user_id = auth.uid() (por defecto y forzado por RLS).
--   * updated_at lo asigna SIEMPRE el servidor (trigger), nunca el cliente.
--   * Borrado lógico con deleted_at.

create or replace function public.asignar_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, new.updated_at);
  else
    new.created_at := old.created_at;
    new.user_id := old.user_id;
  end if;
  return new;
end;
$$;

-- ---------- Notas ----------
create table public.folders (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.notes (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  folder_id uuid,
  title text not null default '',
  content text not null default '',
  pinned boolean not null default false,
  trashed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ---------- Recordatorios ----------
create table public.reminder_lists (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  color integer not null default 0,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.reminders (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  list_id uuid,
  parent_id uuid,
  title text not null default '',
  notes text not null default '',
  priority smallint not null default 0 check (priority between 0 and 3),
  -- Con hora: due_at (UTC). Sin hora: due_date.
  due_date date,
  due_at timestamptz,
  repeat text not null default 'none' check (repeat in ('none', 'daily', 'weekly', 'monthly')),
  completed_at timestamptz,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (due_date is null or due_at is null)
);

-- ---------- Calendario ----------
create table public.events (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '',
  location text not null default '',
  notes text not null default '',
  color integer not null default 0,
  all_day boolean not null default false,
  -- Con hora: start_at/end_at (UTC). Todo el día: start_date/end_date (inclusive).
  start_at timestamptz,
  end_at timestamptz,
  start_date date,
  end_date date,
  repeat text not null default 'none' check (repeat in ('none', 'daily', 'weekly', 'monthly')),
  alert_minutes integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (
    (all_day and start_date is not null and end_date is not null and start_at is null and end_at is null)
    or (not all_day and start_at is not null and end_at is not null and start_date is null and end_date is null)
  )
);

-- ---------- Triggers, índices, RLS y Realtime ----------
do $$
declare
  t text;
begin
  foreach t in array array['folders', 'notes', 'reminder_lists', 'reminders', 'events'] loop
    execute format(
      'create trigger %1$s_updated_at before insert or update on public.%1$I
         for each row execute function public.asignar_updated_at()', t);
    execute format('create index %1$s_user_updated on public.%1$I (user_id, updated_at)', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy "%1$s: leer las mías" on public.%1$I for select to authenticated
         using ((select auth.uid()) = user_id)', t);
    execute format(
      'create policy "%1$s: crear las mías" on public.%1$I for insert to authenticated
         with check ((select auth.uid()) = user_id)', t);
    execute format(
      'create policy "%1$s: cambiar las mías" on public.%1$I for update to authenticated
         using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end;
$$;
-- No hay política de DELETE: el borrado es lógico (deleted_at).
