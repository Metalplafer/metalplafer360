-- =====================================================================
-- METALPLAFER360 · PACK 4 · PETICIONES, ACTIVIDAD Y PAPELERA
--
-- Lo que importa aquí:
--
--   · MEJORA 1 · que una petición de material admita adjuntos; que los
--     vea QUIEN LA ESCRIBIÓ y administración, y NADIE MÁS, ni siquiera
--     otro trabajador; que el almacén aplique la misma regla; y que
--     pedir material desde un parte SIN PROYECTO ya no dé error, sin que
--     se haya tocado nada más de esa función;
--   · MEJORA 3 · que «Última actividad» mire las dos fuentes y se quede
--     con la más reciente, que diga QUÉ se hizo cuando lo último fue
--     una acción, y que quien no ha hecho nada siga saliendo VACÍO;
--   · MEJORA 4 · que vaciar la papelera NO pueda alcanzar un archivo
--     vivo por ningún camino, que devuelva las rutas para retirarlas del
--     almacén, y que un trabajador no pueda vaciarla.
--
-- La MEJORA 2 (conservar los filtros al volver atrás) no aparece: es
-- enteramente del navegador y se prueba en «tests/e2e/pack4.mjs».
-- =====================================================================

\set ON_ERROR_STOP on


-- =====================================================================
\echo '== PACK 4 · ADJUNTOS EN UNA PETICIÓN DE MATERIAL'
-- =====================================================================

reset role; select test.as_server();

-- Dos peticiones: una de Juan y otra de Pedro, para poder comprobar que
-- un trabajador NO ve la del otro.
insert into public.material_requests (id, project_id, worker_id, body)
values ('d4000000-0000-0000-0000-000000000001', null, test.id('juan'),
        'Se han acabado los discos de corte de 125'),
       ('d4000000-0000-0000-0000-000000000002', null, test.id('pedro'),
        'Falta electrodo 3,25')
on conflict (id) do nothing;

select test.ok('p4_base', 'Una petición de material puede no tener proyecto',
  (select project_id is null from public.material_requests
    where id = 'd4000000-0000-0000-0000-000000000001'));

select test.ok('p4_base', '«documents» tiene el octavo dueño',
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'documents'
             and column_name = 'material_request_id'));

select test.ok('p4_base', 'Y la restricción de un solo dueño cuenta los ocho',
  (select pg_get_constraintdef(oid) from pg_constraint
    where conname = 'documents_one_owner') like '%material_request_id%',
  (select pg_get_constraintdef(oid) from pg_constraint
    where conname = 'documents_one_owner'));

-- La regla de la casa: toda columna de clave ajena, su índice NO parcial
-- y con la columna primera. Lo comprueba también «70_tests_fase7.sql»
-- para todas a la vez; aquí se fija para esta en concreto.
select test.ok('p4_base', 'La columna nueva tiene su índice no parcial, y va primera',
  exists (select 1 from pg_index i
           join pg_class c on c.oid = i.indexrelid
          where i.indrelid = 'public.documents'::regclass
            and i.indpred is null
            and (i.indkey::int2[])[0] = (
              select attnum from pg_attribute
               where attrelid = 'public.documents'::regclass
                 and attname = 'material_request_id')));

-- Un adjunto no puede tener dos dueños: lo impone la restricción.
select test.err('p4_base', 'Un adjunto con dos dueños no entra',
  $$insert into public.documents (material_request_id, project_id, storage_path,
                                  file_name, size_bytes, uploaded_by)
    values ('d4000000-0000-0000-0000-000000000001',
            (select id from public.projects limit 1),
            'peticiones/d4000000-0000-0000-0000-000000000001/doble.jpg',
            'doble.jpg', 100, null)$$, '23514');


\echo '== PACK 4 · QUIÉN VE LOS ADJUNTOS DE UNA PETICIÓN'

set role authenticated; select test.as_user(test.id('juan'));

insert into public.documents (material_request_id, storage_path, file_name,
                              size_bytes, category, scope, uploaded_by)
