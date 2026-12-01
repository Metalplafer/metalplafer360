-- =====================================================================
-- METALPLAFER360 · PACK 5
--
-- Cuatro mejoras. Tres tocan la base de datos; la cuarta —que «Otros»
-- venga marcado al abrir el calendario— es una línea del navegador y no
-- aparece aquí.
--
--   BLOQUE A · MEJORA 1 · varios periodos de fabricación y de montaje
--              por proyecto, con huecos entre ellos.
--   BLOQUE B · MEJORA 2 · los eventos «Otros» pueden durar varios días.
--   BLOQUE C · las dos vistas del calendario, regeneradas una vez que A
--              y B están puestos.
--   BLOQUE D · MEJORA 4 · la notificación de una mención lleva AL
--              COMENTARIO.
--
--
-- LA DECISIÓN QUE MANDA EN TODO EL BLOQUE A: DÓNDE ESTÁ LA VERDAD
--
-- A partir de este archivo, la planificación de un proyecto vive en la
-- tabla nueva «project_spans». Una fila por tramo.
--
-- «projects.fab_start», «fab_end», «mont_start», «mont_end»,
-- «fab_manual», «mont_manual», «fab_note» y «mont_note» SE QUEDAN, pero
-- dejan de ser donde se escribe: pasan a ser UN ESPEJO que mantiene un
-- disparador. El espejo es el SOBRE de los tramos:
--
--     fab_start  = el inicio del primer tramo
--     fab_end    = el final del último
--     fab_manual = ¿hay algún tramo puesto a mano?
--     fab_note   = la observación del primer tramo
--
-- POR QUÉ UN ESPEJO Y NO RETIRARLAS. Esas columnas las leen hoy la
-- vista del trabajador («worker_projects»), el resumen de las obras
-- («work_summary»), los informes y el orden de los proyectos por lo que
-- toca antes. Retirarlas obligaba a BORRAR Y RECREAR vistas —«create or
-- replace view» no deja quitar columnas— y a tocar media docena de
-- pantallas que hoy funcionan. Con el espejo, nada de eso se entera.
--
-- LO QUE EL ESPEJO NO PUEDE CONTAR: el hueco. Un proyecto con
-- fabricación del 7 al 9 y del 15 al 17 tiene «fab_start = 7» y
-- «fab_end = 17», y quien lea solo las columnas verá «del 7 al 17». Por
-- eso el calendario y la ficha del proyecto leen LOS TRAMOS, y las
-- columnas se quedan para lo que de verdad necesita un sobre: ordenar
-- proyectos y pintar la barra de una obra, que ya iba de la primera
-- fecha a la última.
--
-- LO QUE SALE GRATIS: «find_free_slot» —el hueco que busca la
-- planificación automática— ya leía «planned_spans» y no las columnas.
-- Al pasar esa vista a los tramos, los huecos pasan a estar de verdad
-- libres para el automático, sin tocar ni una línea de esa función.
--
--
-- QUÉ NO HACE ESTE ARCHIVO:
--   · no pierde ni una fecha ni una observación: las que ya existen se
--     convierten en el primer tramo de cada fase (apartado A.4);
--   · no borra ni modifica ningún otro dato;
--   · no desactiva ninguna política ni amplía permisos sin decirlo;
--   · no toca ninguna migración anterior.
--
-- SE PUEDE EJECUTAR VARIAS VECES SIN HACER DAÑO.
-- EJECUTAR EL ARCHIVO COMPLETO DE UNA VEZ.
-- =====================================================================


-- =====================================================================
-- BLOQUE A · MEJORA 1 · VARIOS TRAMOS POR PROYECTO Y FASE
-- =====================================================================


-- ---------------------------------------------------------------------
-- A.1) LA TABLA
--
-- POR QUÉ HACE FALTA UNA TABLA. Cuatro columnas en «projects» solo
-- pueden guardar un intervalo por fase, y lo que se pide es justo lo
-- contrario: varios intervalos independientes, con días sin trabajo
-- entre medias. Eso no se puede representar en un intervalo por mucho
-- que se estire; estirarlo es exactamente lo que se pidió no hacer
-- («no quiero tener que ampliar artificialmente un único intervalo»).
--
-- «on delete cascade»: los tramos son del proyecto. Si el proyecto se
-- elimina, su planificación se va con él, que es lo que ya pasaba
-- cuando vivía en sus propias columnas.
--
-- «manual» es POR TRAMO, no por fase. Un tramo nace a mano si lo creó
-- una persona y automático si lo colocó «plan_project». Es lo que
-- permite que la planificación automática rehaga lo suyo sin tocar lo
-- que alguien puso a dedo.
-- ---------------------------------------------------------------------
create table if not exists public.project_spans (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  phase      text not null check (phase in ('fabricacion', 'montaje')),
  starts     date not null,
  ends       date not null,
  note       text check (length(coalesce(note, '')) <= 500),
  manual     boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_spans_orden check (ends >= starts)
);

comment on table public.project_spans is
  'Los periodos planificados de un proyecto. Varios por fase, con huecos entre ellos. ES LA FUENTE DE VERDAD de la planificación: las columnas «fab_start/fab_end/mont_start/mont_end» de «projects» son su espejo.';
comment on column public.project_spans.manual is
  'Lo puso una persona (true) o la planificación automática (false). El automático solo rehace los suyos.';
comment on column public.project_spans.note is
  'Observación DE ESTE TRAMO, no del proyecto entero.';

-- La columna de clave ajena va PRIMERA y el índice no es parcial, que
-- es lo que exige la regla de la casa («70_tests_fase7.sql», prueba
-- «indices»). Las otras dos columnas detrás, para listar los tramos de
-- una fase en orden sin volver a la tabla.
create index if not exists project_spans_proyecto_idx
  on public.project_spans (project_id, phase, starts);
create index if not exists project_spans_creador_idx
  on public.project_spans (created_by);
-- Y este es el que usa el calendario y «find_free_slot»: por fase y
-- fechas, sin importar de qué proyecto son.
create index if not exists project_spans_fechas_idx
  on public.project_spans (phase, starts, ends);

drop trigger if exists project_spans_touch on public.project_spans;
create trigger project_spans_touch before update on public.project_spans
  for each row execute function public.trg_touch_updated_at();


