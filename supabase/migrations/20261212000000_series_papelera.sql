-- Repeticiones nuevas, excepciones en las series y papelera de eventos y recordatorios.
--   * repeat: además de none/daily/weekly/monthly, 'yearly' y 'weekly:1,3' (lunes y miércoles; 1 = lunes … 7 = domingo).
--   * events.excluded_dates: días quitados de la serie ('AAAA-MM-DD' separados por comas), «eliminar solo este».
--   * events.repeat_until: último día en que empieza una repetición (null = sin fin), «este y los siguientes».
--   * trashed_at: en la papelera (se recupera durante 30 días; luego la app pone deleted_at).

alter table public.events drop constraint events_repeat_check;
alter table public.reminders drop constraint reminders_repeat_check;

alter table public.events add constraint events_repeat_check
  check (repeat ~ '^(none|daily|weekly|monthly|yearly|weekly:[1-7](,[1-7]){0,6})$');
alter table public.reminders add constraint reminders_repeat_check
  check (repeat ~ '^(none|daily|weekly|monthly|yearly|weekly:[1-7](,[1-7]){0,6})$');

alter table public.events
  add column excluded_dates text not null default '' check (excluded_dates ~ '^(\d{4}-\d{2}-\d{2}(,\d{4}-\d{2}-\d{2})*)?$'),
  add column repeat_until date,
  add column trashed_at timestamptz;

alter table public.reminders add column trashed_at timestamptz;