values ('d4000000-0000-0000-0000-000000000001',
        'peticiones/d4000000-0000-0000-0000-000000000001/disco.jpg',
        'disco.jpg', 2048, 'foto', 'tecnica', test.id('juan'));

select test.ok('p4_adjuntos', 'El trabajador adjunta a SU petición, y lo vuelve a ver',
  (select count(*) = 1 from public.documents
    where material_request_id = 'd4000000-0000-0000-0000-000000000001'));

-- LA COMPROBACIÓN QUE IMPORTA: no puede colar un adjunto en la petición
-- de otro. La política filtra, así que lo que se comprueba es que el
-- «insert» NO entra.
select test.err('p4_permisos', 'No puede adjuntar a la petición de otro',
  $$insert into public.documents (material_request_id, storage_path, file_name,
                                  size_bytes, category, scope, uploaded_by)
    values ('d4000000-0000-0000-0000-000000000002',
            'peticiones/d4000000-0000-0000-0000-000000000002/colado.jpg',
            'colado.jpg', 10, 'foto', 'tecnica', test.id('juan'))$$, '42501');

-- Ni firmando con el nombre de otro en su propia petición.
select test.err('p4_permisos', 'Ni subiendo a su petición en nombre de otro',
  $$insert into public.documents (material_request_id, storage_path, file_name,
                                  size_bytes, category, scope, uploaded_by)
    values ('d4000000-0000-0000-0000-000000000001',
            'peticiones/d4000000-0000-0000-0000-000000000001/suplantado.jpg',
            'suplantado.jpg', 10, 'foto', 'tecnica', test.id('pedro'))$$, '42501');

select test.as_user(test.id('pedro'));

select test.ok('p4_permisos', 'Otro trabajador NO ve el adjunto de esa petición',
  (select count(*) = 0 from public.documents
    where material_request_id = 'd4000000-0000-0000-0000-000000000001'),
  (select count(*)::text || ' filas' from public.documents
    where material_request_id = 'd4000000-0000-0000-0000-000000000001'));

-- Y se confirma DESDE EL SERVIDOR que el archivo sigue ahí: la RLS
-- filtra en silencio, así que «no lo veo» y «no existe» se parecen
-- demasiado como para fiarse de la cuenta de arriba.
reset role; select test.as_server();
select test.ok('p4_permisos', 'Pero el adjunto existe: lo que falla es el permiso, no el archivo',
  (select count(*) = 1 from public.documents
    where material_request_id = 'd4000000-0000-0000-0000-000000000001'));

set role authenticated; select test.as_user(test.id('salvi'));
select test.ok('p4_permisos', 'Administración sí lo ve',
  (select count(*) = 1 from public.documents
    where material_request_id = 'd4000000-0000-0000-0000-000000000001'));


\echo '== PACK 4 · EL ALMACÉN APLICA LA MISMA REGLA'

select test.as_user(test.id('juan'));

select test.ok('p4_almacen', 'El dueño puede subir a su carpeta «peticiones/»',
  public.storage_can_upload(
    'peticiones/d4000000-0000-0000-0000-000000000001/otro.jpg'));

select test.ok('p4_almacen', 'Y leer lo que hay registrado dentro',
  public.storage_can_read(
    'peticiones/d4000000-0000-0000-0000-000000000001/disco.jpg'));

select test.ok('p4_almacen', 'Pero NO puede subir a la carpeta de otro',
  not public.storage_can_upload(
    'peticiones/d4000000-0000-0000-0000-000000000002/colado.jpg'));

select test.as_user(test.id('pedro'));
select test.ok('p4_almacen', 'Ni otro trabajador leer la ajena',
  not public.storage_can_read(
    'peticiones/d4000000-0000-0000-0000-000000000001/disco.jpg'));

