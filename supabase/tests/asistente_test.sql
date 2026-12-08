-- Enlaces para asistentes de IA: solo el dueño los crea, ve (sin la huella) y desactiva.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email, aud, role)
values
  ('11111111-1111-1111-1111-111111111111', 'ana@example.com', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'luis@example.com', 'authenticated', 'authenticated');

-- Sin sesión no se puede crear ni leer.
set local role anon;
select throws_ok($$ select public.asistente_crear_enlace('x') $$, '42501', null, 'anon no puede crear enlaces');
select throws_ok($$ select count(*) from public.ai_tokens $$, '42501', null, 'anon no puede leer la tabla');

-- Ana crea un enlace.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select set_config('prueba.token', public.asistente_crear_enlace('Claude'), true);
select set_config('prueba.id', (select id::text from public.ai_tokens), true);

select ok(length(current_setting('prueba.token')) >= 40, 'el token es largo');
select is((select count(*)::int from public.ai_tokens), 1, 'Ana ve su enlace');
select is((select name from public.ai_tokens), 'Claude', 'con su nombre');
select throws_ok($$ select token_hash from public.ai_tokens $$, '42501', null, 'la huella no se puede leer');
select throws_ok(
  $$ insert into public.ai_tokens (name, token_hash) values ('a mano', 'abc') $$, '42501', null,
  'no se pueden insertar enlaces a mano');

-- La huella guardada es el SHA-256 del token (lo que compara la función Edge).
reset role;
select is(
  (select token_hash from public.ai_tokens),
  encode(extensions.digest(current_setting('prueba.token'), 'sha256'), 'hex'),
  'se guarda la huella SHA-256, no el token');
select is((select count(*)::int from public.ai_tokens where token_hash = current_setting('prueba.token')), 0, 'el token en claro no se guarda');

-- Luis no ve ni puede desactivar el enlace de Ana.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select is((select count(*)::int from public.ai_tokens), 0, 'Luis no ve enlaces de Ana');
select public.asistente_revocar(current_setting('prueba.id')::uuid);
reset role;
select is((select count(*)::int from public.ai_tokens where revoked_at is null), 1, 'Luis no puede desactivarlo');

-- Ana sí.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select public.asistente_revocar(current_setting('prueba.id')::uuid);
select is((select count(*)::int from public.ai_tokens where revoked_at is not null), 1, 'Ana lo desactiva');

select * from finish();
rollback;
