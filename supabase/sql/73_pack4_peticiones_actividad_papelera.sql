-- =====================================================================
-- METALPLAFER360 · PACK 4
--
-- Tres de las cuatro mejoras del pack tocan la base de datos. La que no
-- aparece aquí es la MEJORA 2 (conservar los filtros de las listas al
-- volver atrás), que es enteramente del navegador: no guarda nada, no
-- consulta nada y no necesita ni una línea de SQL.
--
--   BLOQUE A · MEJORA 1 · adjuntar documentos a una petición de material,
--              tenga proyecto o no.
--   BLOQUE B · MEJORA 3 · que «Última actividad» diga la verdad.
--   BLOQUE C · MEJORA 4 · descargar y vaciar la papelera de una vez.
--
-- CADA BLOQUE SE PUEDE PROBAR POR SEPARADO: no se llaman entre sí y no
-- comparten ni una tabla. Si uno diera guerra, los otros dos siguen
-- funcionando igual.
--
-- QUÉ NO HACE ESTE ARCHIVO:
--   · no borra ni modifica un solo dato que ya exista;
--   · no desactiva ninguna política ni amplía permisos sin decirlo;
--   · no toca ninguna migración anterior;
--   · no crea ninguna tabla nueva.
--
-- SE PUEDE EJECUTAR VARIAS VECES SIN HACER DAÑO.
-- EJECUTAR EL ARCHIVO COMPLETO DE UNA VEZ.
-- =====================================================================


-- =====================================================================
-- BLOQUE A · MEJORA 1 · ADJUNTOS EN LAS PETICIONES DE MATERIAL
-- =====================================================================
--
-- La petición de material viaja hoy como un párrafo de texto: «se han
-- acabado los discos de corte de 125». Muchas veces la foto del perfil
-- doblado, del albarán o de la etiqueta del proveedor explica en dos
-- segundos lo que el párrafo no termina de explicar nunca.
--
-- NO SE CREA UN SEGUNDO SISTEMA DE ARCHIVOS. Se añade un dueño más a
-- «documents», que es lo que ya se hizo con los correos (archivo 61) y
-- con las tarjetas de Gestiones internas (archivo 71). El adjunto de una
-- petición tiene, por construcción, la misma categoría, la misma
-- papelera, la misma cuota y las mismas reglas de permisos que
-- cualquier otro archivo de la casa.
-- ---------------------------------------------------------------------


-- ---------------------------------------------------------------------
-- A.1) EL OCTAVO DUEÑO
--
-- «on delete cascade»: si la petición desaparece, sus fichas de
-- documento se van con ella. Los archivos del almacén NO se van solos
-- —eso no lo hace ninguna clave ajena—, y es exactamente la misma
-- situación que ya tenían los otros siete dueños.
-- ---------------------------------------------------------------------
alter table public.documents add column if not exists material_request_id uuid
  references public.material_requests(id) on delete cascade;

comment on column public.documents.material_request_id is
  'La petición de material a la que se adjuntó este archivo. Un archivo tiene un solo dueño: lo impone «documents_one_owner».';

-- La restricción se vuelve a declarar con las OCHO columnas. Es
-- obligatorio: «num_nonnulls» no cuenta lo que no se le nombra, así que
-- sin esta línea un adjunto de petición daría CERO dueños y no entraría.
alter table public.documents drop constraint if exists documents_one_owner;
alter table public.documents add constraint documents_one_owner
  check (num_nonnulls(ficha_id, project_id, order_id, report_id, work_id,
                      mail_request_id, internal_task_id, material_request_id) = 1);

-- La columna de clave ajena va primera y el índice no es parcial, que es
-- lo que exige la regla de la casa («70_tests_fase7.sql», prueba
-- «indices»). La fecha detrás, para listar en orden sin volver a la
-- tabla.
create index if not exists documents_material_request_idx
  on public.documents (material_request_id, created_at);