-- LO QUE NO SE HA ABIERTO SIN QUERER: «mail/» e «internas/» siguen
-- cayendo en «else false». Añadir una rama al «case» no podía tocarlas,
-- y se deja fijado para que siga siendo así.
select test.ok('p4_almacen', 'El correo y las tareas internas siguen cerrados al trabajador',
  not public.storage_can_read('mail/d4000000-0000-0000-0000-000000000001/x.pdf')
  and not public.storage_can_read('internas/d4000000-0000-0000-0000-000000000001/x.pdf')
  and not public.storage_can_upload('mail/d4000000-0000-0000-0000-000000000001/x.pdf')
  and not public.storage_can_upload('internas/d4000000-0000-0000-0000-000000000001/x.pdf'));

-- Y una carpeta que no existe sigue siendo de nadie.
select test.ok('p4_almacen', 'Una carpeta desconocida sigue sin abrirse',
  not public.storage_can_read('inventada/d4000000-0000-0000-0000-000000000001/x.pdf')
  and not public.storage_can_upload('inventada/d4000000-0000-0000-0000-000000000001/x.pdf'));

-- Un identificador que no es un identificador no revienta nada.
select test.ok('p4_almacen', 'Una ruta malformada no da error: da «no»',
  not public.storage_can_read('peticiones/esto-no-es-un-uuid/x.jpg')
  and not public.storage_can_upload('peticiones//x.jpg'));


-- =====================================================================
\echo '== PACK 4 · PEDIR MATERIAL DESDE UN PARTE SIN PROYECTO'
-- =====================================================================

reset role; select test.as_server();

insert into public.work_reports (id, code, worker_id, project_id, work_type,
                                 work_date, status)
values ('e4000000-0000-0000-0000-000000000001', 'PT-PACK4-001', test.id('juan'),
        null, 'montaje', current_date, 'borrador')
on conflict (id) do nothing;

select test.ok('p4_parte', 'El parte de la prueba no tiene proyecto',
  (select project_id is null from public.work_reports
    where id = 'e4000000-0000-0000-0000-000000000001'));

set role authenticated; select test.as_user(test.id('juan'));

/*
  ESTO ES LA MEJORA: antes daba «Este parte todavía no tiene proyecto».
  Ahora la petición sale, sin proyecto, y entra en la MISMA lista de
  revisión que todas las demás.
*/
/*
  Se guarda EL IDENTIFICADOR que devuelve la función, y todo lo que
  viene después pregunta por él. Buscar por el texto sería frágil: hay
  otro archivo de pruebas que crea una petición con un texto parecido, y
  bastaría con eso para que esta prueba empezara a mirar la fila
  equivocada sin que nadie se enterara.
*/
select test.setnote('p4_peticion',
  (select id::text from public.submit_material_request_report(
     'e4000000-0000-0000-0000-000000000001',
     'PACK 4 · faltan tornillos M8 para el remate')));

select test.ok('p4_parte', 'Pedir material desde un parte sin proyecto YA NO da error',
  test.note('p4_peticion') is not null, test.note('p4_peticion'));

reset role; select test.as_server();

select test.ok('p4_parte', 'La petición queda sin proyecto, no se inventa uno',
  (select project_id is null from public.material_requests
    where id = test.note('p4_peticion')::uuid));

select test.ok('p4_parte', 'Y queda PENDIENTE, como cualquier otra',
  (select status = 'pendiente' from public.material_requests
    where id = test.note('p4_peticion')::uuid));

-- LO QUE NO SE HA ROTO AL QUITAR LA REGLA: el resto de la función sigue
-- haciendo exactamente lo mismo que antes.
select test.ok('p4_parte', 'El parte sigue quedando marcado como «falta material»',
  (select needs_material from public.work_reports
    where id = 'e4000000-0000-0000-0000-000000000001'));

select test.ok('p4_parte', 'Y administración sigue recibiendo su aviso, con el código del parte',
  exists (select 1 from public.notifications
           where kind = 'material_solicitado'
             and body like '%PT-PACK4-001%'
             and body like '%tornillos M8 para el remate%'),
  (select coalesce(string_agg(body, ' | '), '(ningún aviso)')
     from public.notifications where kind = 'material_solicitado'));