-- ---------------------------------------------------------------------
-- A.2) EL ESPEJO
--
-- Recalcula las cuatro columnas de «projects» a partir de los tramos.
-- Se llama desde un disparador, así que nadie tiene que acordarse.
--
-- EL «where» DEL FINAL NO ES UN ADORNO: sin él, cada cambio de un tramo
-- escribiría en «projects» aunque el sobre no cambiara, y «projects»
-- tiene «zz_audit» (archivo 02) y «touch_updated_at». Con él, mover un
-- tramo que no cambia el sobre no deja una anotación de historial que
-- nadie pidió ni toca «updated_at». Y hace que la migración de datos
-- del apartado A.4 no escriba NADA: los valores que calcula son los que
-- ya estaban.
--
-- NO HAY RECURSIÓN. El único disparador de «projects» que podría
-- llamar a la planificación es «zzz_projects_autoplan», y está
-- declarado «after update OF PHASE»: esto nunca toca «phase».
-- ---------------------------------------------------------------------
create or replace function public.sync_project_spans(p_project uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_project is null then return; end if;

  update public.projects p
     set fab_start   = f.desde,
         fab_end     = f.hasta,
         fab_manual  = coalesce(f.a_mano, false),
         fab_note    = f.nota,
         mont_start  = m.desde,
         mont_end    = m.hasta,
         mont_manual = coalesce(m.a_mano, false),
         mont_note   = m.nota,
         updated_at  = now()
    from (select min(starts) as desde, max(ends) as hasta,
                 bool_or(manual) as a_mano,
                 (select note from public.project_spans
                   where project_id = p_project and phase = 'fabricacion'
                   order by starts limit 1) as nota
            from public.project_spans
           where project_id = p_project and phase = 'fabricacion') f,
         (select min(starts) as desde, max(ends) as hasta,
                 bool_or(manual) as a_mano,
                 (select note from public.project_spans
                   where project_id = p_project and phase = 'montaje'
                   order by starts limit 1) as nota
            from public.project_spans
           where project_id = p_project and phase = 'montaje') m
   where p.id = p_project
     and (p.fab_start, p.fab_end, p.fab_manual, p.fab_note,
          p.mont_start, p.mont_end, p.mont_manual, p.mont_note)
         is distinct from
         (f.desde, f.hasta, coalesce(f.a_mano, false), f.nota,
          m.desde, m.hasta, coalesce(m.a_mano, false), m.nota);
end $$;

comment on function public.sync_project_spans(uuid) is
  'PACK 5 · Recalcula el espejo de un proyecto: el sobre de sus tramos en «fab_start/fab_end/mont_start/mont_end». No escribe si no cambia nada.';

create or replace function public.trg_project_spans_mirror() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Los dos, porque un tramo puede cambiar de proyecto: hay que
  -- recalcular el que lo pierde Y el que lo gana.
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.sync_project_spans(old.project_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.sync_project_spans(new.project_id);
  end if;
  return null;
end $$;

drop trigger if exists zz_project_spans_mirror on public.project_spans;
create trigger zz_project_spans_mirror
  after insert or update or delete on public.project_spans
  for each row execute function public.trg_project_spans_mirror();


-- ---------------------------------------------------------------------
-- A.2.bis) LAS FECHAS ESCRITAS A MANO EN LAS COLUMNAS ANTIGUAS
--
-- El espejo va en un solo sentido: de los tramos a las columnas. Eso
-- deja un hueco que hay que cerrar, y no es teórico:
--
--   · EL RESTAURADOR. Una copia de seguridad guarda «projects» con sus
--     columnas de fechas, pero NO guarda «project_spans» —la copia
--     cubre un subconjunto de tablas y tampoco incluye «work_reports»
--     ni «calendar_notes»—. Al restaurar llegarían las fechas sin sus
--     tramos y el calendario se quedaría vacío;
--   · EL EDITOR SQL. El proyecto dice expresamente que los datos se
--     pueden tocar desde el editor de Supabase. Alguien que escriba
--     «fab_start» ahí esperaría ver el proyecto en el calendario.
--
-- LA REGLA, Y ES DE UN SOLO SENTIDO PARA QUE NO HAYA DOS VERDADES:
--
--   · se escribe una fecha y esa fase NO TIENE NINGÚN TRAMO → se crea
--     uno con esas fechas. Las fechas huérfanas se adoptan;
--   · se pone la fecha en NULO → se quitan los tramos de esa fase;
--   · se cambia una fecha y la fase YA TIENE TRAMOS → NO se toca nada.
--     Los tramos son la verdad, y el espejo volverá a poner el sobre
--     que les corresponde. Para cambiar un tramo está
--     «update_project_span»; para dejar la fase con uno solo,
--     «set_phase_dates».
--
-- Converge en dos pasos y no se puede quedar dando vueltas: adoptar
-- escribe un tramo, el espejo recalcula las columnas y le sale lo mismo
-- que ya hay, así que no escribe y la cadena se para.
--
-- SE EJECUTA TAMBIÉN DURANTE UNA RESTAURACIÓN, a diferencia de casi
-- todos los demás disparadores de la casa. Es a propósito: es
-- justamente cuando más falta hace.
--
-- LO QUE ESTO NO PUEDE DEVOLVER: los huecos. Si un proyecto tenía
-- fabricación del 7 al 9 y del 15 al 17, la copia guardó «7» y «17», y
-- al restaurar vuelve UN tramo del 7 al 17. Está dicho en la entrega:
-- para que una copia conserve los tramos habría que añadir
-- «project_spans» a la lista de tablas de la copia, y eso toca el
-- sistema de copias, que no se toca sin autorización.
-- ---------------------------------------------------------------------
create or replace function public.trg_projects_adopta_fechas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- FABRICACIÓN
  if new.fab_start is null then
    if tg_op = 'UPDATE' and old.fab_start is not null then
      delete from public.project_spans
       where project_id = new.id and phase = 'fabricacion';
    end if;
  elsif not exists (select 1 from public.project_spans
                     where project_id = new.id and phase = 'fabricacion') then
    insert into public.project_spans
      (project_id, phase, starts, ends, note, manual, is_demo)
    values (new.id, 'fabricacion', new.fab_start,
            coalesce(new.fab_end, new.fab_start), new.fab_note,
            coalesce(new.fab_manual, false), new.is_demo);
  end if;

  -- MONTAJE
  if new.mont_start is null then
    if tg_op = 'UPDATE' and old.mont_start is not null then
      delete from public.project_spans
       where project_id = new.id and phase = 'montaje';
    end if;
  elsif not exists (select 1 from public.project_spans
                     where project_id = new.id and phase = 'montaje') then
    insert into public.project_spans
      (project_id, phase, starts, ends, note, manual, is_demo)
    values (new.id, 'montaje', new.mont_start,
            coalesce(new.mont_end, new.mont_start), new.mont_note,
            coalesce(new.mont_manual, false), new.is_demo);
  end if;

  /*
    Y SE VUELVE A PONER EL ESPEJO.

    Hace falta para el tercer caso de la regla: alguien escribe una
    fecha encima de una fase QUE YA TIENE TRAMOS. Ahí arriba no se ha
    hecho nada —los tramos son la verdad—, pero la columna se quedaría
    con el valor escrito a mano y el espejo dejaría de cuadrar hasta que
    alguien tocara un tramo. Esto lo devuelve a su sitio en el acto.

    No se queda dando vueltas: «sync_project_spans» no escribe si los
    valores ya son los que tiene que haber, así que la segunda pasada de
    este disparador no hace nada y la cadena se para.
  */
  perform public.sync_project_spans(new.id);

  return null;
end $$;

comment on function public.trg_projects_adopta_fechas() is
  'PACK 5 · Convierte en tramos las fechas escritas directamente en las columnas espejo, y quita los tramos si la fecha se pone en nulo. Va en un solo sentido: nunca edita un tramo que ya existe.';

-- Se llama «zzy» para que corra DESPUÉS de los disparadores normales de
-- «projects» —«touch_updated_at», «zz_audit»— y ANTES que nada que
-- dependa de él. El nombre decide el orden en PostgreSQL.
drop trigger if exists zzy_projects_adopta_fechas on public.projects;
create trigger zzy_projects_adopta_fechas
  after insert or update of fab_start, fab_end, mont_start, mont_end on public.projects
  for each row execute function public.trg_projects_adopta_fechas();


-- ---------------------------------------------------------------------
-- A.3) NADA DE SOLAPES
--
-- Dos tramos de la MISMA fase y el MISMO proyecto no pueden pisarse. Un
-- solape es casi siempre un despiste al escribir las fechas, y el error
-- dice qué días son para poder corregirlo sin buscar.
--
-- Se hace con un disparador y no con una restricción de exclusión a
-- propósito: una restricción de exclusión sobre rangos necesita la
-- extensión «btree_gist», y no hace falta instalar nada en Supabase
-- para comprobar esto.
--
-- Tramos de FASES DISTINTAS sí pueden solaparse: fabricar y montar a la
-- vez es raro pero no es un error, y hoy ya se permite.
-- ---------------------------------------------------------------------
create or replace function public.trg_project_spans_sin_solape() returns trigger
language plpgsql set search_path = public as $$
declare v_choque public.project_spans;
begin
  select * into v_choque
    from public.project_spans s
   where s.project_id = new.project_id
     and s.phase = new.phase
     and s.id <> new.id
     and s.starts <= new.ends
     and s.ends   >= new.starts
   order by s.starts
   limit 1;

  if found then
    raise exception 'Ese proyecto ya tiene % del % al %. Cambia las fechas o edita el tramo que ya existe.',
      case new.phase when 'fabricacion' then 'fabricación' else 'montaje' end,
      to_char(v_choque.starts, 'DD/MM/YYYY'), to_char(v_choque.ends, 'DD/MM/YYYY')
      using errcode = '23P01';
  end if;

  return new;
end $$;

drop trigger if exists project_spans_sin_solape on public.project_spans;
create trigger project_spans_sin_solape before insert or update on public.project_spans
  for each row execute function public.trg_project_spans_sin_solape();


-- ---------------------------------------------------------------------
-- A.4) LAS FECHAS QUE YA EXISTÍAN
--
-- Cada proyecto con fechas guardadas en las columnas antiguas se queda
-- con UN tramo por fase, con sus mismas fechas, su mismo «manual» y su
-- misma observación. NO SE PIERDE NI UNA FECHA NI UNA OBSERVACIÓN.
--
-- El «not exists» es lo que lo hace repetible: si el archivo se vuelve
-- a ejecutar, los proyectos que ya tienen tramos se saltan y no se
-- duplica nada.
--
-- Y en este orden a propósito: la tabla y el espejo ya están puestos,
-- así que al insertar estos tramos el espejo recalcula las columnas…
-- y le sale exactamente lo que ya había, así que no escribe nada y no
-- deja ni una anotación de historial.
-- ---------------------------------------------------------------------
insert into public.project_spans
  (project_id, phase, starts, ends, note, manual, is_demo, created_at)
select p.id, 'fabricacion', p.fab_start, coalesce(p.fab_end, p.fab_start),
       p.fab_note, p.fab_manual, p.is_demo, p.created_at
  from public.projects p
 where p.fab_start is not null
   and not exists (select 1 from public.project_spans s
                    where s.project_id = p.id and s.phase = 'fabricacion');

insert into public.project_spans
  (project_id, phase, starts, ends, note, manual, is_demo, created_at)
select p.id, 'montaje', p.mont_start, coalesce(p.mont_end, p.mont_start),
       p.mont_note, p.mont_manual, p.is_demo, p.created_at
  from public.projects p
 where p.mont_start is not null
   and not exists (select 1 from public.project_spans s
                    where s.project_id = p.id and s.phase = 'montaje');


-- ---------------------------------------------------------------------
-- A.5) QUIÉN PUEDE QUÉ
--
-- Leer: administración todo, y el trabajador los tramos de los
-- proyectos que tiene asignados. Es EXACTAMENTE la misma condición que
-- ya tenía la vista «planned_spans», así que nadie ve nada nuevo.
--
-- Escribir: solo administración. Planificar es suyo.
--
-- Y NADA DE «delete» PARA «authenticated»: la regla de la casa es que
-- la única tabla con borrado directo es la papelera de documentos
-- («70_tests_fase7.sql», prueba «borrados»). Para eliminar un tramo
-- está «delete_project_span», que comprueba y anota.
--
-- El «revoke» a «anon» va explícito: Supabase concede permisos por
-- omisión sobre las tablas nuevas.
-- ---------------------------------------------------------------------
alter table public.project_spans enable row level security;

do $$
declare r record;
begin
  for r in select policyname from pg_policies
            where schemaname = 'public' and tablename = 'project_spans' loop
    execute format('drop policy if exists %I on public.project_spans', r.policyname);
  end loop;
end $$;

create policy project_spans_select on public.project_spans for select to authenticated
  using (public.is_admin() or public.worker_can_see_project(project_id));

create policy project_spans_insert on public.project_spans for insert to authenticated
  with check (public.is_admin());

create policy project_spans_update on public.project_spans for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all    on public.project_spans from anon;
revoke insert, update, delete, truncate on public.project_spans from authenticated;
grant  select, insert, update on public.project_spans to authenticated;
grant  all    on public.project_spans to service_role;