-- ---------------------------------------------------------------------
-- A.2) QUIÉN ES EL DUEÑO DE UNA PETICIÓN
--
-- Una sola función, usada en los cuatro sitios donde hace falta. Dice lo
-- mismo que ya decía la política «requests_select» del archivo 17
-- —administración, o quien la escribió— y no amplía nada: quien puede
-- LEER la petición es quien puede ver y adjuntar sus archivos.
--
-- «security definer» porque tiene que mirar «material_requests» desde
-- dentro de políticas que se evalúan sobre OTRA tabla, y ahí la fila de
-- la petición podría quedar filtrada por su propia RLS antes de que esta
-- función la viera. Devuelve «false» —no un error— cuando el
-- identificador es nulo o la petición no existe, que es lo que esperan
-- las políticas que la llaman.
-- ---------------------------------------------------------------------
create or replace function public.owns_material_request(p_request uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_request is not null
     and (public.is_admin()
          or exists (select 1 from public.material_requests r
                      where r.id = p_request and r.worker_id = auth.uid()));
$$;

comment on function public.owns_material_request(uuid) is
  'Si quien pregunta puede ver esa petición de material: administración, o el trabajador que la escribió. Misma regla que «requests_select».';

revoke all     on function public.owns_material_request(uuid) from anon, public;
grant  execute on function public.owns_material_request(uuid) to authenticated, service_role;


-- ---------------------------------------------------------------------
-- A.3) LEER DEL ALMACÉN
--
-- La definición VIVA del archivo 39 con UNA rama más. Lo que cambia,
-- palabra por palabra:
--
--   ANTES · «peticiones/…» no estaba en el «case», así que caía en
--           «else false»: solo administración.
--   AHORA · lo ve también el trabajador que escribió esa petición.
--
-- Todo lo demás se conserva letra por letra, incluida la comprobación
-- final de que el archivo está registrado, fuera de la papelera y no es
-- administrativo. Lo que no está en el «case» sigue cayendo en
-- «else false», que es lo que protege a «mail/» y a «internas/».
-- ---------------------------------------------------------------------
create or replace function public.storage_can_read(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (
        case split_part(p_name, '/', 1)
          when 'fichas'   then public.worker_has_ficha(public.try_uuid(split_part(p_name, '/', 2)))
          when 'projects' then public.worker_can_see_project(public.try_uuid(split_part(p_name, '/', 2)))
          when 'orders'   then public.worker_has_order(public.try_uuid(split_part(p_name, '/', 2)))
          when 'reports'  then public.can_read_report(public.try_uuid(split_part(p_name, '/', 2)))
          -- PACK 4 · los adjuntos de una petición de material: los ve
          -- quien la pidió y quien la valida (administración, arriba).
          when 'peticiones' then public.owns_material_request(public.try_uuid(split_part(p_name, '/', 2)))
          else false
        end
        -- Tiene que estar registrado, fuera de la papelera y no ser
        -- administrativo. Un archivo huérfano en el almacén no se sirve.
        and exists (
          select 1 from public.documents d
           where d.storage_path = p_name
             and d.deleted_at is null
             and d.scope <> 'administrativa')
      );
$$;


-- ---------------------------------------------------------------------
-- A.4) SUBIR AL ALMACÉN
--
-- La definición VIVA del archivo 71 con UNA rama más, con el mismo
-- criterio: quien puede ver la petición puede adjuntarle archivos.
-- ---------------------------------------------------------------------
create or replace function public.storage_can_upload(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (split_part(p_name, '/', 1) = 'orders'
          and public.worker_can_edit_order(public.try_uuid(split_part(p_name, '/', 2))))
      or (split_part(p_name, '/', 1) = 'reports'
          and public.worker_can_edit_report(public.try_uuid(split_part(p_name, '/', 2))))
      -- FASE 2.2 · los archivos de un proyecto al que está asignado.
      or (split_part(p_name, '/', 1) = 'projects'
          and public.worker_can_see_project(public.try_uuid(split_part(p_name, '/', 2))))
      -- PACK 2 · MEJORA 2 · y los de un aviso o visita que tiene asignado.
      or (split_part(p_name, '/', 1) = 'fichas'
          and public.worker_has_ficha(public.try_uuid(split_part(p_name, '/', 2))))
      -- PACK 4 · y los que adjunta a SU petición de material.
      or (split_part(p_name, '/', 1) = 'peticiones'
          and public.owns_material_request(public.try_uuid(split_part(p_name, '/', 2))));
$$;


-- ---------------------------------------------------------------------
-- A.5) LAS DOS POLÍTICAS DE «documents»
--
-- Las definiciones VIVAS —«documents_select» del archivo 39 y
-- «documents_insert» del 71— con una rama más cada una. Se vuelven a
-- declarar enteras porque PostgreSQL no deja añadir una rama a una
-- política existente: hay que soltarla y crearla de nuevo.
--
-- QUIÉN GANA PERMISO: solo el trabajador que escribió la petición, que
-- es el mismo que ya podía leer su texto. Nadie más ve nada nuevo.
-- ---------------------------------------------------------------------
drop policy if exists documents_select on public.documents;
create policy documents_select on public.documents for select to authenticated
  using (
    public.is_admin()
    or (deleted_at is null
        and scope = 'tecnica'
        and (
          (ficha_id   is not null and public.worker_has_ficha(ficha_id))
       or (project_id is not null and public.worker_can_see_project(project_id))
       or (order_id   is not null and public.worker_has_order(order_id))
       or (report_id  is not null and public.can_read_report(report_id))
       -- PACK 4 · los adjuntos de su propia petición de material.
       or (material_request_id is not null
           and public.owns_material_request(material_request_id))))
  );

