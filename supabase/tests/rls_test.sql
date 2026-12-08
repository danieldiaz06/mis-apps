-- Demuestra que un usuario no puede leer ni modificar filas de otro.
-- Se ejecuta con: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'ana@example.com', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'luis@example.com', 'authenticated', 'authenticated');

-- Ana crea una fila en cada tabla.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

insert into public.folders (id, name) values ('a0000000-0000-0000-0000-000000000001', 'Privada');
insert into public.notes (id, title, content) values ('a0000000-0000-0000-0000-000000000002', 'Secreto', 'texto');
insert into public.reminder_lists (id, name) values ('a0000000-0000-0000-0000-000000000003', 'Casa');
insert into public.calendars (id, name) values ('a0000000-0000-0000-0000-000000000006', 'Universidad');
insert into public.reminders (id, title) values ('a0000000-0000-0000-0000-000000000004', 'Pan');
insert into public.events (id, title, all_day, start_date, end_date)
  values ('a0000000-0000-0000-0000-000000000005', 'Médico', true, '2026-12-07', '2026-12-07');

select is((select count(*)::int from public.notes), 1, 'Ana ve su nota');
select is((select user_id from public.notes), '11111111-1111-1111-1111-111111111111'::uuid, 'user_id se asigna solo');

-- Luis intenta leer y modificar.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

select is((select count(*)::int from public.folders), 0, 'Luis no ve carpetas de Ana');
select is((select count(*)::int from public.notes), 0, 'Luis no ve notas de Ana');
select is((select count(*)::int from public.reminder_lists), 0, 'Luis no ve listas de Ana');
select is((select count(*)::int from public.calendars), 0, 'Luis no ve calendarios de Ana');
select is((select count(*)::int from public.reminders), 0, 'Luis no ve recordatorios de Ana');
select is((select count(*)::int from public.events), 0, 'Luis no ve eventos de Ana');

update public.notes set title = 'hackeada' where id = 'a0000000-0000-0000-0000-000000000002';
update public.reminders set title = 'hackeado' where id = 'a0000000-0000-0000-0000-000000000004';
update public.events set title = 'hackeado' where id = 'a0000000-0000-0000-0000-000000000005';
update public.folders set name = 'hackeada' where id = 'a0000000-0000-0000-0000-000000000001';
update public.reminder_lists set name = 'hackeada' where id = 'a0000000-0000-0000-0000-000000000003';
update public.calendars set name = 'hackeado' where id = 'a0000000-0000-0000-0000-000000000006';
delete from public.notes;

select throws_ok(
  $$ insert into public.notes (id, title, user_id)
     values ('b0000000-0000-0000-0000-000000000001', 'suplantada', '11111111-1111-1111-1111-111111111111') $$,
  '42501', null, 'Luis no puede crear filas a nombre de Ana');

select throws_ok(
  $$ insert into public.notes (id, title) values ('a0000000-0000-0000-0000-000000000002', 'pisada')
     on conflict (id) do update set title = excluded.title $$,
  '42501', null, 'Luis no puede sobrescribir la nota de Ana con upsert');

select lives_ok(
  $$ insert into public.notes (id, title) values ('b0000000-0000-0000-0000-000000000002', 'mía') $$,
  'Luis sí puede crear sus filas');
select is((select count(*)::int from public.notes), 1, 'Luis solo ve su propia nota');

-- Anónimo no ve nada.
set local role anon;
select throws_ok($$ select count(*) from public.notes $$, '42501', null, 'anon no tiene acceso');

-- Comprobación final como Ana: nada cambió.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select is((select title from public.notes where id = 'a0000000-0000-0000-0000-000000000002'), 'Secreto', 'La nota de Ana sigue intacta');
select is((select title from public.reminders), 'Pan', 'El recordatorio de Ana sigue intacto');
select is((select title from public.events), 'Médico', 'El evento de Ana sigue intacto');
select is((select name from public.folders), 'Privada', 'La carpeta de Ana sigue intacta');
select is((select name from public.reminder_lists), 'Casa', 'La lista de Ana sigue intacta');
select is((select name from public.calendars), 'Universidad', 'El calendario de Ana sigue intacto');
select is((select count(*)::int from public.notes), 1, 'Ana solo ve su nota, no la de Luis');

-- updated_at lo pone el servidor aunque el cliente mande otro valor.
update public.notes set title = 'Secreto 2', updated_at = '2000-01-01' where id = 'a0000000-0000-0000-0000-000000000002';
select ok((select updated_at > '2020-01-01' from public.notes), 'updated_at lo asigna el servidor');

-- Ana no puede pasar su fila a otro usuario.
update public.notes set user_id = '22222222-2222-2222-2222-222222222222' where id = 'a0000000-0000-0000-0000-000000000002';
select is((select user_id from public.notes where id = 'a0000000-0000-0000-0000-000000000002'),
  '11111111-1111-1111-1111-111111111111'::uuid, 'user_id no se puede cambiar');

-- RLS activo en todas las tablas.
reset role;
select is(
  (select count(*)::int from pg_tables where schemaname = 'public'
     and tablename in ('folders','notes','reminder_lists','reminders','events','calendars') and rowsecurity),
  6, 'RLS activado en las 6 tablas');
select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and cmd = 'DELETE'),
  0, 'No hay borrado físico desde la API');

select * from finish();
rollback;
