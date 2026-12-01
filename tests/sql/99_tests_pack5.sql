-- =====================================================================
-- METALPLAFER360 · PACK 5 · TRAMOS, EVENTOS DE VARIOS DÍAS Y MENCIONES
--
-- Lo que importa aquí:
--
--   · MEJORA 1 · que un proyecto admita VARIOS periodos por fase, con
--     huecos de verdad en medio; que los días del hueco NO salgan
--     ocupados; que editar o quitar uno no toque a los demás; que el
--     espejo de las columnas antiguas cuadre siempre; que las fechas
--     que ya existían se hayan convertido en tramos sin perder nada; que
--     los solapes se rechacen; que la planificación automática siga
--     funcionando y siga respetando lo puesto a mano; y que un
--     trabajador pueda ver los suyos y no pueda tocar ninguno;
--   · MEJORA 2 · que un evento «Otros» pueda durar varios días, cruzar
--     semanas, editarse y borrarse, y que sea UNA fila por tramo y no
--     varios eventos sueltos;
--   · MEJORA 4 · que la notificación de una mención lleve EL COMENTARIO
--     y su elemento, en los cuatro sitios donde se puede mencionar.
--
-- La MEJORA 3 (que «Otros» venga marcado al abrir el calendario) no
-- aparece: es una constante del navegador y se prueba en
-- «tests/unit/calendario.test.ts» y en «tests/e2e/pack5.mjs».
-- =====================================================================

\set ON_ERROR_STOP on


-- =====================================================================
\echo '== PACK 5 · LAS FECHAS QUE YA EXISTÍAN SE CONVIRTIERON EN TRAMOS'
-- =====================================================================

reset role; select test.as_server();

/*
  ESTA ES LA PRIMERA PRUEBA DEL PACK A PROPÓSITO: si la migración
  hubiera perdido una fecha, todo lo demás da igual.
*/
select test.ok('p5_migracion', 'Ningún proyecto con fechas se quedó sin tramos',
  not exists (
    select 1 from public.projects p
     where (p.fab_start is not null and not exists (
              select 1 from public.project_spans s
               where s.project_id = p.id and s.phase = 'fabricacion'))
        or (p.mont_start is not null and not exists (
              select 1 from public.project_spans s
               where s.project_id = p.id and s.phase = 'montaje'))),
  (select coalesce(string_agg(p.code, ', '), '(ninguno)') from public.projects p
    where p.fab_start is not null and not exists (
      select 1 from public.project_spans s
       where s.project_id = p.id and s.phase = 'fabricacion')));

select test.ok('p5_migracion', 'Y hay tantos tramos como fases planificadas había',
  (select count(*) from public.project_spans)
    = (select count(*) filter (where fab_start is not null)
            + count(*) filter (where mont_start is not null)
         from public.projects),
  (select format('%s tramos · %s fases con fecha',
                 (select count(*) from public.project_spans),
                 (select count(*) filter (where fab_start is not null)
                       + count(*) filter (where mont_start is not null)
                    from public.projects))));

-- EL ESPEJO CUADRA. Esta comprobación se repite al final del archivo,
-- después de haber movido tramos de todas las maneras.
select test.ok('p5_migracion', 'El espejo cuadra con los tramos, proyecto por proyecto',
  not exists (
    select 1 from public.projects p
      left join (select project_id, min(starts) d, max(ends) h
                   from public.project_spans where phase = 'fabricacion'
                  group by project_id) f on f.project_id = p.id
      left join (select project_id, min(starts) d, max(ends) h
                   from public.project_spans where phase = 'montaje'
                  group by project_id) m on m.project_id = p.id
     where p.fab_start  is distinct from f.d or p.fab_end  is distinct from f.h
        or p.mont_start is distinct from m.d or p.mont_end is distinct from m.h));

-- Y una observación que ya existía no se ha quedado por el camino.
insert into public.clients (id, kind, name, active)
values ('e5000000-0000-0000-0000-000000000001', 'empresa', 'Comunidad Pack Cinco', true)
on conflict (id) do nothing;

insert into public.projects (id, code, client_id, name, phase,
                             budget_hours_fab, fab_workers,
                             budget_hours_mont, mont_workers)
values ('e5000000-0000-0000-0000-00000000000a', 'PROY-PACK5-001',
        'e5000000-0000-0000-0000-000000000001', 'Barandilla en dos tandas',
        'fabricacion', 24, 1, 16, 1)
on conflict (id) do nothing;


-- =====================================================================
\echo '== PACK 5 · VARIOS PERIODOS POR FASE, CON SU HUECO'
-- =====================================================================

set role authenticated; select test.as_user(test.id('salvi'));