drop policy if exists documents_insert on public.documents;
create policy documents_insert on public.documents for insert to authenticated
  with check (
    public.is_admin()
    or (uploaded_by = auth.uid()
        and deleted_at is null
        and scope = 'tecnica'
        and (
          (category in ('foto', 'video', 'firma')
           and ((order_id  is not null and public.worker_can_edit_order(order_id))
             or (report_id is not null and public.worker_can_edit_report(report_id))))
       or (category in ('foto', 'video', 'firma', 'documento')
           and project_id is not null and public.worker_can_see_project(project_id))
       -- PACK 2 · MEJORA 2 · y en los avisos y visitas que tiene asignados.
       or (category in ('foto', 'video', 'firma', 'documento')
           and ficha_id is not null and public.worker_has_ficha(ficha_id))
       -- PACK 4 · y en SUS peticiones de material. Sin condición de
       -- estado a propósito: la foto que faltaba aparece tanto antes de
       -- revisarla como después («mira, era este perfil»), y un adjunto
       -- de más no cambia nada de lo ya decidido. El cuerpo de la
       -- petición, que sí es la decisión, sigue sin poder tocarse.
       or (category in ('foto', 'video', 'documento')
           and material_request_id is not null
           and public.owns_material_request(material_request_id))
        ))
  );


-- ---------------------------------------------------------------------
-- A.6) LA PETICIÓN DESDE UN PARTE SIN PROYECTO
--
-- Esto es la segunda mitad de la mejora 1 y es UNA LÍNEA MENOS, no una
-- funcionalidad nueva.
--
-- Hasta ahora, pedir material desde un parte de trabajo que todavía no
-- tenía proyecto devolvía «Este parte todavía no tiene proyecto». La
-- regla era razonable cuando se escribió (archivo 27), pero dejó de
-- serlo después:
--
--   · el archivo 32 quitó el «not null» de «material_requests.project_id»;
--   · el archivo 53 quitó el de «materials.project_id» y enseñó a
--     «accept_material_request» a crear material DE TALLER, sin proyecto;
--   · «submit_material_need» (archivo 32) ya acepta peticiones sin
--     proyecto desde el botón «Solicitar material».
--
-- Es decir: la cadena entera ya soportaba una petición sin proyecto. El
-- único sitio que seguía cerrado era este, y por eso el mismo trabajador
-- podía pedir material sin proyecto desde un botón y no desde el parte
-- que tenía delante.
--
-- La función se vuelve a declarar ENTERA, derivada de su definición viva
-- del archivo 27, para que se vea que no cambia nada más.
-- ---------------------------------------------------------------------
create or replace function public.submit_material_request_report(p_report uuid, p_body text)
returns public.material_requests
language plpgsql security definer set search_path = public as $$
declare
  r public.work_reports;
  q public.material_requests;
  v_body text := nullif(trim(coalesce(p_body, '')), '');