/*
  Y que la regla no esté SOLO COMENTADA ni escondida detrás de otra
  condición: se busca el «raise» en el código de la función.

  Se busca el «raise exception», no el texto del mensaje: el mensaje
  antiguo sigue citado —entre comillas y dentro de un comentario— para
  que quien lea la migración dentro de dos años sepa qué decía antes.
  Buscar el texto haría fallar esta prueba por el comentario, que es
  justo lo contrario de lo que se quiere.
*/
select test.ok('p4_parte', 'La regla del proyecto ya no está en la función',
  (select prosrc not like '%raise exception ''Este parte%'
     from pg_proc where proname = 'submit_material_request_report'),
  (select substring(prosrc from 'raise exception ''Este parte[^'']*')
     from pg_proc where proname = 'submit_material_request_report'));

-- Y las comprobaciones que SÍ se conservan siguen ahí.
set role authenticated; select test.as_user(test.id('pedro'));
select test.err('p4_parte', 'El parte de otro sigue sin poder usarse',
  $$select public.submit_material_request_report(
      'e4000000-0000-0000-0000-000000000001', 'Lo pido yo')$$, '42501');

select test.as_user(test.id('juan'));
select test.err('p4_parte', 'Y una petición vacía sigue sin aceptarse',
  $$select public.submit_material_request_report(
      'e4000000-0000-0000-0000-000000000001', '   ')$$, '22023');

-- Que el camino entero funciona: administración la acepta SIN proyecto
-- y sale material de taller, que es lo que «accept_material_request» ya
-- sabía hacer desde el archivo 53.
select test.as_user(test.id('salvi'));
select test.ok('p4_parte', 'Administración la acepta y sale material DE TALLER, sin proyecto',
  (select project_id is null from public.accept_material_request(
     test.note('p4_peticion')::uuid, 'Tornillos M8')));


-- =====================================================================
\echo '== PACK 4 · LA ÚLTIMA ACTIVIDAD DICE LA VERDAD'
-- =====================================================================

reset role; select test.as_server();

/*
  EL HISTORIAL NO SE PUEDE VACIAR, Y ESO ES CORRECTO: «audit_log» es de
  solo añadir y un disparador lo impone desde el primer día. Así que
  estas pruebas no limpian nada; montan las tres situaciones ENCIMA de
  lo que ya hay, que además es lo que se van a encontrar de verdad.

  Tres situaciones a la vez, que es donde se ve si la regla es correcta:
    · juan   · navegó hace una hora y ACTUÓ hace un momento;
    · pedro  · tiene historial y NO tiene fila de navegación;
    · montse · no ha hecho nada de nada, y no tiene ni una anotación.

  «user_activity» sí se limpia: no es un historial —una fila por
  persona— y el archivo 62 lo dice expresamente.
*/
delete from public.user_activity
 where user_id in (test.id('juan'), test.id('pedro'), test.id('montse'));

select test.ok('p4_actividad', 'Montse no tiene ni una anotación en el historial',
  not exists (select 1 from public.audit_log where actor_id = test.id('montse')),
  (select count(*)::text || ' anotaciones' from public.audit_log
    where actor_id = test.id('montse')));

insert into public.user_activity (user_id, last_activity_at)
values (test.id('juan'), now() - interval '1 hour');

-- La vieja primero y la nueva después, las dos de Juan, para que se vea
-- que la vista se queda con LA ÚLTIMA y no con cualquiera de las suyas.
insert into public.audit_log (occurred_at, actor_id, actor_name, action,
                              entity_type, summary)
values (now() - interval '2 hours', test.id('juan'), 'Juan Ortega',
        'crear_parte', 'work_reports', 'PACK4 · algo viejo que no debe ganar');

insert into public.audit_log (occurred_at, actor_id, actor_name, action,
                              entity_type, summary)
values (now(), test.id('juan'), 'Juan Ortega',
        'cerrar_parte', 'work_reports', 'PACK4 · cerró el parte PT-PACK4-001');

set role authenticated; select test.as_user(test.id('salvi'));

select test.ok('p4_actividad', 'Gana la acción cuando es más reciente que la navegación',
  (select last_action_at > now() - interval '1 minute'
     from public.user_last_sign_in where user_id = test.id('juan')),
  (select format('navegación %s · última %s',
                 coalesce(last_activity_at::text, '(vacío)'),
                 coalesce(last_action_at::text, '(vacío)'))
     from public.user_last_sign_in where user_id = test.id('juan')));