revoke all     on function public.sync_project_spans(uuid) from anon, public;
grant  execute on function public.sync_project_spans(uuid) to service_role;


-- ---------------------------------------------------------------------
-- A.6) AÑADIR, EDITAR Y ELIMINAR UN TRAMO
--
-- Son las tres que usa la ventana de planificar desde este pack, y las
-- tres trabajan sobre UN tramo: crear uno nunca toca los que ya hay, y
-- editar o eliminar uno nunca toca a los demás. Es lo que se pidió.
--
-- El final en nulo se calcula con la duración de siempre, igual que
-- hacía «set_phase_dates»: así se puede planificar diciendo solo el día
-- de inicio.
-- ---------------------------------------------------------------------
create or replace function public.add_project_span(
  p_project uuid, p_phase text, p_starts date, p_ends date default null,
  p_note text default null)
returns public.project_spans
language plpgsql security definer set search_path = public as $$
declare
  p public.projects;
  s public.project_spans;
  v_end date; v_dias int;
begin
  perform public.assert_admin();

  if p_phase not in ('fabricacion', 'montaje') then
    raise exception 'Fase desconocida: %', p_phase using errcode = '22023';
  end if;
  if p_starts is null then
    raise exception 'Hace falta una fecha de inicio' using errcode = '22023';
  end if;
  if p_ends is not null and p_ends < p_starts then
    raise exception 'El final no puede ser anterior al inicio' using errcode = '22023';
  end if;

  select * into p from public.projects where id = p_project for update;
  if not found then
    raise exception 'No se encuentra el proyecto' using errcode = 'P0002';
  end if;
  if p.archived_at is not null then
    raise exception 'El proyecto está archivado' using errcode = '22023';
  end if;

  if p_ends is null then
    v_dias := greatest(public.plan_days(
      case when p_phase = 'fabricacion' then p.budget_hours_fab else p.budget_hours_mont end,
      case when p_phase = 'fabricacion' then p.fab_workers      else p.mont_workers      end), 1);
    v_end := public.working_span_end(p_starts, v_dias);
  else
    v_end := p_ends;
  end if;

  insert into public.project_spans
    (project_id, phase, starts, ends, note, manual, created_by, is_demo)
  values (p_project, p_phase, p_starts, v_end,
          nullif(trim(coalesce(p_note, '')), ''), true, auth.uid(), p.is_demo)
  returning * into s;

  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id,
                                entity_code, summary, details, is_demo)
  values (auth.uid(), public.actor_name(), 'planificar', 'projects', p.id, p.code,
          public.actor_name() || ' añadió un tramo de ' ||
          case p_phase when 'fabricacion' then 'fabricación' else 'montaje' end ||
          ' a ' || p.code || ': ' || to_char(p_starts, 'DD/MM/YYYY') ||
          case when v_end > p_starts then ' → ' || to_char(v_end, 'DD/MM/YYYY') else '' end,
          jsonb_build_object('fase', p_phase, 'tramo', s.id,
                             'desde', p_starts, 'hasta', v_end, 'a_mano', true),
          p.is_demo);

  return s;
end $$;

comment on function public.add_project_span(uuid, text, date, date, text) is
  'PACK 5 · Añade UN tramo de fabricación o montaje a un proyecto. No toca los tramos que ya tenga.';


create or replace function public.update_project_span(
  p_span uuid, p_project uuid, p_starts date, p_ends date,
  p_note text default null)
returns public.project_spans
language plpgsql security definer set search_path = public as $$
declare
  s public.project_spans;
  v_antes public.project_spans;
  p public.projects;
begin
  perform public.assert_admin();

  select * into v_antes from public.project_spans where id = p_span for update;
  if not found then
    raise exception 'No se encuentra ese tramo' using errcode = 'P0002';
  end if;
  if p_starts is null or p_ends is null then
    raise exception 'Hacen falta las dos fechas' using errcode = '22023';
  end if;
  if p_ends < p_starts then
    raise exception 'El final no puede ser anterior al inicio' using errcode = '22023';
  end if;

  select * into p from public.projects where id = coalesce(p_project, v_antes.project_id);
  if not found then
    raise exception 'No se encuentra el proyecto' using errcode = 'P0002';
  end if;

  update public.project_spans
     set project_id = p.id, starts = p_starts, ends = p_ends,
         note = nullif(trim(coalesce(p_note, '')), ''),
         manual = true, is_demo = p.is_demo, updated_at = now()
   where id = p_span
  returning * into s;

  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id,
                                entity_code, summary, details, is_demo)
  values (auth.uid(), public.actor_name(), 'editar_fechas', 'projects', p.id, p.code,
          public.actor_name() || ' cambió un tramo de ' ||
          case s.phase when 'fabricacion' then 'fabricación' else 'montaje' end ||
          ' de ' || p.code || ': ' ||
          to_char(v_antes.starts, 'DD/MM/YYYY') || ' → ' || to_char(v_antes.ends, 'DD/MM/YYYY') ||
          ' ⟶ ' || to_char(s.starts, 'DD/MM/YYYY') || ' → ' || to_char(s.ends, 'DD/MM/YYYY') ||
          case when v_antes.project_id <> p.id then ' (y de proyecto)' else '' end,
          jsonb_build_object('fase', s.phase, 'tramo', s.id,
                             'antes', jsonb_build_object('proyecto', v_antes.project_id,
                                                         'desde', v_antes.starts,
                                                         'hasta', v_antes.ends),
                             'despues', jsonb_build_object('proyecto', s.project_id,
                                                           'desde', s.starts,
                                                           'hasta', s.ends)),
          p.is_demo);

  return s;
end $$;

comment on function public.update_project_span(uuid, uuid, date, date, text) is
  'PACK 5 · Cambia las fechas, la observación o el proyecto de UN tramo. No toca los demás.';


create or replace function public.delete_project_span(p_span uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.project_spans; p public.projects;
begin
  perform public.assert_admin();

  select * into s from public.project_spans where id = p_span for update;
  if not found then
    raise exception 'No se encuentra ese tramo' using errcode = 'P0002';
  end if;
  select * into p from public.projects where id = s.project_id;

  delete from public.project_spans where id = p_span;

  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id,
                                entity_code, summary, details, is_demo)
  values (auth.uid(), public.actor_name(), 'editar_fechas', 'projects', s.project_id, p.code,
          public.actor_name() || ' quitó un tramo de ' ||
          case s.phase when 'fabricacion' then 'fabricación' else 'montaje' end ||
          ' de ' || coalesce(p.code, 'un proyecto') || ': ' ||
          to_char(s.starts, 'DD/MM/YYYY') || ' → ' || to_char(s.ends, 'DD/MM/YYYY'),
          jsonb_build_object('fase', s.phase, 'tramo', s.id,
                             'desde', s.starts, 'hasta', s.ends),
          coalesce(p.is_demo, false));
end $$;

comment on function public.delete_project_span(uuid) is
  'PACK 5 · Elimina UN tramo. Existe porque la tabla no concede «delete» a nadie: así el borrado pasa siempre por aquí y queda anotado.';


-- ---------------------------------------------------------------------
-- A.7) ARRASTRAR UN TRAMO EN EL CALENDARIO
--
-- Mueve EL TRAMO que se arrastra y ninguno más, conservando su
-- duración. Antes esto se hacía con «move_project_phase», que movía
-- «la fabricación» del proyecto entera; con varios tramos eso ya no
-- quiere decir nada, así que el calendario pasa a arrastrar por tramo.
--
-- «moved_span_end» (archivo 56) es la que conserva la duración, y se
-- reutiliza tal cual.
-- ---------------------------------------------------------------------
create or replace function public.move_project_span(p_span uuid, p_start date)
returns public.project_spans
language plpgsql security definer set search_path = public as $$
declare s public.project_spans; p public.projects; v_end date; v_antes date;
begin
  perform public.assert_admin();

  if p_start is null then
    raise exception 'Hace falta una fecha' using errcode = '22023';
  end if;

  select * into s from public.project_spans where id = p_span for update;
  if not found then
    raise exception 'No se encuentra ese tramo' using errcode = 'P0002';
  end if;
  select * into p from public.projects where id = s.project_id;

  v_antes := s.starts;
  v_end := public.moved_span_end(s.starts, s.ends, p_start,
             case when s.phase = 'fabricacion' then p.budget_hours_fab
                  else p.budget_hours_mont end,
             case when s.phase = 'fabricacion' then p.fab_workers
                  else p.mont_workers end);

  update public.project_spans
     set starts = p_start, ends = v_end, manual = true, updated_at = now()
   where id = p_span
  returning * into s;

  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id,
                                entity_code, summary, details, is_demo)
  values (auth.uid(), public.actor_name(), 'mover_fecha', 'projects', p.id, p.code,
          public.actor_name() || ' movió a mano un tramo de ' ||
          case s.phase when 'fabricacion' then 'la fabricación' else 'el montaje' end ||
          ' de ' || p.code || ': ' || to_char(v_antes, 'DD/MM/YYYY') ||
          ' → ' || to_char(p_start, 'DD/MM/YYYY') ||
          case when v_end > p_start then ' (hasta el ' || to_char(v_end, 'DD/MM/YYYY') || ')' else '' end,
          jsonb_build_object('fase', s.phase, 'tramo', s.id, 'antes', v_antes,
                             'despues', p_start, 'hasta', v_end, 'a_mano', true),
          p.is_demo);

  return s;
end $$;

comment on function public.move_project_span(uuid, date) is
  'PACK 5 · Mueve UN tramo a otro día conservando su duración. Es lo que usa el arrastre del calendario.';