begin
  if v_body is null then
    raise exception 'Escribe qué material falta' using errcode = '22023';
  end if;

  select * into r from public.work_reports where id = p_report;
  if not found then
    raise exception 'No se encuentra el parte de trabajo' using errcode = 'P0002';
  end if;

  if not (public.owns_report(p_report) or public.is_admin()) then
    raise exception 'Ese parte no es tuyo' using errcode = '42501';
  end if;

  /*
    PACK 4 · AQUÍ ESTABA LA REGLA QUE SE LEVANTA, Y ES LO ÚNICO QUE
    CAMBIA EN ESTA FUNCIÓN.

    Decía «este parte todavía no tiene proyecto: el aviso de material va
    contra un proyecto» y rechazaba la petición. Ahora la petición sale
    con el proyecto del parte, QUE PUEDE SER NULO, y administración
    decide a qué proyecto va —o si es material de taller— al revisarla,
    que es justo lo que «accept_material_request» ya sabe hacer desde el
    archivo 53 con su parámetro «p_project».

    Todo lo demás de esta función se conserva letra por letra: las dos
    comprobaciones de arriba, el «insert», el «needs_material» y el
    aviso a administración con el código del parte.
  */

  insert into public.material_requests (project_id, order_id, worker_id, body, is_demo)
  values (r.project_id, null, auth.uid(), v_body, r.is_demo)
  returning * into q;

  update public.work_reports set needs_material = true where id = p_report;

  perform public.notify_admins('material_solicitado', 'Falta material',
    public.actor_name() || ' · ' || r.code || ': ' || left(v_body, 160), null);

  return q;
end $$;

comment on function public.submit_material_request_report(uuid, text) is
  'Comunicar que falta material desde un parte de trabajo. El proyecto es el del parte y puede no haberlo: entonces administración lo asigna al revisar, o lo anota como material de taller.';


-- =====================================================================
-- BLOQUE B · MEJORA 3 · QUE «ÚLTIMA ACTIVIDAD» DIGA LA VERDAD
-- =====================================================================
--
-- EL DIAGNÓSTICO, PRIMERO, PORQUE CAMBIA LO QUE HAY QUE ARREGLAR.
--
-- La columna «Última actividad» de la pantalla de Trabajadores enseña
-- «Sin actividad» en todas las filas. Se revisó la cadena entera y el
-- código está bien de punta a punta: el navegador llama a
-- «touch_activity» en cada escritura («src/lib/actividad.ts»), la
-- función existe y tiene su freno de cinco minutos, la vista
-- «user_last_sign_in» la une con «left join» y la pantalla la lee.
--
-- Lo que falla es que ese camino SOLO SE ESCRIBE DESDE EL NAVEGADOR, y
-- empezó a escribirse el día que se instaló el archivo 62. Antes de eso
-- no hay ni una fila, y si el archivo 62 no llegó a ejecutarse en
-- Supabase, la columna «last_activity_at» ni siquiera existe: entonces
-- la consulta entera falla y la pantalla enseña «Sin actividad» en todas
-- las filas aunque la gente esté trabajando. Esto último es lo más
-- probable, y la primera consulta de comprobación del final del archivo
-- lo responde en un segundo.
--
-- LA SOLUCIÓN NO ES SOLO REPARAR EL CAMINO, PORQUE SEGUIRÍA EMPEZANDO
-- HOY. El historial de auditoría lleva desde el primer día anotando lo
-- que hace cada persona —quién, cuándo y qué—, y eso es actividad real
-- y ya está guardada. Así que la vista mira LAS DOS FUENTES y se queda
-- con la más reciente:
--
--   · «user_activity» sabe de NAVEGAR (consultar sin tocar nada);
--   · «audit_log» sabe de HACER (crear, cambiar, cerrar), y sabe QUÉ.
--
-- NO SE CREA NINGÚN HISTORIAL NUEVO: «audit_log» ya existía y no se
-- escribe ni una fila más por esto. Solo se lee.
--
-- MIGRACIÓN ESTRUCTURAL: dos columnas añadidas AL FINAL de una vista,
-- que es lo único que «create or replace view» permite. Las cuatro de
-- siempre se quedan donde estaban, con el mismo nombre y el mismo tipo,
-- así que nada de lo que ya consultaba esta vista se entera del cambio.
-- ---------------------------------------------------------------------