select test.ok('p4_actividad', 'Y dice QUÉ se hizo, no solo cuándo',
  (select last_action_label = 'PACK4 · cerró el parte PT-PACK4-001'
     from public.user_last_sign_in where user_id = test.id('juan')),
  (select coalesce(last_action_label, '(vacío)')
     from public.user_last_sign_in where user_id = test.id('juan')));

select test.ok('p4_actividad', 'De varias acciones se queda con la última, no con cualquiera',
  (select last_action_label <> 'PACK4 · algo viejo que no debe ganar'
     from public.user_last_sign_in where user_id = test.id('juan')));

-- QUIEN NUNCA ESCRIBIÓ EN «user_activity» YA NO SALE VACÍO. Esto es
-- exactamente el fallo que se venía a arreglar: la pantalla enseñaba
-- «Sin actividad» para gente que llevaba meses trabajando.
select test.ok('p4_actividad', 'Sin fila de navegación, vale la del historial',
  (select last_activity_at is null and last_action_at is not null
     from public.user_last_sign_in where user_id = test.id('pedro')),
  (select format('navegación %s · acción %s',
                 coalesce(last_activity_at::text, '(vacío)'),
                 coalesce(last_action_at::text, '(vacío)'))
     from public.user_last_sign_in where user_id = test.id('pedro')));

-- Y VACÍO SIGUE SIGNIFICANDO VACÍO: no se rellena con el alta ni con la
-- última conexión, que es lo que protegía la prueba del archivo 54.
select test.ok('p4_actividad', 'Quien no ha hecho nada sigue saliendo VACÍO',
  (select last_action_at is null and last_action_label is null
     from public.user_last_sign_in where user_id = test.id('montse')));

select test.ok('p4_actividad', 'Y no se le cuela el alta de la cuenta como si fuera actividad',
  (select account_created_at is not null and last_action_at is null
     from public.user_last_sign_in where user_id = test.id('montse')));

-- Las filas del sistema no son de nadie. En los datos de ejemplo son
-- 120 de 705, así que si se colaran se notaría: todo el mundo parecería
-- haber hecho lo mismo a la vez.
reset role; select test.as_server();
insert into public.audit_log (occurred_at, actor_id, actor_name, action,
                              entity_type, summary)
values (now(), null, 'Sistema', 'aviso_material', 'materials',
        'PACK4 · material retrasado, lo hace el sistema');
set role authenticated; select test.as_user(test.id('salvi'));

select test.ok('p4_actividad', 'Lo que hace el sistema no se le apunta a nadie',
  not exists (select 1 from public.user_last_sign_in
               where last_action_label = 'PACK4 · material retrasado, lo hace el sistema'),
  (select coalesce(string_agg(last_action_label, ' | '), '(a nadie)')
     from public.user_last_sign_in
    where last_action_label like 'PACK4 · material retrasado%'));

-- Cuando lo último fue NAVEGAR, no hay acción que contar.
reset role; select test.as_server();
update public.user_activity set last_activity_at = now()
 where user_id = test.id('juan');
set role authenticated; select test.as_user(test.id('salvi'));

select test.ok('p4_actividad', 'Si lo último fue navegar, no se inventa una acción',
  (select last_action_label is null and last_action_at > now() - interval '1 minute'
     from public.user_last_sign_in where user_id = test.id('juan')),
  (select coalesce(last_action_label, '(vacío)')
     from public.user_last_sign_in where user_id = test.id('juan')));

-- Y la vista sigue siendo de quien es: un trabajador solo se ve a sí
-- mismo, incluida la columna nueva.
select test.as_user(test.id('juan'));
select test.ok('p4_actividad', 'Un trabajador sigue viendo solo su propia actividad',
  (select count(*) = 1 from public.user_last_sign_in)
  and (select count(*) = 0 from public.user_last_sign_in
        where user_id = test.id('pedro')));