-- ---------------------------------------------------------------------
-- A.8) LAS CINCO FUNCIONES DE SIEMPRE, APUNTANDO A LOS TRAMOS
--
-- Las cinco se vuelven a declarar ENTERAS, derivadas de su definición
-- viva, con el cambio mínimo: donde escribían en «projects», ahora
-- escriben en «project_spans» y el espejo pone las columnas. Todo lo
-- demás —comprobaciones, mensajes de error, anotaciones del historial—
-- se conserva letra por letra, y por eso siguen pasando las pruebas que
-- ya existían de cada una.
--
--   · «plan_project»          (archivo 30) · la planificación automática
--   · «move_project_phase»    (archivo 56) · el arrastre antiguo
--   · «release_project_phase» (archivo 30) · volver al automático
--   · «set_phase_workers»     (archivo 30) · cuánta gente va en la fase
--   · «set_phase_dates»       (archivo 72) · un tramo por fase
--
-- «move_phase_dates» (archivo 72) NO aparece porque no hace falta: ya
-- era un envoltorio de «set_phase_dates» y se arregla sola.
-- ---------------------------------------------------------------------
create or replace function public.plan_project(
  p_project uuid, p_phase text default 'ambas', p_from date default null)
returns public.projects language plpgsql security definer set search_path = public as $$
declare
  p public.projects;
  v_dias int; v_start date; v_end date;
  v_desde date;
  v_cambios text[] := '{}';
begin
  perform public.assert_admin();

  select * into p from public.projects where id = p_project for update;
  if not found then
    raise exception 'No se encuentra el proyecto' using errcode = 'P0002';
  end if;
  if p.archived_at is not null then
    raise exception 'El proyecto está archivado' using errcode = '22023';
  end if;

  -- ---------------- FABRICACIÓN ----------------
  if p_phase in ('fabricacion', 'ambas') then
    if p.fab_manual then
      -- Lo colocó una persona: se respeta y punto.
      null;
    else
      v_dias := public.plan_days(p.budget_hours_fab, p.fab_workers);
      if v_dias > 0 then
        v_desde := coalesce(p_from, greatest(public.today_madrid(), coalesce(p.fab_start, public.today_madrid())));
        if p_from is not null then v_desde := p_from; else v_desde := public.today_madrid(); end if;
        v_start := public.find_free_slot('fabricacion', v_dias, v_desde, p.id);
        v_end   := public.working_span_end(v_start, v_dias);
        -- PACK 5 · Antes esto escribía «projects.fab_start/fab_end».
        -- Ahora escribe UN TRAMO, y el espejo pone esas columnas.
        -- Borra solo los tramos AUTOMÁTICOS: los que puso una persona
        -- ya quedaron fuera por el «if p.fab_manual» de arriba, pero si
        -- una fase mezclara tramos a mano y automáticos, los de la
        -- persona se respetan igual.
        delete from public.project_spans
         where project_id = p_project and phase = 'fabricacion' and not manual;
        insert into public.project_spans (project_id, phase, starts, ends, manual, is_demo)
        values (p_project, 'fabricacion', v_start, v_end, false, p.is_demo);
        p.fab_start := v_start; p.fab_end := v_end;
        v_cambios := v_cambios || ('fabricación ' || to_char(v_start, 'DD/MM/YYYY') ||
                                   ' → ' || to_char(v_end, 'DD/MM/YYYY'));
      end if;
    end if;
  end if;

  -- ---------------- MONTAJE ----------------
  -- Va SIEMPRE después de la fabricación, con el mismo margen.
  if p_phase in ('montaje', 'ambas') and not p.no_assembly then
    if p.mont_manual then
      null;
    else
      v_dias := public.plan_days(p.budget_hours_mont, p.mont_workers);
      if v_dias > 0 then
        v_desde := case
          when p.fab_end is not null
            then public.add_working_days(p.fab_end + 1, public.gap_free_days())
          else coalesce(p_from, public.today_madrid()) end;
        v_start := public.find_free_slot('montaje', v_dias, v_desde, p.id);
        v_end   := public.working_span_end(v_start, v_dias);
        delete from public.project_spans
         where project_id = p_project and phase = 'montaje' and not manual;
        insert into public.project_spans (project_id, phase, starts, ends, manual, is_demo)
        values (p_project, 'montaje', v_start, v_end, false, p.is_demo);
        p.mont_start := v_start; p.mont_end := v_end;
        v_cambios := v_cambios || ('montaje ' || to_char(v_start, 'DD/MM/YYYY') ||
                                   ' → ' || to_char(v_end, 'DD/MM/YYYY'));
      end if;
    end if;
  end if;

  if array_length(v_cambios, 1) > 0 then
    insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id,
                                  entity_code, summary, details, is_demo)
    values (auth.uid(), public.actor_name(), 'planificar', 'projects', p.id, p.code,
            public.actor_name() || ' planificó ' || p.code || ': ' ||
            array_to_string(v_cambios, ' · '),
            jsonb_build_object('fase', p_phase, 'cambios', v_cambios,
                               'margen_dias', (select gap_days from public.app_settings where id = 1)),
            p.is_demo);
  end if;

  select * into p from public.projects where id = p_project;
  return p;
end $$;


-- ---------------------------------------------------------------------
-- A.8.bis) COLOCAR EL TRAMO DE UNA FASE QUE PUEDE NO TENERLO
--
-- La usan «move_project_phase» y «set_phase_workers», que vienen de
-- cuando una fase tenía UN intervalo y lo movían escribiendo encima.
-- Con tramos hay dos casos y los dos tienen que funcionar:
--
--   · la fase YA tiene tramos · se mueve EL PRIMERO, que es el que
--     marcaba el inicio de la fase;
--   · la fase NO tiene ninguno · se crea. Es lo que hacía el código
--     antiguo: arrastrar una fase sin fechas a un día la colocaba ahí.
--     Sin esto, arrastrar un proyecto sin planificar no haría nada, y
--     hay una prueba del archivo 99_tests_calendario que lo vigila.
-- ---------------------------------------------------------------------
create or replace function public.poner_tramo_unico(
  p_project uuid, p_phase text, p_start date, p_end date, p_demo boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.project_spans
   where project_id = p_project and phase = p_phase
   order by starts limit 1;

  if v_id is null then
    insert into public.project_spans
      (project_id, phase, starts, ends, manual, created_by, is_demo)
    values (p_project, p_phase, p_start, p_end, true, auth.uid(), coalesce(p_demo, false));
  else
    update public.project_spans
       set starts = p_start, ends = p_end, manual = true, updated_at = now()
     where id = v_id;
  end if;
end $$;

comment on function public.poner_tramo_unico(uuid, text, date, date, boolean) is
  'PACK 5 · Mueve el primer tramo de una fase, o lo crea si no hay ninguno. Es lo que mantiene el comportamiento de antes en «move_project_phase» y «set_phase_workers».';

revoke all     on function public.poner_tramo_unico(uuid, text, date, date, boolean) from anon, public;
grant  execute on function public.poner_tramo_unico(uuid, text, date, date, boolean) to service_role;


create or replace function public.move_project_phase(
  p_project uuid, p_phase text, p_start date)
returns public.projects language plpgsql security definer set search_path = public as $$
declare
  p public.projects;
  v_end date; v_antes date;
begin
  perform public.assert_admin();

  if p_phase not in ('fabricacion', 'montaje') then
    raise exception 'Fase desconocida: %', p_phase using errcode = '22023';
  end if;
  if p_start is null then
    raise exception 'Hace falta una fecha' using errcode = '22023';
  end if;

  select * into p from public.projects where id = p_project for update;
  if not found then
    raise exception 'No se encuentra el proyecto' using errcode = 'P0002';
  end if;

  if p_phase = 'fabricacion' then
    v_antes := p.fab_start;
    v_end   := public.moved_span_end(p.fab_start, p.fab_end, p_start,
                                     p.budget_hours_fab, p.fab_workers);
    -- PACK 5 · mueve EL PRIMER tramo de la fase, que es el que marcaba
    -- «fab_start». Para mover un tramo concreto está «move_project_span»,
    -- que es lo que usa el calendario desde este pack.
    --
    -- Y SI LA FASE NO TIENE NINGÚN TRAMO, lo crea. Es lo que hacía
    -- antes: arrastrar una fase sin fechas a un día la colocaba ahí.
    -- Sin esto, arrastrar un proyecto sin planificar no haría nada.
    perform public.poner_tramo_unico(p_project, 'fabricacion', p_start, v_end, p.is_demo);
  else
    v_antes := p.mont_start;
    v_end   := public.moved_span_end(p.mont_start, p.mont_end, p_start,
                                     p.budget_hours_mont, p.mont_workers);
    perform public.poner_tramo_unico(p_project, 'montaje', p_start, v_end, p.is_demo);
  end if;

  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id,
                                entity_code, summary, details, is_demo)
  values (auth.uid(), public.actor_name(), 'mover_fecha', 'projects', p.id, p.code,
          public.actor_name() || ' movió a mano ' ||
          case p_phase when 'fabricacion' then 'la fabricación' else 'el montaje' end ||
          ' de ' || p.code || ': ' ||
          coalesce(to_char(v_antes, 'DD/MM/YYYY'), 'sin fecha') || ' → ' ||
          to_char(p_start, 'DD/MM/YYYY') ||
          case when v_end > p_start then ' (hasta el ' || to_char(v_end, 'DD/MM/YYYY') || ')' else '' end,
          jsonb_build_object('fase', p_phase, 'antes', v_antes, 'despues', p_start,
                             'hasta', v_end, 'a_mano', true),
          p.is_demo);

  select * into p from public.projects where id = p_project;
  return p;
end $$;