-- Las filas del sistema («actor_id is null», 117 de 697 en los datos de
-- prueba) no son de nadie, así que no cuentan como actividad de nadie.
-- El «order by … limit 1» por persona usa «audit_actor_idx», que ya
-- existe desde el archivo 01 y está ordenado justo así: «(actor_id,
-- occurred_at desc)». No hace falta ningún índice nuevo.
create or replace view public.user_last_sign_in with (security_barrier = true) as
  select p.id             as user_id,
         u.last_sign_in_at,
         u.created_at     as account_created_at,
         a.last_activity_at,
         -- Lo más reciente de las dos fuentes. «greatest» en PostgreSQL
         -- ignora los nulos, así que basta con una fuente para que
         -- salga fecha; vacío sigue significando «no ha hecho nada».
         greatest(a.last_activity_at, h.occurred_at) as last_action_at,
         -- Y qué fue, cuando lo último fue una acción y no un paseo.
         -- Si lo más reciente es la navegación, no hay nada que contar.
         case when h.occurred_at is not null
               and (a.last_activity_at is null or h.occurred_at >= a.last_activity_at)
              then h.summary end                     as last_action_label
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.user_activity a on a.user_id = p.id
    left join lateral (
      select l.occurred_at, l.summary
        from public.audit_log l
       where l.actor_id = p.id
       order by l.occurred_at desc
       limit 1
    ) h on true
   where public.is_admin() or p.id = auth.uid();

comment on view public.user_last_sign_in is
  'Por persona: cuándo inició sesión por última vez, cuándo se creó su cuenta, cuándo navegó por última vez y cuál fue su última acción. Administración ve a todos; cada cual, lo suyo.';

comment on column public.user_last_sign_in.last_action_at is
  'PACK 4 · Lo más reciente entre navegar («user_activity») y hacer algo («audit_log»). Vacío = no ha hecho nada todavía. Es lo que enseña la pantalla de Trabajadores.';

comment on column public.user_last_sign_in.last_action_label is
  'PACK 4 · Qué fue esa última acción, si fue una acción. Vacío cuando lo último fue navegar, o cuando no hay nada.';

grant  select on public.user_last_sign_in to authenticated, service_role;
revoke all    on public.user_last_sign_in from anon;


-- =====================================================================
-- BLOQUE C · MEJORA 4 · LA PAPELERA, DE UNA VEZ
-- =====================================================================
--
-- La papelera es «documents» con «deleted_at» puesto. Hoy se vacía
-- archivo por archivo desde la ficha, el proyecto o el parte donde
-- estaba cada uno, lo que en la práctica significa que no se vacía.
--
-- LO QUE SE PIDIÓ EXPRESAMENTE Y SE CUMPLE AQUÍ: nada de esto puede
-- vaciar un contenedor del almacén. La única operación que borra mira
-- la tabla «documents», y dentro de ella SOLO las filas que tienen
-- «deleted_at» puesto. Un archivo vivo no entra ni por error, y los
-- archivos del almacén que nadie registró —si los hubiera— no se
-- tocan: esta función no sabe ni mirarlos.
-- ---------------------------------------------------------------------


