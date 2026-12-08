-- Recordatorios y eventos importantes que suenan como alarma.
alter table public.reminders add column alarm boolean not null default false;
alter table public.events add column alarm boolean not null default false;