create or replace function public.release_project_phase(p_project uuid, p_phase text)
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects;
begin
  perform public.assert_admin();

  -- PACK 5 · «manual» vive ahora en cada tramo, y «projects.fab_manual»
  -- es su espejo: vale «true» si algún tramo de la fase lo es. Así que
  -- devolver una fase al cálculo automático es soltar SUS TRAMOS.
  if p_phase in ('fabricacion', 'montaje') then
    update public.project_spans set manual = false, updated_at = now()
     where project_id = p_project and phase = p_phase and manual;
  else
    raise exception 'Fase desconocida: %', p_phase using errcode = '22023';
  end if;

  select * into p from public.projects where id = p_project;
  if not found then
    raise exception 'No se encuentra el proyecto' using errcode = 'P0002';
  end if;
  return public.plan_project(p_project, p_phase);
end $$;


create or replace function public.set_phase_workers(p_project uuid, p_phase text, p_workers int)
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects; v_dias int;
begin
  perform public.assert_admin();

  if p_workers is null or p_workers < 1 or p_workers > 20 then
    raise exception 'El número de trabajadores tiene que estar entre 1 y 20' using errcode = '22023';
  end if;

  select * into p from public.projects where id = p_project for update;
  if not found then
    raise exception 'No se encuentra el proyecto' using errcode = 'P0002';
  end if;

  if p_phase = 'fabricacion' then
    update public.projects set fab_workers = p_workers, updated_at = now() where id = p_project;
    -- Si ya estaba colocado, se reajusta el final sin moverle el inicio.
    if p.fab_start is not null then
      v_dias := greatest(public.plan_days(p.budget_hours_fab, p_workers), 1);
      -- PACK 5 · se reajusta EL PRIMER tramo, que es el que marcaba el
      -- inicio de la fase. Los demás tramos no se tocan: si el trabajo
      -- se reparte en varios, cuánto dura cada uno lo decidió una
      -- persona y no se adivina desde aquí.
      update public.project_spans
         set ends = public.working_span_end(starts, v_dias), updated_at = now()
       where id = (select id from public.project_spans
                    where project_id = p_project and phase = 'fabricacion'
                    order by starts limit 1);
    end if;
  elsif p_phase = 'montaje' then
    update public.projects set mont_workers = p_workers, updated_at = now() where id = p_project;
    if p.mont_start is not null then
      v_dias := greatest(public.plan_days(p.budget_hours_mont, p_workers), 1);
      update public.project_spans
         set ends = public.working_span_end(starts, v_dias), updated_at = now()
       where id = (select id from public.project_spans
                    where project_id = p_project and phase = 'montaje'
                    order by starts limit 1);
    end if;
  else
    raise exception 'Fase desconocida: %', p_phase using errcode = '22023';
  end if;

  select * into p from public.projects where id = p_project;
  return p;
end $$;


create or replace function public.set_phase_dates(
  p_project uuid, p_phase text, p_start date, p_end date default null,
  p_note text default null)
returns public.projects language plpgsql security definer set search_path = public as $$
declare
  p public.projects;
  v_end date; v_dias int;
  v_antes_start date; v_antes_end date;
begin
  perform public.assert_admin();

  if p_phase not in ('fabricacion', 'montaje') then
    raise exception 'Fase desconocida: %', p_phase using errcode = '22023';
  end if;

  select * into p from public.projects where id = p_project for update;
  if not found then
    raise exception 'No se encuentra el proyecto' using errcode = 'P0002';
  end if;

  if p_phase = 'fabricacion' then
    v_antes_start := p.fab_start; v_antes_end := p.fab_end;
  else
    v_antes_start := p.mont_start; v_antes_end := p.mont_end;
  end if;

  -- Una fecha imposible sí se rechaza. No es una comprobación de
  -- disponibilidad: es que el final no puede ir antes del inicio.
  if p_start is not null and p_end is not null and p_end < p_start then
    raise exception 'El final no puede ser anterior al inicio' using errcode = '22023';
  end if;

  if p_start is null then
    -- Se quita la fecha y la fase vuelve al cálculo automático.
    -- PACK 5 · quitar la fecha de una fase es quitarle TODOS sus
    -- tramos. El espejo deja las columnas antiguas en nulo solo.
    delete from public.project_spans
     where project_id = p_project and phase = p_phase;
  else
    -- Si no dan final, se calcula con la duración de siempre.
    if p_end is null then
      v_dias := greatest(public.plan_days(
        case when p_phase = 'fabricacion' then p.budget_hours_fab else p.budget_hours_mont end,
        case when p_phase = 'fabricacion' then p.fab_workers      else p.mont_workers      end), 1);
      v_end := public.working_span_end(p_start, v_dias);
    else
      v_end := p_end;
    end if;

    -- PACK 5 · ESTA FUNCIÓN SIGUE SIENDO «UN TRAMO POR FASE»: deja la
    -- fase con uno solo y tira los demás. Se conserva tal cual porque
    -- es lo que llaman el arrastre antiguo, «move_phase_dates» y las
    -- pruebas del Pack 3, y cambiarle el significado habría roto cosas
    -- que hoy van bien.
    --
    -- Para AÑADIR un tramo sin tocar los que ya hay está
    -- «add_project_span», que es lo que usa la ventana de planificar
    -- desde este pack.
    delete from public.project_spans
     where project_id = p_project and phase = p_phase;
    insert into public.project_spans
      (project_id, phase, starts, ends, note, manual, created_by, is_demo)
    values (p_project, p_phase, p_start, v_end,
            nullif(trim(coalesce(p_note, '')), ''), true, auth.uid(), p.is_demo);
  end if;

  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id,
                                entity_code, summary, details, is_demo)
  values (auth.uid(), public.actor_name(), 'editar_fechas', 'projects', p.id, p.code,
          public.actor_name() || ' cambió a mano las fechas de ' ||
          case p_phase when 'fabricacion' then 'la fabricación' else 'el montaje' end ||
          ' de ' || p.code || ': ' ||
          coalesce(to_char(v_antes_start, 'DD/MM/YYYY'), 'sin fecha') ||
          case when v_antes_end is not null and v_antes_end <> v_antes_start
               then ' → ' || to_char(v_antes_end, 'DD/MM/YYYY') else '' end ||
          ' ⟶ ' ||
          coalesce(to_char(p_start, 'DD/MM/YYYY'), 'sin fecha') ||
          case when v_end is not null and v_end <> p_start
               then ' → ' || to_char(v_end, 'DD/MM/YYYY') else '' end,
          jsonb_build_object('fase', p_phase,
                             'antes_inicio', v_antes_start, 'antes_fin', v_antes_end,
                             'inicio', p_start, 'fin', v_end,
                             'a_mano', p_start is not null),
          p.is_demo);

  select * into p from public.projects where id = p_project;
  return p;
end $$;


-- =====================================================================
-- BLOQUE B · MEJORA 2 · LOS EVENTOS «OTROS» DURAN LO QUE HAGA FALTA
-- =====================================================================
--
-- NO SE CREA NINGUNA TABLA. Los eventos «Otros» ya viven en
-- «calendar_notes» desde el archivo 30, con su título, su observación,
-- su proyecto opcional y sus permisos. Lo único que les faltaba era una
-- fecha de final, así que se añade una columna.
--
-- «end_day» admite nulos a propósito, y nulo quiere decir UN SOLO DÍA.
-- Así los eventos que ya existen no hay ni que migrarlos: siguen
-- valiendo tal cual, y «day» sigue siendo la fecha de inicio para todo
-- el mundo.
-- ---------------------------------------------------------------------
alter table public.calendar_notes add column if not exists end_day date;

alter table public.calendar_notes drop constraint if exists calendar_notes_orden;
alter table public.calendar_notes add constraint calendar_notes_orden
  check (end_day is null or end_day >= day);

comment on column public.calendar_notes.end_day is
  'PACK 5 · Último día del evento. Vacío = dura un solo día, que es como estaban todos los anteriores. «day» sigue siendo el primero.';

-- Por fechas, para que el calendario encuentre los eventos de un mes
-- sin recorrer la tabla.
create index if not exists calendar_notes_tramo_idx
  on public.calendar_notes (day, end_day);


-- ---------------------------------------------------------------------
-- B.2) GUARDAR UN EVENTO, CON SU FECHA DE FINAL
--
-- SE SUELTA LA FIRMA ANTERIOR ANTES DE CREAR LA NUEVA, y no es
-- opcional: añadir un parámetro con valor por omisión NO sustituye la
-- función, CREA UNA SEGUNDA con otra firma. Entonces habría dos
-- «save_calendar_note» y PostgREST no sabría a cuál llamar con cinco
-- argumentos. Es el mismo tropiezo que ya se documentó en el Pack 3 con
-- «set_phase_dates».
--
-- Derivada de la definición viva del archivo 30 con lo justo: el
-- parámetro nuevo, su comprobación y la columna en el «insert» y en el
-- «update».
-- ---------------------------------------------------------------------
drop function if exists public.save_calendar_note(uuid, date, text, text, uuid);

create or replace function public.save_calendar_note(
  p_id uuid default null, p_day date default null, p_title text default null,
  p_detail text default null, p_project uuid default null,
  p_end_day date default null)
returns public.calendar_notes language plpgsql security definer set search_path = public as $$
declare n public.calendar_notes; v_title text := nullif(trim(coalesce(p_title, '')), '');
begin
  perform public.assert_admin();

  if v_title is null then
    raise exception 'Escribe de qué se trata' using errcode = '22023';
  end if;
  if p_day is null then
    raise exception 'Hace falta una fecha' using errcode = '22023';
  end if;
  -- PACK 5 · el final, si lo hay, no puede ir antes del inicio.
  if p_end_day is not null and p_end_day < p_day then
    raise exception 'El final no puede ser anterior al inicio' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.calendar_notes (day, end_day, title, detail, project_id, created_by)
    values (p_day, nullif(p_end_day, p_day), v_title,
            nullif(trim(coalesce(p_detail, '')), ''), p_project, auth.uid())
    returning * into n;
  else
    update public.calendar_notes
       set day = p_day, end_day = nullif(p_end_day, p_day), title = v_title,
           detail = nullif(trim(coalesce(p_detail, '')), ''),
           project_id = p_project, updated_at = now()
     where id = p_id
    returning * into n;
    if not found then
      raise exception 'No se encuentra el evento' using errcode = 'P0002';
    end if;
  end if;

  return n;