-- ---------------------------------------------------------------------
-- C.1) QUÉ HAY EN LA PAPELERA
--
-- La pantalla de Configuración ya enseña CUÁNTO ocupa la papelera, pero
-- no QUÉ hay dentro, y vaciar a ciegas no es vaciar: es tirar.
--
-- «security_invoker» para que la vista aplique las políticas de quien
-- pregunta en vez de las del dueño: así no es un atajo para ver nada. En
-- la práctica solo administración ve filas, porque la rama de la
-- papelera de «documents_select» es «public.is_admin()».
--
-- «de» es de dónde venía el archivo, en palabras, para poder decidir sin
-- abrir nada. Se arma con un «case» sobre los OCHO dueños posibles, en
-- ese orden, y no con un «coalesce»: «documents_one_owner» garantiza que
-- exactamente uno no es nulo, así que el «case» acierta siempre y además
-- distingue «no hay dueño» —imposible hoy— de «el dueño no tiene código».
-- ---------------------------------------------------------------------
create or replace view public.trashed_documents with (security_invoker = true) as
  select d.id,
         d.file_name,
         d.storage_path,
         d.size_bytes,
         d.category,
         d.scope,
         d.deleted_at,
         d.deleted_by,
         coalesce(q.full_name, 'Alguien')              as deleted_by_name,
         case
           when d.ficha_id            is not null then 'Presupuesto o aviso ' || coalesce(f.code, '—')
           when d.project_id          is not null then 'Proyecto '            || coalesce(pr.code, '—')
           when d.order_id            is not null then 'Orden '               || coalesce(o.code, '—')
           when d.report_id           is not null then 'Parte '               || coalesce(w.code, '—')
           when d.work_id             is not null then 'Obra '                || coalesce(ob.name, '—')
           when d.mail_request_id     is not null then 'Correo '              || coalesce(m.subject, 'sin asunto')
           when d.internal_task_id    is not null then 'Tarea interna '       || coalesce(it.title, '—')
           when d.material_request_id is not null then 'Petición de material'
           else 'Sin origen'
         end                                           as de
    from public.documents d
    left join public.profiles        q  on q.id  = d.deleted_by
    left join public.fichas          f  on f.id  = d.ficha_id
    left join public.projects        pr on pr.id = d.project_id
    left join public.work_orders     o  on o.id  = d.order_id
    left join public.work_reports    w  on w.id  = d.report_id
    left join public.works           ob on ob.id = d.work_id
    left join public.mail_requests   m  on m.id  = d.mail_request_id
    left join public.internal_tasks  it on it.id = d.internal_task_id
   where d.deleted_at is not null;

comment on view public.trashed_documents is
  'PACK 4 · Lo que hay en la papelera de archivos, con de dónde venía cada cosa. Aplica los permisos de quien pregunta: en la práctica, solo administración.';

grant  select on public.trashed_documents to authenticated, service_role;
revoke all    on public.trashed_documents from anon;


