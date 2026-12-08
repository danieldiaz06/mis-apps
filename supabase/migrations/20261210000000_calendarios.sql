-- Calendarios (Universidad, Entrenos, Personal...), como en Apple.
-- Cada evento puede pertenecer a uno (calendar_id); sin calendario usa su propio color.
-- El color del calendario se copia a sus eventos (lo hace la app al cambiarlo).

create table public.calendars (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  color integer not null default 0,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create trigger calendars_updated_at before insert or update on public.calendars
  for each row execute function public.asignar_updated_at();
create index calendars_user_updated on public.calendars (user_id, updated_at);

alter table public.calendars enable row level security;
alter table public.calendars force row level security;
create policy "calendars: leer las mías" on public.calendars for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "calendars: crear las mías" on public.calendars for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "calendars: cambiar las mías" on public.calendars for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.calendars from anon;
grant select, insert, update on public.calendars to authenticated;
alter publication supabase_realtime add table public.calendars;

alter table public.events add column calendar_id uuid;