end $$;

comment on function public.save_calendar_note(uuid, date, text, text, uuid, date) is
  'PACK 5 · Crea o cambia un evento «Otros». Con «p_end_day» dura varios días; sin él, uno. Editar actualiza EL MISMO evento, nunca crea copias.';

revoke all     on function public.save_calendar_note(uuid, date, text, text, uuid, date)
  from anon, public;
grant  execute on function public.save_calendar_note(uuid, date, text, text, uuid, date)
  to authenticated, service_role;


-- =====================================================================
-- BLOQUE C · LAS DOS VISTAS DEL CALENDARIO
--
-- Van juntas y al final porque dependen de los dos bloques anteriores:
-- «planned_spans» de la tabla de tramos y «v_calendar» de las dos
-- cosas. Si este bloque se ejecutara antes, fallaría.
-- =====================================================================


-- ---------------------------------------------------------------------
-- C.1) «planned_spans», leyendo LOS TRAMOS
--
-- Derivada de su definición viva (archivo 32). Lo que cambia:
--
--   ANTES · dos ramas unidas con «union all», una por fase, sacando un
--           único intervalo de las columnas de «projects».
--   AHORA · una sola consulta sobre «project_spans»: una fila POR
--           TRAMO, con las mismas ocho columnas en el mismo orden.
--
-- Las dos columnas nuevas van AL FINAL, que es lo único que «create or
-- replace view» permite: «span_id» —el identificador del tramo, que es
-- lo que hace falta para editar uno solo— y «note», su observación.
--
-- La condición de quién ve qué se conserva letra por letra, y el filtro
-- de «archivados» también.
-- ---------------------------------------------------------------------
create or replace view public.planned_spans
  with (security_barrier = true, security_invoker = false) as
  select p.id          as project_id,
         p.code,
         p.name,
         s.phase,
         s.starts,
         s.ends,
         s.manual,
         c.name        as client_name,
         s.id          as span_id,
         s.note
    from public.project_spans s
    join public.projects p on p.id = s.project_id
    left join public.clients c on c.id = p.client_id
   where p.archived_at is null
     and (public.is_admin() or public.worker_can_see_project(p.id));

comment on view public.planned_spans is
  'Los tramos planificados, UNO POR FILA. Filtra por su cuenta: administración todos, el trabajador los suyos. Sin dinero.';

comment on column public.planned_spans.span_id is
  'PACK 5 · El tramo concreto. Es lo que permite mover, editar o quitar uno sin tocar los demás.';


-- ---------------------------------------------------------------------
-- C.2) «v_calendar» · LA VISTA POR DÍAS
--
-- Derivada de su definición VIVA, que está en el archivo 53 y no en el
-- 32: el 53 cambió la rama del material para que el material DE TALLER
-- —el que no tiene proyecto— también salga para administración. Al
-- escribir esto se partió por error de la del 32 y eso borraba ese
-- cambio; lo cazó la prueba «mt_calendario». Queda dicho porque es la
-- clase de error que no avisa: la vista se crea igual de bien.
--
-- LO ÚNICO QUE CAMBIA aquí es la rama de los eventos «Otros». «id»
-- SIGUE SIENDO EL PROYECTO a propósito: esta vista es la de
-- compatibilidad —una fila por día— y la consultan pruebas y consultas
-- que preguntan por proyecto. Quien necesita el tramo concreto es
-- «v_calendar_spans», que es la que lee la pantalla.
-- ---------------------------------------------------------------------
create or replace view public.v_calendar with (security_invoker = true) as
  select s.phase                              as kind,
         s.project_id                         as id,
         s.code,
         s.name                               as title,
         case when s.ends > s.starts
              then 'Día ' || d.n || ' de ' || (s.ends - s.starts + 1)
              else null end                   as detail,
         d.day                                as date,
         case when s.manual then 'Colocado a mano' else 'Planificado' end as status,
         s.project_id,
         s.code                               as project_code,
         s.client_name,
         coalesce((select array_agg(distinct w)
                     from (
                       select pw.worker_id as w from public.project_workers pw
                        where pw.project_id = s.project_id
                       union
                       select ow.worker_id from public.work_order_workers ow
                        join public.work_orders o on o.id = ow.order_id
                        where o.project_id = s.project_id and o.archived_at is null
                          and o.type::text = s.phase
                     ) q), '{}'::uuid[]) as assigned,
         true                                 as movable
    from public.planned_spans s
    cross join lateral (
      select g::date as day, row_number() over (order by g) as n
        from generate_series(s.starts, s.ends, interval '1 day') g
       where s.manual or public.is_working_day(g::date)
    ) d

  union all

  select 'material', m.id, null, m.name, m.notes, m.expected_on,
         case when m.received then 'Recibido' else 'Pendiente' end,
         m.project_id, wp.code, wp.client_name, '{}'::uuid[], false
    from public.materials m
    left join public.worker_projects wp on wp.id = m.project_id
   where m.archived_at is null and m.expected_on is not null
     and (wp.id is not null
          or (m.project_id is null and public.is_admin()))

  union all

  select f.type::text, f.id, f.code,
         coalesce(nullif(trim(f.title), ''), left(coalesce(f.description, ''), 60)),
         f.address, f.scheduled_date, public.label_es(f.status),
         null, null, f.client_name,
         case when f.assigned_to is null then '{}'::uuid[] else array[f.assigned_to] end,
         false
    from public.worker_fichas f
   where f.archived_at is null
     and f.scheduled_date is not null
     and f.type in ('visita', 'aviso')

  union all

  -- PACK 5 · MEJORA 2 · un evento «Otros» sale en TODOS sus días, del
  -- inicio al final. «end_day» en nulo quiere decir un solo día, que es
  -- como estaban todos los que ya existían, y entonces esto devuelve
  -- exactamente la misma fila que antes.
  --
  -- Aquí NO se filtra por día laborable, a propósito: un cierre de
  -- instalaciones del viernes al lunes incluye el fin de semana, que es
  -- justo el ejemplo que se puso.
  select 'otro', n.id, null, n.title,
         case when coalesce(n.end_day, n.day) > n.day
              then 'Día ' || e.n || ' de ' || (coalesce(n.end_day, n.day) - n.day + 1)
                   || coalesce(' · ' || n.detail, '')
              else n.detail end,
         e.day, 'Evento',
         n.project_id, wp.code, wp.client_name, '{}'::uuid[], true
    from public.calendar_notes n
    left join public.worker_projects wp on wp.id = n.project_id
    cross join lateral (
      select g::date as day, row_number() over (order by g) as n
        from generate_series(n.day, coalesce(n.end_day, n.day), interval '1 day') g
    ) e

  union all

  -- LA OBRA: de la primera fecha planificada de sus proyectos a la
  -- última. No se puede arrastrar: lo que se mueve son los proyectos.
  select 'obra', w.id, w.code, w.name,
         s.proyectos || ' proyecto(s)',
         g::date,
         'Obra',
         null, w.code,
         c.name,
         '{}'::uuid[],
         false
    from public.works w
    left join public.clients c on c.id = w.client_id
    join public.work_summary s on s.work_id = w.id
    cross join lateral generate_series(s.desde, s.hasta, interval '1 day') g
   where w.archived_at is null
     and s.desde is not null and s.hasta is not null
     and public.is_working_day(g::date);