-- =====================================================================
\echo '== PACK 4 · VACIAR LA PAPELERA'
-- =====================================================================

reset role; select test.as_server();

-- Un archivo VIVO y otro EN LA PAPELERA, colgando del mismo proyecto.
insert into public.documents (id, project_id, storage_path, file_name, size_bytes,
                              category, scope, uploaded_by, deleted_at, deleted_by)
values ('f4000000-0000-0000-0000-000000000001',
        (select id from public.projects order by code limit 1),
        'projects/p4/vivo.pdf', 'vivo.pdf', 500, 'documento', 'tecnica',
        test.id('salvi'), null, null),
       ('f4000000-0000-0000-0000-000000000002',
        (select id from public.projects order by code limit 1),
        'projects/p4/tirado.pdf', 'tirado.pdf', 700, 'documento', 'tecnica',
        test.id('salvi'), now() - interval '2 days', test.id('salvi'))
on conflict (id) do nothing;

set role authenticated; select test.as_user(test.id('salvi'));

select test.ok('p4_papelera', 'La papelera enseña lo tirado y NO lo vivo',
  exists (select 1 from public.trashed_documents where id = 'f4000000-0000-0000-0000-000000000002')
  and not exists (select 1 from public.trashed_documents where id = 'f4000000-0000-0000-0000-000000000001'));

select test.ok('p4_papelera', 'Y dice de dónde venía cada cosa, sin abrir nada',
  (select de like 'Proyecto %' from public.trashed_documents
    where id = 'f4000000-0000-0000-0000-000000000002'),
  (select de from public.trashed_documents
    where id = 'f4000000-0000-0000-0000-000000000002'));

select test.ok('p4_papelera', 'Y quién lo tiró',
  (select deleted_by_name is not null and deleted_at is not null
     from public.trashed_documents where id = 'f4000000-0000-0000-0000-000000000002'));

-- Un adjunto de petición tirado también sale, con su origen en palabras:
-- la rama nueva del «case» no se queda sin probar.
reset role; select test.as_server();
update public.documents set deleted_at = now(), deleted_by = test.id('salvi')
 where material_request_id = 'd4000000-0000-0000-0000-000000000001';
set role authenticated; select test.as_user(test.id('salvi'));

-- Se pregunta por la RUTA, no por el dueño: la vista no saca las ocho
-- columnas de dueño a propósito —la pantalla solo necesita saber de
-- dónde venía, en palabras—, así que la prueba pregunta por lo que la
-- vista sí enseña.
select test.ok('p4_papelera', 'Un adjunto de petición tirado dice que viene de una petición',
  (select de = 'Petición de material' from public.trashed_documents
    where storage_path = 'peticiones/d4000000-0000-0000-0000-000000000001/disco.jpg'),
  (select de from public.trashed_documents
    where storage_path = 'peticiones/d4000000-0000-0000-0000-000000000001/disco.jpg'));

/*
  LA COMPROBACIÓN QUE DA SENTIDO A TODO ESTE BLOQUE.

  Se pidió expresamente que no existiera una operación capaz de vaciar un
  contenedor del almacén. Así que se vacía la papelera ENTERA —sin lista,
  que es el caso más peligroso— y se comprueba que:

    · devuelve las rutas de lo que ha borrado, para retirarlas del
      almacén una por una;
    · la papelera queda a cero;
    · Y EL ARCHIVO VIVO SIGUE AHÍ, intacto.
*/
select test.setnote('p4_rutas',
  (select array_length(public.purge_trashed_documents(), 1)::text));

select test.ok('p4_papelera', 'Vaciar devuelve una ruta por archivo borrado',
  test.note('p4_rutas')::int >= 2, test.note('p4_rutas'));

select test.ok('p4_papelera', 'La papelera queda vacía',
  not exists (select 1 from public.trashed_documents));

select test.ok('p4_papelera', 'Y EL ARCHIVO VIVO SIGUE AHÍ',
  exists (select 1 from public.documents
           where id = 'f4000000-0000-0000-0000-000000000001'
             and deleted_at is null));