/*
  EL EJEMPLO DEL ENCARGO, LETRA POR LETRA: fabricación el 7, 8 y 9, y
  otra vez el 15, 16 y 17. Seis días de trabajo en dos periodos, con
  cinco días por medio en los que NO se trabaja en este proyecto.
*/
select test.setnote('p5_f1', (select id::text from public.add_project_span(
  'e5000000-0000-0000-0000-00000000000a', 'fabricacion',
  date '2027-06-07', date '2027-06-09', 'Primera tanda')));

select test.setnote('p5_f2', (select id::text from public.add_project_span(
  'e5000000-0000-0000-0000-00000000000a', 'fabricacion',
  date '2027-06-15', date '2027-06-17', 'Segunda tanda')));

select test.ok('p5_tramos', 'Un proyecto puede tener DOS periodos de fabricación',
  (select count(*) = 2 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000a' and phase = 'fabricacion'),
  (select count(*)::text from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000a' and phase = 'fabricacion'));

select test.ok('p5_tramos', 'Y el primero no se ha movido al añadir el segundo',
  (select starts = date '2027-06-07' and ends = date '2027-06-09'
          and note = 'Primera tanda'
     from public.project_spans where id = test.note('p5_f1')::uuid));

-- Y lo mismo con el montaje: el 21 y 22, y luego el 25 solo.
select test.setnote('p5_m1', (select id::text from public.add_project_span(
  'e5000000-0000-0000-0000-00000000000a', 'montaje',
  date '2027-06-21', date '2027-06-22', null)));
select test.setnote('p5_m2', (select id::text from public.add_project_span(
  'e5000000-0000-0000-0000-00000000000a', 'montaje',
  date '2027-06-25', date '2027-06-25', 'Remate')));

select test.ok('p5_tramos', 'Y dos periodos de montaje, uno de ellos de un solo día',
  (select count(*) = 2 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000a' and phase = 'montaje')
  and (select starts = ends from public.project_spans where id = test.note('p5_m2')::uuid));

/*
  LA COMPROBACIÓN QUE DA SENTIDO A TODO EL PACK.

  Los cinco días de en medio —del 10 al 14— NO pueden salir ocupados.
  Eso es lo que no se podía hacer con un solo intervalo: para incluir el
  15 había que estirar el final hasta ahí, y entonces el 10, 11, 12, 13
  y 14 aparecían trabajados sin serlo.
*/
select test.ok('p5_hueco', 'Los días del hueco NO salen ocupados',
  not exists (
    select 1 from public.v_calendar
     where kind = 'fabricacion'
       and project_id = 'e5000000-0000-0000-0000-00000000000a'
       and date between date '2027-06-10' and date '2027-06-14'),
  (select coalesce(string_agg(date::text, ', '), '(ninguno, bien)')
     from public.v_calendar
    where kind = 'fabricacion'
      and project_id = 'e5000000-0000-0000-0000-00000000000a'
      and date between date '2027-06-10' and date '2027-06-14'));

select test.ok('p5_hueco', 'Y los seis días de trabajo sí salen',
  (select count(*) = 6 from public.v_calendar
    where kind = 'fabricacion'
      and project_id = 'e5000000-0000-0000-0000-00000000000a'),
  (select count(*)::text from public.v_calendar
    where kind = 'fabricacion'
      and project_id = 'e5000000-0000-0000-0000-00000000000a'));

select test.ok('p5_hueco', 'Cada periodo es UNA pastilla independiente, con su identificador',
  (select count(*) = 2 and count(distinct id) = 2
     from public.v_calendar_spans
    where kind = 'fabricacion'
      and project_id = 'e5000000-0000-0000-0000-00000000000a'),
  (select coalesce(string_agg(starts || '→' || ends, ' | ' order by starts), '(nada)')
     from public.v_calendar_spans
    where kind = 'fabricacion'
      and project_id = 'e5000000-0000-0000-0000-00000000000a'));

-- Y NO se funden en un solo bloque del 7 al 17, que es lo que se pidió
-- expresamente que no pasara.
select test.ok('p5_hueco', 'Y no se funden en un bloque del 7 al 17',
  not exists (
    select 1 from public.v_calendar_spans
     where kind = 'fabricacion'
       and project_id = 'e5000000-0000-0000-0000-00000000000a'
       and starts = date '2027-06-07' and ends = date '2027-06-17'));

-- EL ESPEJO, en cambio, SÍ es el sobre: del 7 al 17. Es lo que se
-- decidió y lo que permite que no se toque nada de lo que ya lo leía.
select test.ok('p5_espejo', 'El espejo es el SOBRE de los tramos: del primero al último',
  (select fab_start = date '2027-06-07' and fab_end = date '2027-06-17'
          and mont_start = date '2027-06-21' and mont_end = date '2027-06-25'
     from public.projects where id = 'e5000000-0000-0000-0000-00000000000a'),
  (select format('fab %s→%s · mont %s→%s', fab_start, fab_end, mont_start, mont_end)
     from public.projects where id = 'e5000000-0000-0000-0000-00000000000a'));

select test.ok('p5_espejo', 'Y la observación del espejo es la del primer tramo',
  (select fab_note = 'Primera tanda'
     from public.projects where id = 'e5000000-0000-0000-0000-00000000000a'));

select test.ok('p5_espejo', 'Y la vista del trabajador dice cuántos periodos hay',
  (select fab_spans = 2 and mont_spans = 2 from public.worker_projects
    where id = 'e5000000-0000-0000-0000-00000000000a'),
  (select format('fab %s · mont %s', fab_spans, mont_spans)
     from public.worker_projects where id = 'e5000000-0000-0000-0000-00000000000a'));


\echo '== PACK 5 · EDITAR Y QUITAR UN PERIODO SIN TOCAR LOS DEMÁS'

-- Se mueve el SEGUNDO tramo y se comprueba que el primero sigue igual.
select public.update_project_span(test.note('p5_f2')::uuid,
  'e5000000-0000-0000-0000-00000000000a',
  date '2027-06-16', date '2027-06-18', 'Segunda tanda, corrida un día');

select test.ok('p5_editar', 'Editar un periodo lo cambia',
  (select starts = date '2027-06-16' and ends = date '2027-06-18'
     from public.project_spans where id = test.note('p5_f2')::uuid));

select test.ok('p5_editar', 'Y NO toca al otro periodo de la misma fase',
  (select starts = date '2027-06-07' and ends = date '2027-06-09'
          and note = 'Primera tanda'
     from public.project_spans where id = test.note('p5_f1')::uuid));

select test.ok('p5_editar', 'Ni a los del montaje',
  (select count(*) = 2 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000a' and phase = 'montaje'));

select test.ok('p5_editar', 'Y el espejo se entera del cambio',
  (select fab_end = date '2027-06-18'
     from public.projects where id = 'e5000000-0000-0000-0000-00000000000a'));

-- Arrastrar un tramo conserva su duración.
select public.move_project_span(test.note('p5_f1')::uuid, date '2027-06-01');
select test.ok('p5_editar', 'Arrastrar un periodo conserva lo que dura',
  (select starts = date '2027-06-01' and ends = date '2027-06-03'
     from public.project_spans where id = test.note('p5_f1')::uuid),
  (select format('%s → %s', starts, ends)
     from public.project_spans where id = test.note('p5_f1')::uuid));

-- Y quitar uno deja los demás en pie.
select public.delete_project_span(test.note('p5_m2')::uuid);

select test.ok('p5_quitar', 'Quitar un periodo lo quita',
  not exists (select 1 from public.project_spans where id = test.note('p5_m2')::uuid));

select test.ok('p5_quitar', 'Y el otro periodo de montaje sigue en pie',
  (select starts = date '2027-06-21' and ends = date '2027-06-22'
     from public.project_spans where id = test.note('p5_m1')::uuid));

select test.ok('p5_quitar', 'Y el espejo del montaje se recorta al que queda',
  (select mont_start = date '2027-06-21' and mont_end = date '2027-06-22'
     from public.projects where id = 'e5000000-0000-0000-0000-00000000000a'));

-- Quitar el ÚLTIMO tramo de una fase la deja sin fecha, no a medias.
select public.delete_project_span(test.note('p5_m1')::uuid);
select test.ok('p5_quitar', 'Al quitar el último, la fase se queda sin fecha',
  (select mont_start is null and mont_end is null and not mont_manual
     from public.projects where id = 'e5000000-0000-0000-0000-00000000000a'));


\echo '== PACK 5 · NADA DE SOLAPES'

select test.err('p5_solape', 'Dos periodos de la misma fase no pueden pisarse',
  $$select public.add_project_span('e5000000-0000-0000-0000-00000000000a',
      'fabricacion', date '2027-06-02', date '2027-06-05')$$, '23P01');

select test.ok('p5_solape', 'Y el intento no ha dejado nada a medias',
  (select count(*) = 2 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000a' and phase = 'fabricacion'));

-- Pero fases DISTINTAS sí pueden solaparse: fabricar y montar a la vez
-- es raro, no imposible, y hoy ya se permitía.
select test.ok('p5_solape', 'Fases distintas SÍ pueden solaparse',
  (select id is not null from public.add_project_span(
     'e5000000-0000-0000-0000-00000000000a', 'montaje',
     date '2027-06-02', date '2027-06-03')));

-- Y editar un tramo encima de otro también se rechaza.
select test.err('p5_solape', 'Editar un periodo encima de otro también se rechaza',
  format($$select public.update_project_span(%L, %L, %L, %L)$$,
         test.note('p5_f2'), 'e5000000-0000-0000-0000-00000000000a',
         date '2027-06-02', date '2027-06-05'), '23P01');

-- El final antes del inicio no entra por ningún camino.
select test.err('p5_solape', 'Y el final nunca puede ir antes del inicio',
  $$select public.add_project_span('e5000000-0000-0000-0000-00000000000a',
      'fabricacion', date '2027-07-10', date '2027-07-01')$$, '22023');


\echo '== PACK 5 · LAS FECHAS ESCRITAS A MANO SE ADOPTAN'

reset role; select test.as_server();

insert into public.projects (id, code, client_id, name, phase,
                             budget_hours_fab, fab_workers, fab_start, fab_end)
values ('e5000000-0000-0000-0000-00000000000b', 'PROY-PACK5-002',
        'e5000000-0000-0000-0000-000000000001', 'Reja escrita a mano',
        'preparacion', 16, 1, date '2027-08-02', date '2027-08-04')
on conflict (id) do nothing;

/*
  POR QUÉ ESTO HACE FALTA. El espejo va en un solo sentido, así que
  escribir «fab_start» no planificaría nada… y entonces una copia de
  seguridad restaurada —que trae «projects» pero no «project_spans»— se
  quedaría sin planificación. El disparador de adopción lo cierra.
*/
select test.ok('p5_adopcion', 'Escribir las fechas a mano crea el tramo',
  (select count(*) = 1 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000b'),
  (select count(*)::text from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000b'));

select test.ok('p5_adopcion', 'Con las fechas que se escribieron',
  (select starts = date '2027-08-02' and ends = date '2027-08-04'
     from public.project_spans where project_id = 'e5000000-0000-0000-0000-00000000000b'));

-- Las vistas del calendario filtran por quien pregunta, así que para
-- leerlas hay que ser administración y no el servidor.
set role authenticated; select test.as_user(test.id('salvi'));

select test.ok('p5_adopcion', 'Y el calendario lo pinta en sus tres días',
  (select count(*) = 3 from public.v_calendar
    where kind = 'fabricacion' and project_id = 'e5000000-0000-0000-0000-00000000000b'),
  (select count(*)::text from public.v_calendar
    where kind = 'fabricacion' and project_id = 'e5000000-0000-0000-0000-00000000000b'));

-- Poner la fecha en nulo quita los tramos de esa fase.
reset role; select test.as_server();
update public.projects set fab_start = null, fab_end = null
 where id = 'e5000000-0000-0000-0000-00000000000b';

select test.ok('p5_adopcion', 'Y poner la fecha en nulo los quita',
  not exists (select 1 from public.project_spans
               where project_id = 'e5000000-0000-0000-0000-00000000000b'));

-- Pero una fase QUE YA TIENE TRAMOS no se deja pisar desde las
-- columnas: los tramos son la verdad y el espejo vuelve a su sitio.
-- Las dos a la vez, que es lo que exige «projects_fab_span»: un tramo
-- del espejo o está entero o no está.
update public.projects set fab_start = date '2030-01-01', fab_end = date '2030-01-03'
 where id = 'e5000000-0000-0000-0000-00000000000a';

select test.ok('p5_adopcion', 'Escribir encima de una fase CON tramos no los cambia',
  (select count(*) = 2 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000a' and phase = 'fabricacion'));

select test.ok('p5_adopcion', 'Y el espejo vuelve a ser el sobre de los tramos',
  (select fab_start = date '2027-06-01'
     from public.projects where id = 'e5000000-0000-0000-0000-00000000000a'),
  (select fab_start::text from public.projects
    where id = 'e5000000-0000-0000-0000-00000000000a'));


\echo '== PACK 5 · LA PLANIFICACIÓN AUTOMÁTICA SIGUE FUNCIONANDO'

set role authenticated; select test.as_user(test.id('salvi'));

insert into public.projects (id, code, client_id, name, phase,
                             budget_hours_fab, fab_workers,
                             budget_hours_mont, mont_workers)
values ('e5000000-0000-0000-0000-00000000000c', 'PROY-PACK5-003',
        'e5000000-0000-0000-0000-000000000001', 'Puerta sin planificar',
        'preparacion', 24, 1, 8, 1)
on conflict (id) do nothing;

select public.plan_project('e5000000-0000-0000-0000-00000000000c', 'ambas');

select test.ok('p5_auto', 'La planificación automática crea un tramo por fase',
  (select count(*) = 2 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000c'),
  (select count(*)::text from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000c'));

select test.ok('p5_auto', 'Y los marca como automáticos, no como puestos a mano',
  (select bool_and(not manual) from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000c'));

select test.ok('p5_auto', 'Y el espejo dice que la fase NO está fijada a mano',
  (select not fab_manual and not mont_manual
     from public.projects where id = 'e5000000-0000-0000-0000-00000000000c'));

-- Volver a planificar NO duplica los tramos: rehace los suyos.
select public.plan_project('e5000000-0000-0000-0000-00000000000c', 'ambas');
select test.ok('p5_auto', 'Volver a planificar no duplica tramos',
  (select count(*) = 2 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000c'),
  (select count(*)::text from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000c'));

/*
  Y LO QUE NO PUEDE ROMPERSE: el automático RESPETA lo puesto a mano.
  Es la regla de siempre y ahora vive en cada tramo.
*/
select public.add_project_span('e5000000-0000-0000-0000-00000000000c',
  'fabricacion', date '2028-03-06', date '2028-03-08', 'A mano');

select test.ok('p5_auto', 'Un tramo a mano marca la fase como fijada',
  (select fab_manual from public.projects
    where id = 'e5000000-0000-0000-0000-00000000000c'));

select public.plan_project('e5000000-0000-0000-0000-00000000000c', 'fabricacion');

select test.ok('p5_auto', 'Y entonces el automático no vuelve a tocar esa fase',
  (select count(*) = 1 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000c'
      and phase = 'fabricacion' and manual
      and starts = date '2028-03-06'),
  (select coalesce(string_agg(starts || '→' || ends || case when manual then ' (mano)' else ' (auto)' end,
                              ' | ' order by starts), '(nada)')
     from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000c' and phase = 'fabricacion'));

-- Y soltar la fase la devuelve al automático.
select public.release_project_phase('e5000000-0000-0000-0000-00000000000c', 'fabricacion');
select test.ok('p5_auto', 'Soltar la fase la devuelve al cálculo automático',
  (select not fab_manual from public.projects
    where id = 'e5000000-0000-0000-0000-00000000000c'));

-- Y el hueco de un proyecto con dos tramos está LIBRE para el
-- automático: «find_free_slot» lee los tramos, no el sobre. Esto no se
-- programó: sale gratis al cambiar la vista, y conviene dejarlo fijado.
select test.ok('p5_auto', 'El hueco entre dos tramos está libre para el automático',
  not exists (
    select 1 from public.planned_spans
     where phase = 'fabricacion'
       and project_id = 'e5000000-0000-0000-0000-00000000000a'
       and starts <= date '2027-06-13' and ends >= date '2027-06-11'));


\echo '== PACK 5 · QUIÉN PUEDE TOCAR LOS TRAMOS'

reset role; select test.as_server();
insert into public.project_workers (project_id, worker_id)
values ('e5000000-0000-0000-0000-00000000000a', test.id('juan'))
on conflict do nothing;

set role authenticated; select test.as_user(test.id('juan'));

select test.ok('p5_permisos', 'Un trabajador ve los tramos de su proyecto',
  (select count(*) >= 2 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000a'),
  (select count(*)::text from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000a'));

select test.ok('p5_permisos', 'Y NO ve los de un proyecto que no es suyo',
  (select count(*) = 0 from public.project_spans
    where project_id = 'e5000000-0000-0000-0000-00000000000c'));

select test.err('p5_permisos', 'No puede añadir un tramo',
  $$select public.add_project_span('e5000000-0000-0000-0000-00000000000a',
      'fabricacion', date '2029-01-02')$$, '42501');

select test.err('p5_permisos', 'Ni editar uno',
  format($$select public.update_project_span(%L, %L, %L, %L)$$,
         test.note('p5_f1'), 'e5000000-0000-0000-0000-00000000000a',
         date '2029-01-02', date '2029-01-03'), '42501');

select test.err('p5_permisos', 'Ni quitarlo',
  format($$select public.delete_project_span(%L)$$, test.note('p5_f1')), '42501');

select test.err('p5_permisos', 'Ni arrastrarlo',
  format($$select public.move_project_span(%L, %L)$$,
         test.note('p5_f1'), date '2029-01-02'), '42501');

-- Y escribiendo en la tabla a pelo, tampoco.
select test.err('p5_permisos', 'Ni escribiendo en la tabla directamente',
  $$insert into public.project_spans (project_id, phase, starts, ends)
    values ('e5000000-0000-0000-0000-00000000000a', 'fabricacion',
            date '2029-02-01', date '2029-02-02')$$, '42501');

-- NADIE tiene borrado directo sobre la tabla: es la regla de la casa, y
-- por eso existe «delete_project_span».
select test.ok('p5_permisos', 'Nadie tiene «delete» directo sobre los tramos',
  not exists (
    select 1 from information_schema.role_table_grants
     where table_schema = 'public' and table_name = 'project_spans'
       and grantee in ('authenticated', 'anon') and privilege_type = 'DELETE'));

set role anon; select test.as_anon();
select test.err('p5_permisos', 'Y sin sesión no se ven',
  'select count(*) from public.project_spans', '42501');


-- =====================================================================
\echo '== PACK 5 · LOS EVENTOS «OTROS» DE VARIOS DÍAS'
-- =====================================================================

set role authenticated; select test.as_user(test.id('salvi'));

-- UN DÍA, como todos los de antes: sin fecha de final.
select test.setnote('p5_e1', (select id::text from public.save_calendar_note(
  null, date '2027-09-06', 'Revisión de la plegadora', 'La de 3 metros')));

select test.ok('p5_otros', 'Un evento de un día sigue sin fecha de final',
  (select end_day is null from public.calendar_notes where id = test.note('p5_e1')::uuid));

select test.ok('p5_otros', 'Y sale en un solo día',
  (select count(*) = 1 from public.v_calendar
    where kind = 'otro' and id = test.note('p5_e1')::uuid));

select test.ok('p5_otros', 'Con principio y final iguales en la vista por tramos',
  (select starts = ends and starts = date '2027-09-06'
     from public.v_calendar_spans where kind = 'otro' and id = test.note('p5_e1')::uuid));

-- VARIOS DÍAS: el ejemplo del encargo, del lunes 7 al miércoles 9.
select test.setnote('p5_e2', (select id::text from public.save_calendar_note(
  null, date '2027-09-07', 'Mantenimiento de maquinaria', null, null, date '2027-09-09')));

select test.ok('p5_otros', 'Un evento de varios días guarda su fecha de final',
  (select day = date '2027-09-07' and end_day = date '2027-09-09'
     from public.calendar_notes where id = test.note('p5_e2')::uuid));

select test.ok('p5_otros', 'Sale en TODOS sus días',
  (select count(*) = 3 from public.v_calendar
    where kind = 'otro' and id = test.note('p5_e2')::uuid),
  (select coalesce(string_agg(date::text, ', ' order by date), '(ninguno)')
     from public.v_calendar where kind = 'otro' and id = test.note('p5_e2')::uuid));

select test.ok('p5_otros', 'Y es UNA sola pastilla, no tres eventos',
  (select count(*) = 1 and min(starts) = date '2027-09-07' and min(ends) = date '2027-09-09'
     from public.v_calendar_spans
    where kind = 'otro' and id = test.note('p5_e2')::uuid));

-- CRUZANDO EL FIN DE SEMANA, que es el otro ejemplo del encargo: del
-- viernes 18 al lunes 21. Los días no laborables SÍ cuentan aquí.
select test.setnote('p5_e3', (select id::text from public.save_calendar_note(
  null, date '2027-09-17', 'Cierre de instalaciones', null, null, date '2027-09-20')));

select test.ok('p5_otros', 'Un evento que cruza el fin de semana sale los cuatro días',
  (select count(*) = 4 from public.v_calendar
    where kind = 'otro' and id = test.note('p5_e3')::uuid),
  (select coalesce(string_agg(date::text, ', ' order by date), '(ninguno)')
     from public.v_calendar where kind = 'otro' and id = test.note('p5_e3')::uuid));

-- EDITARLO actualiza EL MISMO evento, no crea copias.
select public.save_calendar_note(test.note('p5_e2')::uuid, date '2027-09-07',
  'Mantenimiento de maquinaria', 'Viene el técnico', null, date '2027-09-10');

select test.ok('p5_otros', 'Editarlo cambia el mismo evento, sin duplicar',
  (select count(*) = 1 from public.calendar_notes
    where title = 'Mantenimiento de maquinaria')
  and (select end_day = date '2027-09-10' and detail = 'Viene el técnico'
         from public.calendar_notes where id = test.note('p5_e2')::uuid));

select test.ok('p5_otros', 'Y ahora sale en cuatro días',
  (select count(*) = 4 from public.v_calendar
    where kind = 'otro' and id = test.note('p5_e2')::uuid));

-- Volver a dejarlo en un día quita la fecha de final.
select public.save_calendar_note(test.note('p5_e2')::uuid, date '2027-09-07',
  'Mantenimiento de maquinaria', 'Viene el técnico', null, null);
select test.ok('p5_otros', 'Y se puede volver a dejar en un solo día',
  (select end_day is null from public.calendar_notes where id = test.note('p5_e2')::uuid));

-- El final antes del inicio se rechaza.
select test.err('p5_otros', 'El final no puede ir antes del inicio',
  $$select public.save_calendar_note(null, date '2027-10-10', 'Al revés',
      null, null, date '2027-10-01')$$, '22023');

-- Y se borra.
select public.delete_calendar_note(test.note('p5_e3')::uuid);
select test.ok('p5_otros', 'Y se borra',
  not exists (select 1 from public.calendar_notes where id = test.note('p5_e3')::uuid));

set role authenticated; select test.as_user(test.id('juan'));
select test.err('p5_otros', 'Un trabajador no crea eventos del calendario',
  $$select public.save_calendar_note(null, date '2027-09-06', 'Lo que sea')$$, '42501');


-- =====================================================================
\echo '== PACK 5 · LA MENCIÓN LLEVA AL COMENTARIO'
-- =====================================================================

set role authenticated; select test.as_user(test.id('salvi'));

/*
  EN UN PROYECTO. Este era el caso roto: antes el aviso de una mención
  en un proyecto se mandaba con «p_order» en nulo, así que llegaba SIN
  DESTINO NINGUNO y en pantalla no se podía ni pulsar.
*/
select test.setnote('p5_c1', (select id::text from public.post_comment(
  'Juan, confirma las medidas antes de seguir', null,
  'e5000000-0000-0000-0000-00000000000a', null, null, null, null,
  array[test.id('juan')])));

reset role; select test.as_server();

select test.ok('p5_mencion', 'La mención en un PROYECTO avisa al mencionado',
  (select count(*) = 1 from public.notifications
    where user_id = test.id('juan') and comment_id = test.note('p5_c1')::uuid));

select test.ok('p5_mencion', 'Y el aviso lleva EL COMENTARIO y EL PROYECTO',
  (select comment_id = test.note('p5_c1')::uuid
          and project_id = 'e5000000-0000-0000-0000-00000000000a'
     from public.notifications
    where user_id = test.id('juan') and comment_id = test.note('p5_c1')::uuid),
  (select format('comentario %s · proyecto %s · parte %s · ficha %s · obra %s',
                 comment_id, project_id, report_id, ficha_id, work_id)
     from public.notifications
    where user_id = test.id('juan') and comment_id = test.note('p5_c1')::uuid));

-- EN UN PRESUPUESTO O AVISO DE CLIENTE.
insert into public.fichas (id, type, status, client_id, title, assigned_to)
values ('e5000000-0000-0000-0000-00000000000d', 'aviso', 'pendiente',
        'e5000000-0000-0000-0000-000000000001', 'La puerta no cierra', test.id('juan'))
on conflict (id) do nothing;

set role authenticated; select test.as_user(test.id('salvi'));
select test.setnote('p5_c2', (select id::text from public.post_comment(
  'Juan, mira si es el cierre', 'e5000000-0000-0000-0000-00000000000d',
  null, null, null, null, null, array[test.id('juan')])));

reset role; select test.as_server();
select test.ok('p5_mencion', 'La mención en un AVISO lleva el comentario y el aviso',
  (select ficha_id = 'e5000000-0000-0000-0000-00000000000d'
          and comment_id = test.note('p5_c2')::uuid
     from public.notifications where comment_id = test.note('p5_c2')::uuid));

-- EN UN PARTE DE TRABAJO, que es el único que ya llevaba destino.
insert into public.work_reports (id, code, worker_id, project_id, work_type,
                                 work_date, status)
values ('e5000000-0000-0000-0000-00000000000e', 'PT-PACK5-001', test.id('juan'),
        'e5000000-0000-0000-0000-00000000000a', 'fabricacion', current_date, 'borrador')
on conflict (id) do nothing;

set role authenticated; select test.as_user(test.id('salvi'));
select test.setnote('p5_c3', (select id::text from public.post_comment(
  'Juan, te faltan las horas', null, null, null,
  'e5000000-0000-0000-0000-00000000000e', null, null, array[test.id('juan')])));

reset role; select test.as_server();
select test.ok('p5_mencion', 'La mención en un PARTE sigue llevando el parte, y ahora el comentario',
  (select report_id = 'e5000000-0000-0000-0000-00000000000e'
          and comment_id = test.note('p5_c3')::uuid
     from public.notifications where comment_id = test.note('p5_c3')::uuid));

-- EN UNA OBRA. Tampoco tenía destino: ni siquiera existía la columna.
insert into public.works (id, code, client_id, name)
values ('e5000000-0000-0000-0000-00000000000f', 'OBRA-PACK5-001',
        'e5000000-0000-0000-0000-000000000001', 'Obra del Pack 5')
on conflict (id) do nothing;

/*
  A UNA OBRA SOLO SE PUEDE MENCIONAR A ADMINISTRACIÓN, y eso no es cosa
  de este pack: una obra no tiene trabajadores asignados, así que
  «comment_mention_candidates» solo ofrece administradores. En el juego
  de pruebas hay UNO —salvi—, que además es quien escribe, así que hace
  falta un segundo. Se asciende a Montse para esta prueba y se la deja
  como estaba justo después.
*/
reset role; select test.as_server();
update public.profiles set role = 'admin' where id = test.id('montse');

set role authenticated; select test.as_user(test.id('salvi'));
select test.setnote('p5_c4', (select id::text from public.post_comment(
  'Montse, repasa los extras', null, null, null, null,
  'e5000000-0000-0000-0000-00000000000f', null, array[test.id('montse')])));

reset role; select test.as_server();
update public.profiles set role = 'worker' where id = test.id('montse');

reset role; select test.as_server();
select test.ok('p5_mencion', 'Y la mención en una OBRA ya tiene destino',
  (select work_id = 'e5000000-0000-0000-0000-00000000000f'
          and comment_id = test.note('p5_c4')::uuid
     from public.notifications where comment_id = test.note('p5_c4')::uuid),
  (select format('obra %s · comentario %s', work_id, comment_id)
     from public.notifications where comment_id = test.note('p5_c4')::uuid));

-- UN COMENTARIO SIN MENCIÓN se comporta como siempre: avisa por el
-- camino de antes y NO lleva comentario. Esto es lo que demuestra que
-- no se ha cambiado el camino que ya funcionaba.
set role authenticated; select test.as_user(test.id('salvi'));
select public.post_comment('Un comentario de los de siempre', null, null, null,
  'e5000000-0000-0000-0000-00000000000e', null, null, '{}');

reset role; select test.as_server();
select test.ok('p5_mencion', 'Un comentario SIN mención no cambia de camino',
  (select comment_id is null and report_id = 'e5000000-0000-0000-0000-00000000000e'
     from public.notifications
    where user_id = test.id('juan') and body like '%de los de siempre%'));

-- Y SI EL COMENTARIO DESAPARECE, el aviso sobrevive y sigue abriendo su
-- elemento. Es lo que permite enseñar un mensaje en vez de un hueco.
delete from public.comments where id = test.note('p5_c1')::uuid;

select test.ok('p5_mencion', 'Si el comentario desaparece, el aviso sobrevive',
  exists (select 1 from public.notifications
           where user_id = test.id('juan')
             and project_id = 'e5000000-0000-0000-0000-00000000000a'
             and comment_id is null));

-- Mencionar a quien no puede ver el comentario se sigue rechazando.
set role authenticated; select test.as_user(test.id('salvi'));
select test.err('p5_mencion', 'Y seguir sin poder mencionar a quien no lo puede leer',
  format($$select public.post_comment('No deberías ver esto', null, %L,
            null, null, null, null, array[%L::uuid])$$,
         'e5000000-0000-0000-0000-00000000000c', test.id('pedro')), '42501');


-- =====================================================================
\echo '== PACK 5 · Y EL ESPEJO SIGUE CUADRANDO DESPUÉS DE TODO ESTO'
-- =====================================================================

reset role; select test.as_server();

/*
  LA MISMA COMPROBACIÓN DEL PRINCIPIO, repetida al final a propósito.
  Entre las dos se ha añadido, editado, arrastrado y borrado tramos, se
  ha planificado automáticamente, se ha soltado una fase y se han
  escrito fechas a mano. Si alguno de esos caminos dejara el espejo
  descuadrado, esto lo caza.
*/
select test.ok('p5_espejo', 'El espejo cuadra con los tramos después de todos los cambios',
  not exists (
    select 1 from public.projects p
      left join (select project_id, min(starts) d, max(ends) h, bool_or(manual) m
                   from public.project_spans where phase = 'fabricacion'
                  group by project_id) f on f.project_id = p.id
      left join (select project_id, min(starts) d, max(ends) h, bool_or(manual) m
                   from public.project_spans where phase = 'montaje'
                  group by project_id) mt on mt.project_id = p.id
     where p.fab_start  is distinct from f.d
        or p.fab_end    is distinct from f.h
        or p.fab_manual is distinct from coalesce(f.m, false)
        or p.mont_start is distinct from mt.d
        or p.mont_end   is distinct from mt.h
        or p.mont_manual is distinct from coalesce(mt.m, false)),
  (select coalesce(string_agg(p.code, ', '), '(todos cuadran)')
     from public.projects p
     left join (select project_id, min(starts) d, max(ends) h
                  from public.project_spans where phase = 'fabricacion'
                 group by project_id) f on f.project_id = p.id
    where p.fab_start is distinct from f.d or p.fab_end is distinct from f.h));

-- Y ningún tramo se ha quedado sin proyecto ni con fechas al revés.
select test.ok('p5_espejo', 'Ningún tramo se ha quedado huérfano ni del revés',
  not exists (
    select 1 from public.project_spans s
     where s.ends < s.starts
        or not exists (select 1 from public.projects p where p.id = s.project_id)));