-- ---------------------------------------------------------------------
-- C.3) «v_calendar_spans» · LA QUE LEE LA PANTALLA
--
-- Esta es la que de verdad pinta el calendario: una fila por TRAMO, con
-- su principio y su final, y es la que consulta «src/services/calendar.ts».
-- Derivada de su definición viva (archivo 56).
--
-- Aquí están los dos cambios que se ven en pantalla: cada tramo con su
-- propio identificador (mejora 1) y el evento «Otros» de varios días en
-- una sola fila (mejora 2).
-- ---------------------------------------------------------------------
create or replace view public.v_calendar_spans with (security_invoker = true) as
  select s.phase                              as kind,
         -- PACK 5 · MEJORA 1 · ANTES aquí iba «s.project_id», así que
         -- los dos tramos de un proyecto llegaban con el MISMO
         -- identificador y la pantalla no podía distinguirlos: ni
         -- pintarlos como dos pastillas, ni arrastrar uno solo, ni
         -- editarlo. Ahora cada tramo trae EL SUYO.
         --
         -- El nombre y el tipo de la columna se conservan, que es lo
         -- que «create or replace view» exige, y «project_id» sigue más
         -- abajo para saber de qué proyecto es cada tramo.
         --
         -- «v_calendar» —la vista por días, que es de compatibilidad—
         -- SIGUE trayendo el proyecto en «id», sin cambios.
         s.span_id                            as id,
         s.code,
         s.name                               as title,
         -- PACK 5 · antes aquí no había nada. Ahora viaja LA
         -- OBSERVACIÓN DEL TRAMO, que es lo que la ventana de
         -- planificar necesita para abrirse rellena y lo que permite
         -- enseñarla al pasar por encima de la pastilla.
         s.note                               as detail,
         s.starts,
         s.ends,
         case when s.manual then 'Colocado a mano' else 'Planificado' end as status,
         s.project_id,
         s.code                               as project_code,
         s.client_name,
         coalesce((select array_agg(distinct w)
                     from (
                       select pw.worker_id as w from public.project_workers pw
                        where pw.project_id = s.project_id
                       union
                       select ow.worker_id from public.work_order_workers ow
                        join public.work_orders o on o.id = ow.order_id
                        where o.project_id = s.project_id and o.archived_at is null
                          and o.type::text = s.phase
                     ) q), '{}'::uuid[]) as assigned,
         true                                 as movable
    from public.planned_spans s

  union all

  select 'material', m.id, null, m.name, m.notes, m.expected_on, m.expected_on,
         case when m.received then 'Recibido' else 'Pendiente' end,
         m.project_id, wp.code, wp.client_name, '{}'::uuid[], false
    from public.materials m
    left join public.worker_projects wp on wp.id = m.project_id
   where m.archived_at is null and m.expected_on is not null
     and (wp.id is not null
          or (m.project_id is null and public.is_admin()))

  union all

  select f.type::text, f.id, f.code,
         coalesce(nullif(trim(f.title), ''), left(coalesce(f.description, ''), 60)),
         f.address, f.scheduled_date, f.scheduled_date, public.label_es(f.status),
         null, null, f.client_name,
         case when f.assigned_to is null then '{}'::uuid[] else array[f.assigned_to] end,
         false
    from public.worker_fichas f
   where f.archived_at is null
     and f.scheduled_date is not null
     and f.type in ('visita', 'aviso')

  union all

  -- PACK 5 · MEJORA 2 · UNA SOLA FILA por evento, del primer día al
  -- último. Es lo que hace que se pinte como una pastilla continua en
  -- vez de como varios eventos sueltos. Sin «end_day», principio y
  -- final coinciden, igual que antes.
  select 'otro', n.id, null, n.title, n.detail,
         n.day, coalesce(n.end_day, n.day), 'Evento',
         n.project_id, wp.code, wp.client_name, '{}'::uuid[], true
    from public.calendar_notes n
    left join public.worker_projects wp on wp.id = n.project_id

  union all

  -- La obra va de la primera fecha planificada de sus proyectos a la
  -- última, igual que en «v_calendar». No se arrastra: lo que se mueve
  -- son los proyectos.
  select 'obra', w.id, w.code, w.name,
         s.proyectos || ' proyecto(s)',
         s.desde, s.hasta,
         'Obra',
         null, w.code,
         c.name,
         '{}'::uuid[],
         false
    from public.works w
    left join public.clients c on c.id = w.client_id
    join public.work_summary s on s.work_id = w.id
   where w.archived_at is null
     and s.desde is not null and s.hasta is not null;

comment on view public.v_calendar_spans is
  'Lo mismo que «v_calendar», pero una fila por TRAMO (con «starts» y «ends») en lugar de una por día. Mismos permisos.';

comment on column public.v_calendar_spans.id is
  'PACK 5 · En fabricación y montaje, EL TRAMO. En lo demás, el elemento. Es lo que la pantalla usa para arrastrar, abrir y editar.';


-- ---------------------------------------------------------------------
-- C.4) «worker_projects» · CUÁNTOS PERIODOS TIENE CADA FASE
--
-- La vista del trabajador sigue leyendo el espejo para las fechas, que
-- es lo que se decidió. Pero el espejo no puede contar el hueco, y
-- quien va a la obra necesita saber que lo hay. Así que se añaden DOS
-- COLUMNAS AL FINAL con el número de tramos de cada fase: con eso la
-- pantalla puede decir «del 7 al 17 · 2 periodos» en vez de dar a
-- entender que se trabaja once días seguidos.
--
-- Al final, que es lo único que «create or replace view» permite. Las
-- columnas de siempre se quedan donde estaban.
-- ---------------------------------------------------------------------
create or replace view public.worker_projects with (security_barrier = true) as
  select p.id,
         p.code,
         p.name,
         p.description,
         p.measures,
         p.finish,
         p.location,
         p.address,
         p.observations,
         p.phase,
         p.no_assembly,
         p.budget_hours_fab,
         p.budget_hours_mont,
         p.client_id,
         c.name as client_name,
         p.archived_at,
         p.finished_at,
         p.created_at,
         p.updated_at,
         -- Las columnas nuevas van al final a propósito: «create or
         -- replace view» no permite reordenar ni renombrar las que ya
         -- existían, y así no hay que borrar la vista para cambiarla.
         p.fab_start,
         p.fab_end,
         p.mont_start,
         p.mont_end,
         p.fab_workers,
         p.mont_workers,
         least(p.fab_start, p.mont_start) as proximo,
         -- PACK 5 · MEJORA 1 · CUÁNTOS PERIODOS tiene cada fase.
         --
         -- Las cuatro columnas de fechas de arriba son el SOBRE de los
         -- tramos: un proyecto que fabrica del 7 al 9 y del 15 al 17
         -- sale aquí como «del 7 al 17». Para una lista que ordena por
         -- lo que toca antes eso vale, pero el trabajador que lo lee
         -- tiene derecho a saber que ahí dentro hay un hueco.
         --
         -- Se da el NÚMERO y no los tramos a propósito: así la lista de
         -- «mis proyectos» sigue siendo UNA consulta, y quien necesita
         -- las fechas exactas —la ficha del proyecto y el calendario—
         -- las pide donde están.
         (select count(*) from public.project_spans s
           where s.project_id = p.id and s.phase = 'fabricacion')::int as fab_spans,
         (select count(*) from public.project_spans s
           where s.project_id = p.id and s.phase = 'montaje')::int     as mont_spans
    from public.projects p
    left join public.clients c on c.id = p.client_id
   where public.is_admin() or public.worker_can_see_project(p.id);

comment on column public.worker_projects.fab_spans is
  'PACK 5 · Cuántos periodos de fabricación tiene. Más de uno quiere decir que entre «fab_start» y «fab_end» hay días sin trabajo.';
comment on column public.worker_projects.mont_spans is
  'PACK 5 · Lo mismo para el montaje.';


-- =====================================================================
-- BLOQUE D · MEJORA 4 · LA MENCIÓN LLEVA AL COMENTARIO
-- =====================================================================
--
-- EL DIAGNÓSTICO, PRIMERO, PORQUE ES PEOR DE LO QUE PARECÍA.
--
-- Hoy una mención en un comentario DE UN PARTE llega con el parte
-- dentro, así que al menos abre el parte. Pero una mención en el
-- comentario de un PROYECTO, de un PRESUPUESTO, de un AVISO o de una
-- OBRA llega sin destino ninguno: «post_comment» (archivo 46) llama a
-- «notify_user(..., p_order)» con «p_order» en nulo, y entonces la
-- notificación no apunta a nada. En pantalla eso es un aviso que NO SE
-- PUEDE PULSAR, porque «rutaDelAviso» devuelve nada.
--
-- El Pack 3 añadió «ficha_id» y «project_id» a «notifications» y enseñó
-- al aviso de material a llevar su proyecto, pero las menciones se
-- quedaron sin tocar. Esto lo cierra.
--
-- DOS COLUMNAS, Y LAS DOS HACEN FALTA:
--
--   · «comment_id» · el comentario concreto. Es lo que permite bajar
--     hasta él y destacarlo en vez de dejar al lector buscando entre
--     cuarenta comentarios;
--   · «work_id» · las obras admiten comentarios y menciones
--     —«post_comment» tiene su «p_work» y la pantalla de la obra tiene
--     su panel—, así que necesitan destino como los demás. Sin esta
--     columna, una mención en una obra seguiría sin poder pulsarse.
--
-- NO SE AÑADE NINGÚN DESTINO MÁS: las órdenes de trabajo ya tenían el
-- suyo y su pantalla se retiró en la fase 4, así que no se toca.
--
--
-- POR QUÉ «on delete set null» EN «comment_id» Y NO «cascade»
--
-- Con «cascade», borrar un comentario se llevaría la notificación por
-- delante y el aviso desaparecería de la campana sin más. Con «set
-- null», el aviso SOBREVIVE: sigue llevando el proyecto o el parte, así
-- que abre el elemento igual, y lo único que no encuentra es el
-- comentario. Eso es lo que permite enseñar un mensaje en vez de un
-- hueco, que es lo que se pidió.
--
-- (Hoy no hay ninguna manera de eliminar un comentario: no hay política
-- de borrado, ni función, ni botón. Pero un comentario SÍ desaparece
-- cuando se elimina su proyecto o su parte, y entonces esto es lo que
-- decide qué se ve.)
-- ---------------------------------------------------------------------
alter table public.notifications
  add column if not exists comment_id uuid references public.comments(id) on delete set null,
  add column if not exists work_id    uuid references public.works(id)    on delete cascade;

comment on column public.notifications.comment_id is
  'PACK 5 · El comentario que generó el aviso, para poder bajar hasta él y destacarlo. «on delete set null»: si el comentario desaparece, el aviso sigue abriendo su elemento.';
comment on column public.notifications.work_id is
  'PACK 5 · La obra a la que lleva el aviso. Las obras admiten comentarios y menciones, así que necesitan destino como los demás.';

-- Toda columna de clave ajena, su índice no parcial y con la columna
-- primera (regla de la casa: «70_tests_fase7.sql», prueba «indices»).
create index if not exists notifications_comment_idx on public.notifications (comment_id);
create index if not exists notifications_work_idx    on public.notifications (work_id);