-- Vaciar la papelera vacía no es un error ni ensucia el historial.
select test.ok('p4_papelera', 'Vaciar una papelera vacía devuelve nada, sin quejarse',
  coalesce(array_length(public.purge_trashed_documents(), 1), 0) = 0);

reset role; select test.as_server();
select test.ok('p4_papelera', 'Y no se anota un «se vació la papelera» de más',
  (select count(*) = 1 from public.audit_log where action = 'papelera_vaciada'),
  (select count(*)::text || ' anotaciones' from public.audit_log
    where action = 'papelera_vaciada'));

/*
  Y CON LISTA: que solo se vaya lo señalado. Se tiran dos archivos y se
  pide vaciar UNO; el otro tiene que seguir en la papelera.
*/
update public.documents set deleted_at = now(), deleted_by = test.id('salvi')
 where id = 'f4000000-0000-0000-0000-000000000001';

insert into public.documents (id, project_id, storage_path, file_name, size_bytes,
                              category, scope, uploaded_by, deleted_at, deleted_by)
values ('f4000000-0000-0000-0000-000000000003',
        (select id from public.projects order by code limit 1),
        'projects/p4/otro.pdf', 'otro.pdf', 300, 'documento', 'tecnica',
        test.id('salvi'), now(), test.id('salvi'))
on conflict (id) do nothing;

set role authenticated; select test.as_user(test.id('salvi'));

select test.ok('p4_papelera', 'Con lista, solo se va lo señalado',
  (select array_length(
     public.purge_trashed_documents(array['f4000000-0000-0000-0000-000000000001'::uuid]), 1) = 1));

select test.ok('p4_papelera', 'Y el otro sigue en la papelera, esperando',
  exists (select 1 from public.trashed_documents
           where id = 'f4000000-0000-0000-0000-000000000003'));

/*
  EL CANDADO, PROBADO POR EL OTRO LADO: se pide vaciar un archivo que
  está VIVO, nombrándolo por su identificador. No basta con que la
  pantalla no lo ofrezca; tiene que no poder.
*/
reset role; select test.as_server();
insert into public.documents (id, project_id, storage_path, file_name, size_bytes,
                              category, scope, uploaded_by)
values ('f4000000-0000-0000-0000-000000000004',
        (select id from public.projects order by code limit 1),
        'projects/p4/intocable.pdf', 'intocable.pdf', 900, 'documento', 'tecnica',
        test.id('salvi'))
on conflict (id) do nothing;
set role authenticated; select test.as_user(test.id('salvi'));

select test.ok('p4_papelera', 'Pedir que se borre un archivo VIVO no borra nada',
  coalesce(array_length(
    public.purge_trashed_documents(array['f4000000-0000-0000-0000-000000000004'::uuid]), 1), 0) = 0);

reset role; select test.as_server();
select test.ok('p4_papelera', 'Y ese archivo sigue vivo después de intentarlo',
  exists (select 1 from public.documents
           where id = 'f4000000-0000-0000-0000-000000000004'
             and deleted_at is null));


\echo '== PACK 4 · QUIÉN PUEDE VACIAR'

set role authenticated; select test.as_user(test.id('juan'));

select test.err('p4_papelera_permisos', 'Un trabajador no puede vaciar la papelera',
  'select public.purge_trashed_documents()', '42501');

select test.ok('p4_papelera_permisos', 'Y no ve nada en la papelera',
  (select count(*) = 0 from public.trashed_documents),
  (select count(*)::text || ' filas' from public.trashed_documents));

set role anon; select test.as_anon();

select test.err('p4_papelera_permisos', 'Sin sesión no se ve la papelera',
  'select count(*) from public.trashed_documents', '42501');

select test.err('p4_papelera_permisos', 'Ni se puede vaciar',
  'select public.purge_trashed_documents()', '42501');

reset role; select test.as_server();

-- El archivo vivo que se dejó en pie se limpia para no estorbar a nadie.
delete from public.documents where id in (
  'f4000000-0000-0000-0000-000000000003',
  'f4000000-0000-0000-0000-000000000004');