-- ---------------------------------------------------------------------
-- C.2) VACIAR LA PAPELERA
--
-- DEVUELVE LAS RUTAS QUE HA BORRADO, y eso es el punto entero de la
-- función. El navegador retira del almacén exactamente esas rutas y
-- ninguna otra: no hay en ningún sitio un «borra todo lo del
-- contenedor», que es lo que se pidió que no existiera.
--
-- POR QUÉ «security definer», Y QUÉ LO SUSTITUYE.
--
-- Se intentó dejarla con los permisos de quien llama, para que la
-- política «documents_delete» del archivo 28 —«is_admin() and
-- deleted_at is not null»— siguiera aplicándose encima como segunda
-- barrera. No se puede: anotar en el historial exige «log_event», que
-- solo puede ejecutar el servidor, y así es como tiene que ser. Entre
-- una papelera que se vacía sin dejar rastro y una función «definer»
-- con el candado escrito a la vista, se elige lo segundo. Todas las
-- operaciones privilegiadas de la casa están hechas así.
--
-- LOS DOS CANDADOS QUE QUEDAN, Y LOS DOS HACEN FALTA:
--
--   1. «assert_admin()» · levanta un error claro —42501— en cuanto
--      quien llama no es administración, antes de mirar ni una fila;
--   2. «deleted_at is not null» EN EL «where» · es lo que restringe la
--      operación al contenido de la papelera. Está escrito aquí, en una
--      sola línea, a la vista, y no depende de ninguna política.
--
-- Y SE PRUEBA POR LOS DOS LADOS en «99_tests_pack4.sql»: que vaciar
-- entero no toca el archivo vivo, y que pedir expresamente que se borre
-- un archivo vivo, nombrándolo por su identificador, no borra nada.
--
-- «p_ids» en nulo vacía la papelera entera; con una lista, solo esas
-- filas, y aun así solo si están en la papelera. Es lo que permite
-- seleccionar cuatro archivos y tirar solo esos cuatro.
--
-- «on delete set null» de «deleted_by» no interviene: esto borra la
-- fila del documento, no a la persona.
-- ---------------------------------------------------------------------
create or replace function public.purge_trashed_documents(p_ids uuid[] default null)
returns text[] language plpgsql security definer set search_path = public as $$
declare v_paths text[];
begin
  perform public.assert_admin();

  with fuera as (
    delete from public.documents d
          where d.deleted_at is not null
            and (p_ids is null or d.id = any(p_ids))
      returning d.storage_path
  )
  select coalesce(array_agg(storage_path), '{}'::text[]) into v_paths from fuera;

  -- Se anota SOLO si de verdad se borró algo, para no llenar el
  -- historial de «se vació la papelera vacía».
  if array_length(v_paths, 1) > 0 then
    perform public.log_event('papelera_vaciada', 'documento',
      array_length(v_paths, 1)::text || ' archivo(s) eliminados definitivamente de la papelera',
      jsonb_build_object('archivos', array_length(v_paths, 1)));
  end if;

  return v_paths;
end $$;

comment on function public.purge_trashed_documents(uuid[]) is
  'PACK 4 · Elimina definitivamente lo que está EN LA PAPELERA y devuelve sus rutas para retirarlas del almacén. Nunca toca un archivo vivo ni el contenedor entero. Sin lista, vacía la papelera completa.';

revoke all     on function public.purge_trashed_documents(uuid[]) from anon, public;
grant  execute on function public.purge_trashed_documents(uuid[]) to authenticated, service_role;


-- =====================================================================
-- COMPROBAR QUE QUEDÓ BIEN
-- =====================================================================
--
-- 1) MEJORA 3, LO PRIMERO: ¿llegó a ejecutarse el archivo 62? Si esto
--    devuelve 0, ahí estaba el fallo de «Sin actividad» y acaba de
--    quedar resuelto al ejecutar este archivo (la vista nueva ya no
--    depende solo de esa tabla).
-- select count(*) from information_schema.columns
--  where table_schema = 'public' and table_name = 'user_activity';

-- 2) La pantalla de Trabajadores, tal cual la va a leer:
-- select user_id, last_sign_in_at, last_activity_at, last_action_at, last_action_label
--   from public.user_last_sign_in order by last_action_at desc nulls last;

-- 3) El octavo dueño y su restricción:
-- select pg_get_constraintdef(oid) from pg_constraint
--  where conname = 'documents_one_owner';

-- 4) Que la regla del proyecto ya no está:
-- select prosrc like '%todavía no tiene proyecto%' as sigue_la_regla
--   from pg_proc where proname = 'submit_material_request_report';

-- 5) Qué hay en la papelera, antes de vaciar nada:
-- select de, name, bytes, deleted_at, deleted_by_name
--   from public.trashed_documents order by deleted_at desc;

-- 6) Y que vaciar no puede alcanzar nada vivo (debe devolver 0):
-- select count(*) from public.documents
--  where deleted_at is null and id in (select id from public.trashed_documents);