-- ---------------------------------------------------------------------
-- D.2) AVISAR DE UNA MENCIÓN, CON TODO LO QUE HACE FALTA PARA VOLVER
--
-- Una función propia en vez de añadirle parámetros a «notify_user»:
-- esa la llaman veinte sitios y añadirle argumentos con valor por
-- omisión CREARÍA UNA SEGUNDA función con otra firma, dejando a
-- PostgREST sin saber a cuál llamar. Es el mismo problema de
-- «save_calendar_note» del bloque B, y aquí se evita de raíz.
--
-- Conserva las dos reglas de «notify_user» letra por letra: nadie se
-- avisa a sí mismo, y a quien está desactivado no se le avisa.
-- ---------------------------------------------------------------------
create or replace function public.notify_mention(
  p_user uuid, p_title text, p_body text, p_comment uuid,
  p_ficha uuid default null, p_project uuid default null,
  p_order uuid default null, p_report uuid default null,
  p_work uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_user = auth.uid() then return; end if;

  insert into public.notifications
    (user_id, kind, title, body, comment_id,
     ficha_id, project_id, order_id, report_id, work_id, is_demo)
  select p_user, 'comentario', p_title, p_body, p_comment,
         p_ficha, p_project, p_order, p_report, p_work,
         coalesce((select c.is_demo from public.comments c where c.id = p_comment), false)
   where exists (select 1 from public.profiles where id = p_user and active);
end $$;

comment on function public.notify_mention(uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid) is
  'PACK 5 · Avisa a alguien de que le han mencionado, llevando el comentario Y su elemento, para que el aviso pueda abrirlo y bajar hasta él.';

revoke all     on function public.notify_mention(uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid)
  from anon, public;
grant  execute on function public.notify_mention(uuid, text, text, uuid, uuid, uuid, uuid, uuid, uuid)
  to service_role;


-- ---------------------------------------------------------------------
-- D.3) «post_comment», llevando el comentario en el aviso
--
-- La definición VIVA del archivo 46 con UN solo cambio, en el bucle que
-- avisa a los mencionados. Todo lo demás —las comprobaciones de
-- permisos, el límite de 4.000 caracteres, el «un comentario cuelga de
-- una sola cosa», las menciones solo a quien puede leerlo y el apaño de
-- «app.mentions» para que el disparador no avise además a todo el
-- mundo— se conserva letra por letra.
-- ---------------------------------------------------------------------
create or replace function public.post_comment(
  p_body          text,
  p_ficha         uuid default null,
  p_project       uuid default null,
  p_order         uuid default null,
  p_report        uuid default null,
  p_work          uuid default null,
  p_target_worker uuid default null,
  p_mentions      uuid[] default '{}')
returns public.comments
language plpgsql security definer set search_path = public as $$
declare
  c public.comments;
  v_texto text := nullif(btrim(coalesce(p_body, '')), '');
  v_ids uuid[];
  v_donde text;
  v_titulo text;
  v_uno uuid;
begin
  if v_texto is null then
    raise exception 'Escribe un comentario antes de enviarlo' using errcode = '22023';
  end if;
  if length(v_texto) > 4000 then
    raise exception 'El comentario es demasiado largo (máximo 4.000 caracteres)'
      using errcode = '22023';
  end if;

  -- Tiene que colgar de algo, y de UNA sola cosa.
  if (case when p_ficha   is not null then 1 else 0 end
    + case when p_project is not null then 1 else 0 end
    + case when p_order   is not null then 1 else 0 end
    + case when p_report  is not null then 1 else 0 end
    + case when p_work    is not null then 1 else 0 end) <> 1 then
    raise exception 'Un comentario cuelga de una sola cosa' using errcode = '22023';
  end if;

  -- EL PERMISO. La función es «security definer», así que las políticas
  -- de la tabla no se aplican aquí y hay que comprobarlo a mano. Se usa
  -- la misma función que la lista de candidatos, que a su vez repite la
  -- condición de la política «comments_insert».
  if not public.can_comment_on(p_ficha, p_project, p_order, p_report, p_work) then
    raise exception 'No tienes permisos para comentar aquí' using errcode = '42501';
  end if;

  -- LAS MENCIONES: solo a quien puede ver el comentario. Mencionar a
  -- otro le avisaría de algo que no podría abrir.
  select coalesce(array_agg(distinct u.id), '{}') into v_ids
    from unnest(coalesce(p_mentions, '{}')) u(id)
   where u.id is not null and u.id <> auth.uid();

  if array_length(v_ids, 1) > 0 and exists (
    select 1 from unnest(v_ids) u(id)
     where not exists (
       select 1 from public.comment_mention_candidates(
                      p_ficha, p_project, p_order, p_report, p_work) k
        where k.id = u.id)) then
    raise exception 'Solo puedes mencionar a quien puede ver este comentario'
      using errcode = '42501';
  end if;

  -- Se avisa al disparador de que este comentario lleva menciones, para
  -- que no avise además a todo el mundo. Es «true»: vale solo para esta
  -- transacción y no se queda pegado a la conexión.
  perform set_config('app.mentions',
    case when array_length(v_ids, 1) > 0 then array_to_string(v_ids, ',') else '' end,
    true);

  insert into public.comments
    (ficha_id, project_id, order_id, report_id, work_id, author_id, body, target_worker_id)
  values (p_ficha, p_project, p_order, p_report, p_work, auth.uid(), v_texto, p_target_worker)
  returning * into c;

  if array_length(v_ids, 1) > 0 then
    insert into public.comment_mentions (comment_id, user_id)
    select c.id, u.id from unnest(v_ids) u(id)
    on conflict do nothing;

    select coalesce(
      (select code from public.projects      where id = p_project),
      (select code from public.work_reports  where id = p_report),
      (select code from public.work_orders   where id = p_order),
      (select code from public.fichas        where id = p_ficha),
      (select code from public.works         where id = p_work))
      into v_donde;

    v_titulo := public.actor_name() || ' te ha mencionado'
                || coalesce(' en ' || v_donde, '');

    /*
      PACK 5 · MEJORA 4 · AQUÍ ESTABA EL AGUJERO.

      ANTES: si el comentario era de un PARTE, el aviso llevaba el
      parte; en cualquier otro caso llamaba a «notify_user» con
      «p_order», que en un comentario de proyecto, presupuesto, aviso u
      obra vale NULO. Resultado: un aviso de mención sin destino, que en
      pantalla no se puede ni pulsar.

      AHORA: el aviso lleva EL COMENTARIO y EL ELEMENTO del que cuelga,
      sea el que sea. Con eso la campana puede abrir el sitio correcto y
      bajar hasta el comentario exacto.
    */
    foreach v_uno in array v_ids loop
      perform public.notify_mention(v_uno, v_titulo, left(v_texto, 160), c.id,
                                    p_ficha, p_project, p_order, p_report, p_work);
    end loop;
  end if;

  -- Se suelta, para no afectar a nada que venga después en la misma
  -- transacción.
  perform set_config('app.mentions', '', true);
  return c;
end $$;

comment on function public.post_comment(text, uuid, uuid, uuid, uuid, uuid, uuid, uuid[]) is
  'Guarda un comentario y, si menciona a alguien, lo guarda y le avisa LLEVANDO EL COMENTARIO, para que el aviso pueda bajar hasta él. Solo se puede mencionar a quien puede ver el comentario.';


-- =====================================================================
-- COMPROBAR QUE QUEDÓ BIEN
-- =====================================================================
--
-- 1) LA MIGRACIÓN DE LAS FECHAS ANTIGUAS · tiene que dar 0 filas. Si
--    diera alguna, ahí habría una fecha que no se convirtió en tramo.
-- select p.code,
--        p.fab_start, p.fab_end, p.mont_start, p.mont_end
--   from public.projects p
--  where (p.fab_start  is not null and not exists (
--           select 1 from public.project_spans s
--            where s.project_id = p.id and s.phase = 'fabricacion'))
--     or (p.mont_start is not null and not exists (
--           select 1 from public.project_spans s
--            where s.project_id = p.id and s.phase = 'montaje'));

-- 2) EL ESPEJO CUADRA CON LOS TRAMOS · también 0 filas.
-- select p.code, p.fab_start, f.desde, p.fab_end, f.hasta
--   from public.projects p
--   left join (select project_id, min(starts) desde, max(ends) hasta
--                from public.project_spans where phase = 'fabricacion'
--               group by project_id) f on f.project_id = p.id
--  where p.fab_start is distinct from f.desde
--     or p.fab_end   is distinct from f.hasta;

-- 3) CUÁNTOS TRAMOS HAY, POR FASE.
-- select phase, count(*) as tramos, count(distinct project_id) as proyectos,
--        count(*) filter (where manual) as a_mano
--   from public.project_spans group by phase;

-- 4) Y LOS PROYECTOS CON MÁS DE UN TRAMO EN UNA FASE, que es la
--    funcionalidad nueva. Recién ejecutada la migración sale vacío:
--    todavía nadie ha añadido un segundo tramo.
-- select p.code, s.phase, count(*) as tramos,
--        string_agg(to_char(s.starts, 'DD/MM') || '–' || to_char(s.ends, 'DD/MM'),
--                   ', ' order by s.starts) as periodos
--   from public.project_spans s join public.projects p on p.id = s.project_id
--  group by p.code, s.phase having count(*) > 1 order by p.code;

-- 5) LOS EVENTOS «OTROS» DE VARIOS DÍAS.
-- select title, day, end_day, (coalesce(end_day, day) - day + 1) as dias
--   from public.calendar_notes order by day desc;

-- 6) LAS COLUMNAS DE DESTINO DE UN AVISO · tienen que salir las seis.
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'notifications'
--    and column_name like '%_id' order by column_name;
-- comment_id, ficha_id, order_id, project_id, report_id, work_id

-- 7) Y QUE UNA MENCIÓN LLEVA SU COMENTARIO.
-- select n.title, n.comment_id is not null as lleva_comentario,
--        coalesce(n.project_id::text, n.report_id::text, n.ficha_id::text,
--                 n.work_id::text, '(sin elemento)') as elemento
--   from public.notifications n
--  where n.kind = 'comentario' order by n.created_at desc limit 10;
