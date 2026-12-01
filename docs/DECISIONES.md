# METALPLAFER360 · Decisiones de arquitectura

Este archivo existe para que, dentro de seis meses, nadie tenga que
adivinar **por qué** algo está hecho así. Se añade un apartado por cada
cambio que toque la estructura o una regla de negocio.

---

## BLOQUE 1 · Proyectos, trabajadores y partes de trabajo

Archivos SQL: `26_schema_partes.sql`, `27_funciones_partes.sql`,
`28_seguridad_partes.sql`.

### 1. El acceso del trabajador va por el PROYECTO, no por la orden

**Antes:** un trabajador llegaba a un proyecto porque tenía una orden de
ese proyecto.

**Ahora:** se le asigna al proyecto (tabla `project_workers`) y eso es lo
que le abre la puerta.

**Cómo se hizo sin romper nada:** ya existía la función
`worker_can_see_project(uuid)`, y de ella colgaban los permisos de
documentos, comentarios, subestados y almacenamiento. Se le cambió el
cuerpo y nada más: todo lo que dependía de ella siguió funcionando sin
tocarse. La función admite **las dos vías** —asignación directa y orden
viva— para no romper lo que ya estaba en marcha mientras las órdenes
sigan existiendo.

### 2. El dinero del proyecto se cerró de verdad

**El problema, medido, no supuesto:** haciéndose pasar por un trabajador
contra una base de datos real, `select name, budget_amount, advance_amount
from projects` devolvía `Rejas ventanas planta baja | 2400.00 | 800.00`.
La pantalla no lo enseñaba, pero **RLS filtra filas, no columnas**, y
`grant select on projects to authenticated` concede todas las columnas.
Con una petición hecha a mano salía el dinero.

**La corrección:** `projects` pasa a ser de administración
(`projects_select ... using (public.is_admin())`) y el trabajador entra
por la vista `worker_projects`, que **no tiene** `budget_amount`,
`advance_amount` ni `billing_status`. No es que se le oculten: no existen
ahí.

**Por qué una vista y no permisos por columna:** administración y
trabajadores son el mismo rol de base de datos (`authenticated`).
Quitarle la columna al rol se la quitaría también a administración.

**Efecto secundario que se arregló solo:** `project_billing` se ejecuta
con los permisos de quien pregunta, así que al cerrarle `projects` al
trabajador dejó de devolverle también la facturación.

**Consecuencia para el frontend:** la pantalla del trabajador y la de la
orden piden el proyecto a `worker_projects`, no incrustado en la orden.

### 3. Los partes son tabla nueva; las órdenes siguen existiendo

**Por qué no se reaprovechó `work_orders`:** un parte es de **una** sola
persona y puede **no tener proyecto**. `work_orders.project_id` es `NOT
NULL` y la usan el calendario, la facturación y los informes. Cambiarla
habría roto cuatro pantallas.

**Qué se reutilizó de verdad:** el tipo `order_type` (fabricación /
montaje, sin inventar nada), `projects.budget_hours_*`, el patrón
`num_nonnulls(...) = 1` de `documents` y `comments`, las notificaciones,
`next_code('PT')`, el historial `trg_audit`, el `SignaturePad`, la cámara
del móvil y el aviso de falta de material.

**Las órdenes se retirarán cuando se rehaga el calendario (BLOQUE 3).**
Hasta entonces se llega a ellas desde los accesos rápidos del inicio del
trabajador.

### 4. Las horas solo cuentan cuando se validan

**Antes** se sumaban en cuanto el trabajador las enviaba: el panel y los
informes sumaban `work_order_workers.hours` sin mirar el estado.

**Ahora** existe la vista `hours_worked`, que reúne las dos procedencias
—partes y órdenes— aplicando a las dos la misma regla: solo lo validado.
`project_hours` enseña previstas contra realizadas. Cuando se retiren las
órdenes basta con borrar la segunda mitad de `hours_worked`.

### 5. Comentario dirigido a una persona

Una columna, `comments.target_worker_id`. **Lo leen todos** los que tienen
acceso (no es un mensaje privado); lo único que cambia es que el aviso le
llega **solo a esa persona**. No se montó un sistema de permisos aparte
porque no hacía falta.

### 6. «Falta material» desde un parte

Entra por la **misma** tabla (`material_requests`) y aparece en la
**misma** pantalla de Material pendiente. No hay un segundo sistema de
avisos. Requiere que el parte tenga proyecto, porque el aviso va siempre
contra un proyecto; si todavía no lo tiene, queda la marca
`needs_material` y administración lo ve al asignarlo.

### 7. Pruebas antiguas que se actualizaron (no se desactivaron)

- `40_tests_fase4.sql` · «Ve el proyecto de su orden» daba por bueno que
  el trabajador leyera `projects`, que es justo la fuga que se cerró.
  Ahora comprueba que **no** la lee y que **sí** ve su trabajo por
  `worker_projects`.
- La misma idea en la prueba de archivar una orden.
- `fase4.mjs` y `navegacion.mjs` · la barra inferior del móvil cambió a
  Inicio · Proyectos · Mis partes · Calendario · Perfil.

### 8. Pendiente, a propósito

- Retirar las órdenes de trabajo: **BLOQUE 3**, con el calendario.
- Que los informes y el panel usen `hours_worked`: hoy siguen leyendo las
  órdenes directamente. La vista ya está puesta para el cambio.
- Borrado real de trabajadores, avisos, presupuestos y proyectos:
  **BLOQUE 6**. Choca con el diseño actual («aquí no se borra nada», el
  historial inmutable y las claves foráneas `restrict`), y hace falta
  decidir antes qué pasa con el historial de quien se borra.


---

## BLOQUE 2 · Documentación, visor móvil y borrado real

Archivo SQL: `29_documentacion_borrado.sql`.

### 1. Dos categorías, y dos ejes distintos

`documents.category` ya existía y dice **qué es** el archivo (documento,
foto, vídeo, firma). La categoría que se pedía dice **quién puede verlo**.
Son cosas distintas, así que es una columna nueva, `documents.scope`
(`tecnica` / `administrativa`), y no un cambio de la anterior. No hay
sistema configurable: solo esas dos.

### 2. La separación la imponen la base de datos y el almacén

- `documents_select` solo devuelve al trabajador lo `tecnica`.
- `documents_insert` le obliga a que lo que suba sea `tecnica`: no puede
  colocar nada en la carpeta de administración.
- `storage_can_read` mira también la categoría. **Esto es lo que de
  verdad cierra el acceso**: Supabase llama a esa función antes de firmar
  el enlace de un archivo. Sin enlace no hay URL, ni descarga, ni forma
  de llegar al archivo.

Comprobado en pruebas con el usuario puesto: el trabajador recibe 0 filas
administrativas y `storage_can_read` devuelve `false` para la factura y
`true` para el plano del mismo proyecto.

**Riesgo conocido:** un enlace ya firmado sigue valiendo hasta una hora.
Si se mueve un documento a administrativa, quien tuviera el enlace abierto
puede verlo hasta que caduque. Es inherente a los enlaces firmados; se
puede reducir bajando su duración en `signedUrl`.

### 3. Mover de categoría sin tocar el archivo

`move_document_scope(uuid, doc_scope)`: cambia la columna, nada más. El
archivo no se descarga ni se vuelve a subir.

La anotación se escribe **directamente en `audit_log` con el código del
proyecto**, no con `log_event`, porque `log_event` no guarda
`entity_code` y la pantalla del proyecto filtra su historial por ese
código: sin él, el movimiento quedaría anotado donde nadie lo busca.

### 4. Visor de fotos y vídeos

Antes, «ver» hacía `window.open` del enlace firmado, que en el móvil
acaba muchas veces en una descarga. Ahora hay un visor dentro de la
aplicación (`MediaViewer`): imagen a pantalla completa que se amplía al
tocarla, vídeo con `controls` y `playsInline`, cierre con X, Escape o
tocando fuera, y paso entre archivos con flechas o deslizando el dedo.
Lo que no es foto ni vídeo (un PDF) se sigue descargando, que es lo
esperable.

### 5. Borrado real, con dos cosas protegidas

Se puede eliminar de verdad trabajadores, fichas y proyectos. La función
se niega solo cuando destruiría algo que no se puede reconstruir:

| Entidad | Se niega cuando | Por qué |
|---|---|---|
| Trabajador | Tiene partes, órdenes o avisos de material | Es el registro de producción; borrarlo cambiaría las horas de los proyectos y los informes |
| Ficha | De ella salió un proyecto | Es el origen documental de ese proyecto |
| Proyecto | Tiene cobros u horas validadas | Es dinero cobrado y producción real |

En esos casos el mensaje **dice qué hay** («12 partes, 40 h validadas»)
en lugar de un «no se puede» a secas, y propone archivar o desactivar.

Archivar y eliminar conviven a propósito: son cosas distintas y las dos
hacen falta.

### 6. Dos defectos que aparecieron al probar

- **`23503` tapaba el motivo.** El mismo problema que ya se corrigió con
  el `42501`: ese código lo usan PostgreSQL (en inglés) y nosotros (en
  castellano, explicando qué pasa). Se tapaban los dos. Ahora solo se
  sustituye el de PostgreSQL.
- **El historial no se refrescaba** al mover un documento de categoría:
  había que recargar la página para verlo. `DocumentsPanel` avisa ahora a
  la pantalla que lo contiene.

### 7. Archivos del almacén

Al eliminar una ficha o un proyecto, sus documentos se van en cascada
pero **los archivos del almacén no**: se quedarían huérfanos ocupando
espacio. Se retiran desde la aplicación antes de llamar al borrado, que
es la vía soportada por Supabase.


---

## BLOQUE 3 · Calendario y planificación automática

Archivo SQL: `30_calendario_planificacion.sql`.

### 1. Las fechas pasan del pedido al proyecto

**Antes:** el calendario pintaba `work_orders.scheduled_date`, **una fecha
suelta sin duración**. Con eso no se puede planificar nada.

**Ahora:** la planificación vive en `projects`: `fab_start`/`fab_end`,
`mont_start`/`mont_end`, más `fab_workers`/`mont_workers` (por defecto 2)
y `fab_manual`/`mont_manual`.

### 2. La vista despliega los tramos en días

`v_calendar` convierte cada tramo en **una fila por día laborable**
(`generate_series` + `is_working_day`). Gracias a eso, las cuatro vistas
que ya existían (día, semana, mes, agenda) y el arrastrar y soltar
**siguen funcionando sin tocarlas**, y cada día sabe que es «Día 1 de 2».

Los sábados, domingos y festivos **no se pintan** dentro de un tramo,
salvo que lo haya colocado una persona a mano: si lo ha puesto en sábado,
por algo será.

### 3. La duración

    días = techo( horas previstas ÷ trabajadores ÷ 8 )

Las horas previstas son **del equipo**, no de una persona. 32 h con 2
personas son 2 días; con 1 persona, 4.

### 4. El margen entre proyectos

`app_settings.gap_days` son los **días laborables LIBRES** que se dejan:

| Valor | El siguiente empieza |
|---|---|
| 0 | El día laborable siguiente, sin dejar ninguno libre |
| 0,5 | Igual que 0 |
| 1 | Dejando 1 día libre (acaba lunes → empieza miércoles) |
| 2 | Dejando 2 días libres |

**Sobre el 0,5:** planificando por días completos, medio día libre no
existe, y se redondea hacia abajo. «Empezar el mismo día que acaba el
anterior» tampoco vale como interpretación, porque eso sería un solape y
lo automático no solapa nunca. Para medias jornadas de verdad habría que
planificar por horas, que es otro problema.

Cambiar el margen **no replanifica nada**: vale de ahí en adelante. Mover
solo lo que ya está colocado sería una sorpresa desagradable para quien
tenga el taller organizado.

### 5. El algoritmo

`find_free_slot(fase, días, desde, excepto)`: se coloca el tramo en el
primer día laborable, se mira si pisa algo ya colocado en **esa misma
agenda** (fabricación y montaje son dos recursos distintos), y si pisa,
se salta al final de eso más el margen y se vuelve a mirar. Para en
cuanto cabe. Tiene tope de vueltas para no quedarse colgado.

El montaje se planifica **siempre detrás** de la fabricación, con el
mismo margen.

### 6. Lo manual manda

`move_project_phase` marca la fase como `manual = true`. A partir de ahí:

- la planificación automática **no la toca nunca**;
- pero sí la **esquiva** al colocar otras, para no solapar por su cuenta;
- a mano vale todo: fines de semana, festivos y solapes. Es a propósito;
- `release_project_phase` la devuelve al cálculo automático a propósito.

Comprobado en pruebas: dos proyectos solapados a mano el mismo día siguen
solapados después de volver a planificar los dos.

### 7. Lo que se añadió sin complicar nada

- `non_working_days`: festivos y días que el taller no abre. Los ve todo
  el mundo (el trabajador necesita saberlo); los cambia administración.
- `calendar_notes`: los «Otros», eventos sueltos del calendario. Una
  tabla con día, título y detalle. Nada más.

### 8. Dos cosas que se corrigieron por el camino

- **El instalador de pruebas solo llegaba al archivo 29.** Su patrón era
  `0[1-46-9]_` y `[12][0-9]_`, así que el 30 no se instalaba y las
  pruebas pasaban sin probarlo. Ahora coge todos los numerados.
- **El calendario perdía a quien estuviera asignado por orden.** Al
  pasar `assigned` a leer `project_workers`, quien solo estuviera
  asignado a una orden desaparecía y no podía filtrar por lo suyo. La
  vista une ahora las dos procedencias, igual que ya hace
  `worker_can_see_project`.

### 9. Pruebas antiguas actualizadas

`fase5.mjs` y `fase7.mjs` daban por bueno que el calendario pintara
órdenes. Ahora pintan la planificación del proyecto, así que se
actualizaron: en `fase7` se comprueba además algo que antes no se
miraba, que **un proyecto sin horas previstas no se planifica solo** (no
se inventa una duración).

---

## BLOQUE 4 · Obras

Archivo SQL: `31_obras.sql`.

### 1. La obra agrupa, no sustituye

**La decisión de fondo:** una obra es un **contenedor**, no una capa
nueva por la que haya que pasar. `projects.work_id` es una columna
opcional (`null` = proyecto suelto). Todo lo que ya funcionaba —fases,
subestados, partes, documentos, material, cobros, planificación— **sigue
funcionando igual** tanto si el proyecto está en una obra como si no.

Por eso el borrado de la obra es `on delete set null`: si se elimina la
obra, **los proyectos se quedan sueltos**. No se pierde trabajo, ni
horas, ni documentos, ni dinero cobrado. Lo contrario habría convertido
un cambio de organización en un riesgo de pérdida de datos.

### 2. Las cuentas: tres cifras y ninguna más

    total de proyectos  +  costes extras  =  total estimado
    facturado           =  suma de lo marcado proyecto a proyecto
    pendiente           =  total estimado − facturado

La vista `work_summary` las calcula y no guarda nada: así no hay dos
sitios con el mismo número y la posibilidad de que discrepen.

`work_extras` es la tabla de los extras: concepto, importe y notas.
Transporte, grúa, trabajos añadidos. Lo que no merece un proyecto propio
pero hay que cobrar.

### 3. La facturación es manual, y usa el estado que ya existía

No hay integración con Holded ni con nada: la marca administración.
`set_project_invoiced(proyecto, sí/no, importe, fecha)` escribe
`invoiced_amount` e `invoiced_on` en el proyecto.

**Decisión importante:** si se marca como facturado y el proyecto seguía
en `por_facturar`, pasa a `pendiente_cobro`, que es el estado de cobro
que **ya existía**. No se ha creado un segundo sistema de facturación en
paralelo al que ya había; se ha enganchado al existente. Si el proyecto
ya estaba en otro estado de cobro (cobrado parcial, cobrado), no se
toca: ese dato viene de los cobros reales y manda él.

Si no se dice importe, se factura lo presupuestado, y se puede corregir
después: la factura no siempre coincide con el presupuesto.

### 4. La obra en el calendario, sin fechas propias

La obra **no tiene fechas suyas**. En `v_calendar` entra como un tipo
más (`kind = 'obra'`) que va de la primera fecha planificada de sus
proyectos a la última, tomadas de `work_summary`.

Dos consecuencias buscadas:

- no hay dos sitios con fechas que puedan contradecirse;
- la obra **no se arrastra** (`movable = false`): lo que se mueve son los
  proyectos, y la obra se ajusta sola. Arrastrar la obra habría obligado
  a decidir qué le pasa a cada proyecto de dentro, y ninguna respuesta
  es evidente.

Una obra archivada desaparece del calendario; sus proyectos siguen.

### 5. El dinero de la obra es de administración, en la base de datos

`works` y `work_extras` tienen RLS con política **solo administración**.
`work_summary` es `security_invoker`, así que se ejecuta con los permisos
de quien pregunta y lee `projects`, que ya era de administración desde el
BLOQUE 1.

Comprobado impersonando a un trabajador en PostgreSQL: **0 filas** en
`works`, en `work_extras`, en `work_summary` y en las filas de obra de
`v_calendar`. No es que la pantalla lo esconda: la base de datos no lo
devuelve.

El trabajador sigue entrando a su proyecto por `worker_projects`, que no
tiene ninguna columna de dinero —y tampoco tiene `work_id`, para que la
obra no sea ni un dato suelto del que tirar.

### 6. No se borra lo que tiene dinero dentro

`delete_work` **se niega** (`23503`) si algún proyecto de la obra está
marcado como facturado, y dice el importe. Lo que se borra son los
extras y los comentarios de la obra; los proyectos quedan sueltos.
Para quitarla de en medio sin borrar nada está `archive_work`.

Misma regla que el BLOQUE 2: lo que representa dinero o trabajo hecho no
se va de un clic.

### 7. El historial se escribe en los dos sitios

Meter o sacar un proyecto, facturarlo, añadir o cambiar un extra: cada
acción escribe **dos** entradas en `audit_log`, una con el código del
proyecto y otra con el de la obra. Es a propósito: el panel de historial
filtra por `entity_code`, y quien está mirando la obra quiere leer «qué
proyectos entraron y cuándo» sin salir de ahí.

Esto obliga a insertar directamente en `audit_log` en lugar de usar
`log_event`, que no rellena `entity_code` (misma razón que en el
BLOQUE 2 con `move_document_scope`).

### 8. Lo que cambió fuera de la obra

- `comments` gana `work_id`, y su restricción `comments_one_owner` pasa a
  comprobar cinco columnas: un comentario cuelga de **una sola** cosa.
- `projects` gana `work_id`, `invoiced_amount` e `invoiced_on`.
- El menú de administración pasa de 13 a 14 secciones: **Obras** entra
  delante de Proyectos, porque es su contenedor.
- La leyenda del calendario pasa de 6 a 7 tipos. Las pruebas que contaban
  6 se han actualizado, no desactivado.

---

## BLOQUE 5 · El día a día del trabajador

Archivo SQL: `32_trabajador_avisos_material.sql`.

### 1. Un fallo que venía del BLOQUE 1: el calendario del trabajador estaba vacío de trabajo

Antes de tocar nada se comprobó contra la base de datos qué veía un
trabajador en su calendario. El resultado:

| Tipo | Filas que veía Juan |
|---|---|
| Avisos | 2 |
| Visitas | 1 |
| Otros | 2 |
| **Fabricación** | **0** |
| **Montaje** | **0** |
| **Material** | **0** |

Y eso con **4 proyectos suyos visibles y 4 materiales visibles**.

**La causa.** En el BLOQUE 1 se cerró `projects` a administración, que es
lo correcto: ahí están el importe y la paga y señal. Pero el calendario
llegaba a esos datos por vistas `security_invoker`, que se ejecutan con
los permisos de quien pregunta:

- `planned_spans` leía `public.projects` → cero tramos para un trabajador;
- la rama de material hacía `join public.projects` → la fila desaparecía;
- la de notas, lo mismo, con el código del proyecto en blanco.

Nadie lo notó porque **las pruebas de navegador usan un Supabase de
mentira** que modela la visibilidad con sus propias reglas y sí le
devolvía los proyectos asignados. La prueba pasaba; la aplicación de
verdad, no. Es el motivo por el que las reglas de permisos se prueban
contra PostgreSQL de verdad y no solo en el navegador.

**La solución** es la del BLOQUE 1: no leer tablas de administración
desde una vista que se ejecuta como el usuario, sino leer vistas que
filtran ellas mismas y no llevan dinero. `planned_spans` pasa a
`security_barrier` con su propio filtro (`is_admin() or
worker_can_see_project`) y trae el nombre del cliente, para que
`v_calendar` no tenga que volver a `projects`. Las ramas de material y
de notas leen `worker_projects`.

Después del arreglo, el mismo trabajador ve fabricación (2), montaje (1)
y material (4) — y sigue leyendo **cero filas** de `projects`.

### 2. El importe de una ficha tampoco debía llegarle

`fichas` guarda `amount`, y **RLS filtra filas, no columnas**: un
trabajador asignado a un aviso leía la fila entera, importe incluido. No
se notaba porque los avisos nunca habían tenido importe. En el momento
en que un aviso se factura, es una fuga.

Se cierra igual que `projects`: la tabla pasa a ser de administración y
el trabajador entra por **`worker_fichas`**, escrita a propósito sin la
columna del dinero. Ve exactamente las mismas fichas que antes —las
visitas y avisos que tiene asignados— con el trabajo, el teléfono, el
correo y las horas. El importe no.

Las dos pruebas que daban por bueno lo anterior se han **actualizado**,
no desactivado: ahora exigen que no lea ni una fila de `fichas` y que
las vea por la vista.

### 3. Avisos de taller: la pantalla que ya existía, con dos campos más

Un trabajo de mostrador —cortar una pieza, plegarla, un apaño— es un
**aviso**, con su `AVI-2026-001`, su cliente, su documentación, su
historial y sus seis estados de siempre. No se ha creado ninguna tabla
ni ninguna pantalla paralela.

Lo que le faltaba para poder facturarlo eran dos datos, y son dos
columnas: `fichas.email` y `fichas.hours`. El importe ya existía
(`amount`); lo único que pasaba es que el formulario solo lo mostraba
para los presupuestos, y ahora también para los avisos.

**Lo que no se ha cambiado:** un aviso sigue necesitando cliente
(`fichas_client_required`). Para facturar hace falta a quién, así que el
dato es necesario; y darlo de alta no estorba, porque el buscador de
cliente del propio formulario crea uno nuevo con solo el nombre. Un
aviso sigue sin poder convertirse en proyecto.

### 4. Pedir material sin esperar a nada

Ya existía `material_requests` con su revisión (aceptar → se crea el
material pendiente; descartar → se explica por qué). El problema era la
puerta de entrada: solo se podía abrir desde una **orden**
(`submit_material_request`) o desde un **parte**
(`submit_material_request_report`). Había que esperar a tener uno.

Se añade `submit_material_need(proyecto, texto)`, con el proyecto
**opcional**, y `material_requests.project_id` deja de ser obligatorio:
hay material que es de taller, y quien ve el hueco en la estantería no
siempre sabe para qué proyecto es. La petición entra en la **misma
lista** y pasa por la **misma revisión**. No hay un segundo sistema.

Lo puede usar cualquiera, trabajador o administración, que es lo que
pedía el encargo. Cuando la abre administración queda en la misma lista
de revisión: es un poco circular, pero es mejor que tener dos caminos
distintos para la misma cosa.

**Una consecuencia que había que resolver:** el material pendiente
siempre es de un proyecto (de ahí cuelgan el calendario y el listado por
proyecto, y así seguirá). Si la petición llega sin proyecto,
`accept_material_request` se niega y pide que administración diga a cuál
va. La función se recreó con un parámetro más en lugar de añadir una
sobrecarga, para que no queden dos funciones con el mismo nombre y la
llamada no sea ambigua.

### 5. «Parte sin proyecto», y un fallo que apareció al hacerlo

Técnicamente ya se podía (entrando en `/t/partes/nuevo` sin proyecto),
pero no había ninguna opción que lo dijera. Ahora:

- hay un botón **«Parte sin proyecto»** en el inicio y en «Mis partes»,
  que abre **el mismo formulario** y explica qué es;
- el proyecto se elige **dentro del formulario**, con «Sin proyecto»
  como opción de verdad, de modo que también se puede rectificar;
- administración lo asigna después, que ya existía.

Al añadir el selector apareció un fallo: `/t/partes/:id` y
`/t/partes/nuevo` son **la misma ruta**, así que React reaprovecha la
pantalla y el `useState` se queda con lo del parte anterior. Abrir un
parte nuevo desde otro arrastraba su proyecto y sus horas. Lo cazó la
prueba del BLOQUE 1. El formulario se vacía ahora explícitamente cuando
el parte es nuevo.

### 6. Los proyectos del trabajador, ordenados por lo que toca antes

`worker_projects` no traía fechas, así que no había con qué ordenar. Se
le añaden las de planificación y `proximo` (la primera fecha que le
afecta, para ordenar sin hacer cuentas en el móvil). Son **fechas, no
dinero**: la vista sigue sin importe, sin paga y señal y sin
facturación. Los que no tienen fecha van al final: no se sabe cuándo
son, no pueden adelantar a lo que sí.

### 7. Dos cosas que se corrigieron por el camino, en las pruebas

- **Una prueba que fallaba los fines de semana.** `fase5.mjs` planificaba
  la fabricación en `today()`, y un tramo que cae en sábado o domingo no
  se pinta (BLOQUE 3). La prueba pasaba de lunes a viernes y fallaba
  sábado y domingo. Ahora usa `diaLaborable()`, que es el laborable más
  cercano hacia atrás.
- **El Supabase de mentira no ordenaba.** Ignoraba el `order` de
  PostgREST, así que una prueba de orden pasaba sola. Se le ha añadido
  `applyOrder`, con nulos al final como en la base de datos. Se comprobó
  quitando el orden del código: antes la prueba seguía en verde, ahora
  falla.

---

## REVISIÓN TRANSVERSAL · lo que encontró y cómo se cerró

Archivo SQL: `33_revision_permisos.sql`. Pruebas: `tests/sql/85_tests_auditoria.sql`.

### Cómo se hizo la revisión

No repasando una lista escrita a mano, sino **preguntándole al catálogo
de PostgreSQL** qué alcanza de verdad un trabajador:

1. qué relaciones tienen permiso de lectura para `authenticated` (46);
2. cuáles de ellas tienen columnas de dinero o datos personales;
3. cuántas filas le devuelve cada una **impersonando a un trabajador**;
4. qué funciones puede ejecutar sin que su cuerpo compruebe nada.

Tres de esas preguntas se han quedado escritas como pruebas que recorren
el catálogo. Si mañana alguien añade una tabla con un importe y se la
deja alcanzable, fallan solas; no hay que acordarse de nada.

### Lo que estaba bien

- **Ninguna fuga económica.** La barrida del catálogo da cero: ni importe
  de proyecto, ni paga y señal, ni cobros, ni facturación, ni obras, ni
  costes extras, ni importe de ficha. Las dieciséis relaciones con
  columnas de dinero devuelven **cero filas** a un trabajador.
- **No hay escalada de privilegios.** Un trabajador puede escribir en su
  propia fila de `profiles`, pero el disparador
  `trg_profiles_protect_columns` le devuelve `role`, `active`,
  `username`, `email` e `is_demo` a lo que estaban. Comprobado
  intentándolo: la orden no da error y el rol sigue siendo `worker`.
- **Documentación administrativa.** El trabajador no recibe ni la fila ni
  la firma del almacén.
- **Partes.** El ciclo completo aguanta: crea, edita mientras está
  pendiente, administración rechaza con motivo, él corrige y reenvía,
  administración valida, y entonces —y solo entonces— las horas cuentan
  en el proyecto. Validado, ni por la función ni escribiendo en la tabla.
- **Borrado sin huérfanos.** Se monta un juego completo (obra, proyecto,
  extra, equipo, documentos, comentarios, material, presupuesto, aviso),
  se borra de arriba abajo y una consulta repasa **catorce** columnas que
  referencian a otra tabla: no queda ni una colgando.
- **Calendario.** Lo automático no solapa y respeta el margen; a mano sí
  se solapa y se queda; replanificar no deshace lo manual; los festivos
  y los fines de semana se respetan; todo queda en el historial.

### Lo que no estaba bien · 1) El teléfono y el correo de los compañeros

**Lo mismo que en los BLOQUES 1 y 5: RLS filtra filas, no columnas.**

Desde el BLOQUE 1, la política de `profiles` le devuelve al trabajador la
fila de quien comparte proyecto u orden con él, y hace falta: así sabe
con quién trabaja. Pero en esa fila van también el **teléfono**, el
**correo**, el **usuario de acceso** y las **preferencias**.

Comprobado: Juan leía el teléfono y el correo de Pedro, y las
preferencias de administración.

**Aquí no servía el truco de las vistas.** Los nombres de los compañeros
se leen por relación desde los comentarios, los partes, los documentos y
los equipos de las órdenes; cerrar la tabla los habría dejado en blanco
en media aplicación. Se usa lo que PostgreSQL tiene para esto
exactamente: **permisos por columna**.

    revoke select on public.profiles from authenticated;
    grant select (id, full_name, role, active, is_demo, created_at, updated_at)
      on public.profiles to authenticated;

El nombre y el rol siguen siendo legibles —es lo que la aplicación
necesita para escribir «lo subió Juan»—, y los cuatro datos personales
se leen por `profiles_full`, que devuelve el propio perfil a cada uno y
todos a administración.

**Dos efectos que había que resolver, y que se resolvieron:**

- `select *` sobre `profiles` deja de funcionar. Los tres sitios que lo
  hacían (el arranque de sesión, el listado de personas y los cambios de
  rol/estado/nombre) leen ahora por `profiles_full`.
- **La copia de seguridad habría salido incompleta sin avisar**, porque
  recorre las tablas con `select *`. Ahora lee `profiles` por la vista, y
  hay una prueba que abre el ZIP y comprueba que `profiles.csv` sigue
  trayendo `phone`, `email`, `username` y `preferences` con sus valores.

La función `admin-users` **no se ha tocado**: usa la clave de servidor,
que no pasa por los permisos de `authenticated`.

### Lo que no estaba bien · 2) «order_caption»

Era `security definer` y no comprobaba nada, así que devolvía el código,
el tipo, la fecha y **el nombre del proyecto** de cualquier orden,
incluidas las que no eran del trabajador — mientras la tabla,
correctamente, le devolvía cero filas. Es una función interna que solo
usan los avisos y que el frontend no llama: se deja de conceder a quien
tiene sesión, como las demás internas.

### Lo que no estaba bien · 3) Un usuario desactivado seguía viendo cosas

Al desactivar a alguien deja de entrar y deja de ver sus proyectos y sus
fichas. Pero las políticas de `non_working_days` y `calendar_notes` eran
literalmente `true`: cualquiera con sesión las leía, activo o no.
Comprobado: un trabajador desactivado seguía recibiendo tres filas del
calendario. Se mantiene la decisión del BLOQUE 3 —los festivos y los
eventos del taller los ve todo el mundo— y se le añade lo que faltaba:
estar activo.

### Lo que no estaba bien · 4) Un archivo del almacén sin su fila

`storage_can_read` descartaba lo administrativo y la papelera mirando la
fila de `documents` de esa ruta. Un archivo que quedara en el almacén
**sin** su fila (una subida a medias) no tenía nada que descartar, y se
servía si la carpeta era de un proyecto suyo. Se le ha dado la vuelta:
para leer un archivo tiene que **existir** su fila, no estar en la
papelera y no ser administrativa. Lo que no está registrado no se sirve.

### Una decisión que se revisó y se deja como está

A un trabajador con **cualquier** petición de material (incluso
descartada) no se le puede eliminar: `delete_worker` se niega y dice que
lo desactive. Desde el BLOQUE 5 cualquiera puede pedir material, así que
el caso es más probable que antes. Se deja así a propósito: la regla de
la aplicación es que **a las personas no se les borra, se las
desactiva**, y una petición es un rastro de trabajo. El mensaje ya lo
explica y ofrece la salida correcta.

### Dos cosas sobre las pruebas

- `test.ok` tiene ahora una variante con **dato de diagnóstico** que solo
  sale si la comprobación falla. Las barridas del catálogo lo necesitan:
  sin eso, un fallo dice «hay una fuga» y no dice dónde. Ahora dice
  `profiles.username, profiles.email, profiles.phone`.
- Cada arreglo se ha comprobado **mutando el código**: devolviendo el
  permiso de columna, volviendo a conceder `order_caption`, quitando la
  exigencia de que el archivo esté registrado y quitando el esquive de la
  planificación. Las cuatro mutaciones hacen fallar pruebas. La del
  archivo huérfano **no fallaba ninguna** la primera vez: faltaba la
  prueba, y se añadió.

---

## QA ANTES DE PRODUCCIÓN

Prueba: `tests/e2e/qa-final.mjs` (`npm run test:qa`).

No prueba funcionalidades sueltas: hace **el recorrido entero, en orden
y arrastrando el estado**, con tres navegadores a la vez —administración
en un portátil, Juan en un móvil, Pedro en otro— porque los fallos de
aislamiento solo salen cuando hay dos trabajadores de verdad. Deja
capturas en `tests/capturas/` para poder **mirar** las pantallas.

### Lo que encontró y se corrigió

**1. «NaN día(s)» en la planificación.** Al crear un proyecto, si
`fab_workers` llegaba vacío, la pantalla hacía `horas ÷ undefined ÷ 8` y
pintaba `NaN`. En producción no puede pasar (la columna es `not null
default 2`), pero sí en una instalación a la que le falte el archivo 30.
El fallo real era del Supabase de mentira, que no aplicaba los valores
por defecto de la tabla; se ha corregido para que se comporte como
PostgreSQL. Es un ejemplo de lo que pasa cuando el doble de pruebas es
más permisivo que la base de datos de verdad.

**2. Las fotos y la firma no existían hasta guardar, y no se decía.**
Cuelgan del parte, así que no pueden existir antes que él. Pero el
trabajador abría el parte, buscaba la cámara y no estaba. Ahora un parte
nuevo lo dice: «Guarda el parte y podrás añadirle fotografías, la firma
del cliente, avisar de material y escribir comentarios».

**3. Un aviso desfasado.** En un parte sin proyecto se leía «Para avisar
de material hace falta que el parte tenga proyecto». Desde el BLOQUE 5
eso ya no es verdad: hay «Solicitar material» en el inicio, que funciona
sin proyecto. El texto ahora manda ahí.

**4. La fila del proyecto se estrujaba en 320 px.** En el inicio del
trabajador, «código · nombre · fechas» en una línea partía el código en
dos («PROY-2026-» / «001»). Lo introdujo el BLOQUE 5 al meter la fecha
en esa lista. La fecha baja ahora a su propia línea.

### Lo que se comprobó y estaba bien

Los catorce flujos del encargo, de principio a fin: creación del
proyecto con equipo, horas y personas por fase; el trabajador viendo
solo lo suyo; el parte con fotos, vídeo, firma, material y comentarios;
validación y bloqueo; rechazo y corrección; parte sin proyecto asignado
después; material sin parte; documentación técnica sí y administrativa
no; duración 32 h → 2 días y 16 h → 1 día; festivos, fines de semana,
cambio manual y su historial; la obra con sus cuentas; el aviso de
taller; los borrados con sus confirmaciones; y el móvil a 320 px.

**Dos capas independientes en la documentación administrativa.** Se
comprobó mutando el servidor para que devolviera los documentos
administrativos al trabajador: la pantalla **siguió sin enseñarlos**,
porque `DocumentsPanel` filtra también por su cuenta. Lo que sí cazó la
mutación fue la comprobación por API. Las dos capas son deliberadas y
conviene mantenerlas.

---

## MEJORAS · Conversión, visitas, material, calendario, móvil y bandeja de correo

Seis mejoras pedidas de una vez. Lo que sigue es lo que se decidió y por
qué, incluidas las veces en que lo que se pedía no se podía hacer tal
cual y se hizo otra cosa explicándolo.

### 1. Qué se perdía de verdad al convertir un presupuesto

El encargo decía que la conversión perdía información y que era un
problema crítico. Antes de tocar nada se miró **tabla por tabla** lo que
apunta a `fichas`, que es la única manera de saber qué se queda atrás:

| Qué apunta a la ficha | ¿Viajaba al proyecto? |
|---|---|
| `projects.source_ficha_id` | Sí: el enlace de origen ya existía |
| `documents.ficha_id` | **NO. Los archivos se quedaban atrás** |
| `comments.ficha_id` | **NO** |
| `ficha_workers.ficha_id` | No aplica: es de los avisos |
| `work_reports.ficha_id` | No aplica: es de los avisos |

Y de los campos de la ficha, los que no se copiaban era porque el
proyecto no tiene dónde ponerlos (`phone`, `scheduled_date/time`,
`assigned_to`). El cliente, el contacto, el importe, la dirección y la
descripción **sí** se copiaban, y el doble intento **ya** estaba
bloqueado por el índice único de `source_ficha_id`.

Así que el problema eran los archivos. Y no se podían mover ni copiar:
`documents_one_owner` obliga a que cada archivo tenga **un solo dueño**,
de modo que cambiar `ficha_id` por `project_id` habría vaciado el
presupuesto, e insertar una segunda fila viola la restricción y obligaría
a tener **dos copias del archivo en el almacén** (un vídeo de 80 MB
pasaría a ocupar 160).

**Decisión:** una vista, `related_documents`, que los mira donde están y
dice de dónde viene cada uno. Es el patrón que la casa ya usaba en
`work_documents` (archivo 36) para enseñar en una obra los archivos de
sus proyectos.

**Efecto secundario que conviene saber:** como es una vista y no una
migración de datos, **los proyectos convertidos hace meses ganan el
acceso a los archivos de su presupuesto en el momento de instalar la
migración**, sin tocar ni una fila.

### 2. Lo heredado no se puede borrar desde donde se ve

El panel «Documentos de origen» es de **solo lectura**: se puede ver y
descargar, no subir ni enviar a la papelera. El archivo es del
presupuesto o de la visita, y borrarlo desde el proyecto lo haría
desaparecer de una pantalla en la que nadie estaba mirando.

### 3. Los permisos de lo heredado NO se ampliaron

`projects_select` es `is_admin()`: un trabajador no lee la tabla
`projects` ni estando asignado (su lista le llega por otro camino hecho
para él). Como la vista pasa por `projects` y es `security_invoker`, a un
trabajador le devuelve **cero filas siempre**.

Se dejó así a propósito. Dar a los trabajadores los archivos técnicos del
presupuesto es un cambio de permisos que nadie pidió, y los cambios de
permisos se revisan expresamente. Queda propuesto en la entrega, con la
línea exacta que habría que cambiar.

### 4. Una visita se vincula con dos columnas, no con una tabla

Una visita técnica se hace **por una cosa**: un presupuesto que hay que
medir o un proyecto en marcha. Siendo así, una tabla de enlace añadiría
una tabla, sus permisos y sus índices para guardar lo mismo que dos
columnas con una restricción. Son dos y no una porque el destino puede
ser una ficha o un proyecto, que son dos tablas: es exactamente el
patrón de `documents`.

Al revés —varias visitas para el mismo presupuesto— sí se puede, y es lo
normal: se mide, se vuelve a medir, se va a comprobar un detalle.

**Lo que una restricción `check` no puede comprobar** es que la ficha de
destino no sea otra visita, porque eso exige mirar otra fila. Lo
comprueba la función `link_visit`, y queda dicho en el archivo para que
nadie lo busque en la restricción.

### 5. Crear la visita y vincularla son dos pasos

El encargo pedía reutilizar la ficha de visita que ya existe, con sus
campos y validaciones. Así que el botón «Asignar visita técnica» lleva al
formulario de siempre y, al guardar, la aplicación la vincula.

Son **dos pasos** y no una función de base de datos que haga las dos
cosas: meter el alta de fichas dentro de una función obligaría a
reescribirla ahí, que es justo lo que se pidió no hacer. Si el segundo
paso falla, la visita **ya está creada** y se dice con esas palabras; se
puede vincular a mano con «Vincular existente». Lo que no pasa es que se
pierda la visita.

### 6. El comentario del material no era un problema de la base de datos

Se pedía investigar el recorrido completo del dato y no dar por supuesto
que hacía falta una columna nueva. No hacía falta: `materials.notes`
existe desde el archivo 15, el servicio lo manda al crear y al editar, y
la pantalla de Material lo enseña.

El fallo estaba en **una sola pantalla**: el panel «Material» del detalle
del proyecto pintaba unidades, nombre, proveedor, fecha y estado, y no
pintaba `notes`. Quien anotaba material de almacén escribía el
comentario, volvía al proyecto y no lo encontraba.

Se arregló en la pantalla, y además se puede corregir ahí mismo con el
formulario de siempre: mandar a alguien a otra pantalla para cambiar una
línea de texto que está mirando es la manera de que no se corrija nunca.

### 7. «Preparado / cargado»: la restricción y el disparador se reparten el trabajo

La regla era: solo se puede marcar el material de almacén o el pedido que
ya ha llegado. Y el encargo insistía en que no bastaba con ocultar el
botón.

- La **restricción** `materials_preparado_valido` impide el estado
  imposible. No se puede saltar ni desde PostgREST ni desde la consola.
- El **disparador** resuelve lo que la restricción no puede: si alguien
  desmarca «recibido» de algo ya preparado —una corrección legítima y
  frecuente—, limpia la marca en lugar de rechazar la corrección con un
  error que no explica nada.

**La primera versión limpiaba la marca en los dos casos**, y entonces un
intento prohibido se «arreglaba» en silencio: quien llamara a la API
recibía un «correcto» habiendo pasado por alto su petición. Lo cazó la
prueba «El que está de camino NO se puede marcar», que esperaba el error
23514. La diferencia está en mirar el estado **anterior**: si estaba
preparado, se limpia; si no, se deja pasar hasta la restricción.

### 8. Quién puede marcar «cargado»

El encargo decía «por el personal de administración u operarios». La
política `materials_update` es `is_admin()` y el proyecto del trabajador
**no lista el material**: no hay pantalla donde pudiera marcarlo.

Se implementó para administración, que es donde el encargo sitúa el
control («en el detalle del proyecto»), y la ampliación a operarios queda
**propuesta** en la entrega: hace falta una función con permiso propio
—no abrir `materials` a los trabajadores, que les dejaría cambiar
proveedor, fechas y recepción— y una lista de material en su pantalla.
Ampliar permisos por iniciativa propia era la otra opción, y no se tomó.

### 9. El color de la pastilla obliga a calcular el color del texto

Colorear la pastilla entera y, además, dejar elegir el color, significa
que el color del texto **no puede estar escrito en la hoja de estilos**:
sobre un amarillo claro hace falta texto oscuro y sobre un azul marino,
blanco. Si se deja fijo, la mitad de las paletas posibles quedan
ilegibles.

Se calcula con la fórmula de contraste de WCAG 2.1 (`src/lib/colores.ts`)
y se elige entre blanco y la tinta de la aplicación, la que más contraste
dé. Dos opciones y no un tono intermedio: un gris calculado por pastilla
se ve sucio y da contrastes a medias.

**El peor color posible** es el que está a la misma distancia de los dos:
se buscó midiendo, y es el gris medio `#808080` (3,95 contra el blanco y
3,96 contra la tinta). Ahí la pantalla **avisa** de que se leerá mal,
sin impedirlo.

### 10. La paleta está escrita dos veces, y hay una prueba que lo vigila

En `tokens.css`, que es de donde la toman los estilos, y en
`CALENDAR_COLOR`, que es de donde la toma el cálculo del contraste. Hacen
falta las dos: el navegador no deja mirar dentro de un `var()` desde el
código sin pedir el estilo calculado de un elemento.

Y como están dos veces, hay una prueba (`tests/unit/colores.test.ts`) que
**lee `tokens.css`** y comprueba que no se han separado.

Además, los valores se pasaron a minúsculas. No es estética: el selector
de color del navegador devuelve minúsculas, y la pantalla compara el
color elegido con el de serie para saber qué ha cambiado. Con `#1D4F91`
en el código y `#1d4f91` viniendo del selector, esa comparación decía que
los siete colores estaban cambiados sin haber tocado ninguno. Lo cazó la
prueba «De entrada están los colores de siempre».

### 11. Se quitó la exclusividad de los filtros, y se permite dejarlos todos apagados

La tanda anterior había hecho que fabricación y montaje fueran un modo
combinado y las demás categorías vistas sueltas y excluyentes. Se pidió
quitarlo: «el usuario podrá activar materiales sin desactivar
fabricación… no conviertas los filtros en un selector de opción única».

Ahora cada categoría se enciende y se apaga sola. **Y se pueden apagar
todas**, que es la consecuencia de que desmarcar cualquiera funcione
siempre. Antes, la última pulsación no hacía nada, y una casilla que no
responde parece estropeada; ahora el calendario explica que no hay
ninguna categoría seleccionada y ofrece volver con un botón.

Las pruebas de la regla antigua **no se relajaron: se sustituyeron** por
las de la regla nueva, en `tests/unit/calendario.test.ts`,
`tests/e2e/mejoras3.mjs` y `tests/e2e/fase5.mjs`.

### 12. El solapamiento del calendario móvil tenía una causa, y no era el diseño

Las pastillas van en una capa absoluta sobre las casillas de los días, en
carriles de alto fijo, y **el alto de la semana lo calculaba el código
con el número 22 escrito a mano**. En el móvil los carriles pasan a medir
16-17 px y la cabecera menos, pero el cálculo seguía usando 22: con tres
o cuatro carriles la capa se salía por abajo y se montaba sobre la semana
siguiente y sobre los números de los días. Y `white-space: normal`
dejaba que el texto se partiera en dos líneas dentro de un carril de
16 px.

Ahora el alto **lo decide el CSS** a partir de las mismas medidas que
usan los carriles (`--carriles` lo pone el código; el resto es del CSS),
así que no pueden desincronizarse.

Y se comprueba **midiendo en píxeles**: la prueba recorre todas las
pastillas a 390 px de ancho con las siete categorías encendidas y falla
si dos se cruzan o si alguna se sale de su semana.

En pantallas de menos de 560 px la pastilla del **mes** se queda como una
barra de color sin texto: en un móvil cada día mide unos 50 px y no caben
ni cuatro letras. El detalle se consulta tocando el día. Es el criterio
de Google Calendar, que se daba como referencia. En la vista de semana y
en la de día el texto se queda, porque ahí cabe.

### 13. El historial baja al final con `display: contents`

La ficha del proyecto son dos columnas y el historial es lo último de la
izquierda. Al quedarse en una sola columna, esa columna entera va
primero: el historial aparecía **a mitad de la página**, antes de los
documentos, el material y los cobros.

Moverlo en el código habría cambiado también el escritorio. Así que en
pantalla estrecha las dos columnas se vuelven `display: contents`: todos
los paneles pasan a ser hijos directos de la rejilla —manteniendo su
orden— y entonces el historial se puede llevar al final con `order`.
Escritorio intacto.

Se pierden los 12 px de separación propios de cada columna y mandan los
16 px de la rejilla: 4 px que en un móvil no se notan.

### 14. La bandeja de correo: un destino, no una tabla de enlaces

El encargo advertía: «si una solicitud puede originar varios registros,
no impongas una relación uno a uno sin analizar el proceso real».

Analizado, el proceso real es una **cadena**, no un abanico:

```
el correo → un presupuesto → un proyecto   (source_ficha_id)
el correo → una visita → su presupuesto    (linked_ficha_id)
```

Cada paso tiene un padre y la trazabilidad llega al final sin ninguna
relación de muchos a muchos. Por eso la solicitud guarda **un** destino
—ficha o proyecto, nunca los dos— y se puede corregir si se vinculó mal,
dejándolo dicho en el historial.

### 15. Los adjuntos del correo son archivos normales

No se creó un segundo sistema de documentos: se añadió a `documents` una
columna de dueño más, `mail_request_id`, como se hizo con los proyectos,
las órdenes, los partes y las obras. Así los adjuntos tienen categoría,
papelera, cuota de almacenamiento y permisos, y cuando la solicitud se
convierte en presupuesto se ven desde él **sin copiarse**, por la misma
vista `related_documents`.

Era el punto 9 del encargo: que visitas, documentos y solicitudes no
acabaran siendo tres sistemas de archivos distintos.

### 16. Sugerir el cliente no es clasificar la solicitud

Al recibir un correo, si el remitente coincide con el correo de un
cliente que ya existe, se **apunta** como sugerencia. La solicitud se
queda «pendiente» y la revisión sigue siendo manual, que es lo acordado:
sugerir ahorra una búsqueda, clasificar sería decidir por una persona.

### 17. El remitente de un reenvío no se adivina

Cuando administración reenvía un correo, el remitente del mensaje que
llega es administración. El cliente está dentro del cuerpo, escrito por
el programa de correo de quien lo reenvió, en castellano o en inglés y de
media docena de formas.

Se decide con **dos señales**: el asunto (`RV:`, `Fwd:`, `TR:`) y el
bloque `De:`/`From:` del cuerpo. Y hace falta que el correo encontrado
sea **distinto** del que nos lo mandó. Si no cuadra, se marca
`sender_needs_review` y la pantalla lo pide. No se inventa, que es lo que
el encargo pedía expresamente.

Está todo en funciones puras (`supabase/functions/_shared/correo.ts`) con
treinta pruebas, incluidos los reenvíos de Outlook en castellano, los de
Gmail en inglés, las cadenas de reenvíos y el caso de quien se reenvía un
correo a sí mismo.

### 18. Primero el correo, después los adjuntos

La función de recepción guarda la solicitud **antes** de bajar un solo
archivo. Si un adjunto falla —el proveedor no responde, el archivo es
enorme, el almacén está lleno—, lo que no se pierde es la petición del
cliente: queda en la bandeja marcada «Con error», con su cuerpo y su
remitente, y se puede llamar al cliente igualmente.

Y la regla de qué se responde al proveedor: **500 solo si no se ha podido
guardar la solicitud** (para que reintente, porque no hay nada
guardado); **200 si la solicitud ya está** aunque algún adjunto haya
fallado, porque reintentar no lo arreglaría y el correo ya está a salvo.

### 19. Una tabla nueva nace concedida a `anon`, y hay que revocarlo

Supabase deja configurados *default privileges* que conceden todo sobre
cada tabla nueva del esquema a `anon`, `authenticated` y `service_role`.
El archivo 03 revoca lo de `anon` en bloque, pero eso solo alcanza a las
tablas que existían entonces: **`mail_requests` nació concedida a la
clave pública del navegador**.

Con sus políticas, `anon` no habría visto ninguna fila, pero tenía el
permiso de la tabla y una consulta suya devolvía una lista vacía en lugar
de un «no tienes permiso». Lo cazó la prueba «Sin sesión no se ve la
bandeja», que esperaba un 42501 y recibía cero filas.

**Para la próxima tabla: revocar explícitamente de `anon`.**

### 20. Un fallo del propio banco de pruebas que se llevaba los resultados

El servidor de archivos de las pruebas de navegador escribía la cabecera
`200` y **después** leía el archivo. Si la lectura fallaba —o si el
navegador se cerraba a mitad—, el `catch` intentaba responder un 404
sobre una respuesta ya empezada: eso no es un fallo recogido, es una
excepción que se lleva el proceso por delante.

Se vio ejecutando `navegacion.mjs`: las 48 comprobaciones salieron bien y
el proceso murió antes de imprimir el total. Ahora el archivo se lee
antes de escribir la cabecera, y el `catch` comprueba si la cabecera ya
se mandó.


## GESTIONES INTERNAS · el tablero que sustituye al Trello interno

Las gestiones administrativas —pedir ropa, pagar una multa, cambiar los
teléfonos— vivían en un Trello aparte. Esto las trae dentro, con los
usuarios, los permisos y el calendario que ya existen.

### 1. Tres tablas, y ninguna existente tocada

`internal_lists` (las columnas), `internal_tasks` (las tarjetas) y
`internal_task_items` (el checklist). Migración 70.

No se modificó ni una tabla, ni una función, ni una política de las que
ya había. Lo único que mira hacia fuera es una clave ajena a
`calendar_notes`, y apunta **de aquí hacia allí**: el calendario no se
entera de que este módulo existe.

### 2. El calendario se reutiliza, no se imita

Se pidió expresamente no crear un segundo sistema de eventos. Una
tarjeta **no guarda un evento**: guarda el identificador de una nota
normal de `calendar_notes`, de las de la categoría «Otros».

Y `set_internal_task_event` **no escribe en `calendar_notes`**: llama a
`save_calendar_note`, la misma función que usa el formulario del
calendario desde el archivo 30. De ahí salen cuatro cosas, que son justo
las que se pedían:

- el evento aparece en el calendario general sin tocar la vista;
- **editarlo desde la tarjeta no crea un segundo**, porque se le pasa el
  identificador que la tarjeta ya tenía y la función de siempre hace un
  `update`;
- los eventos manuales de antes siguen funcionando exactamente igual;
- y si alguien borra el evento **desde el calendario**, la tarjeta no se
  queda apuntando a un fantasma.

Esto último merece su propio párrafo, porque una mutación enseñó lo que
pasaba sin ello: sin `on delete set null` en la clave ajena, borrar un
evento desde el calendario **fallaba con una violación de clave ajena**.
Es decir, el módulo nuevo habría roto una función que ya existía. Con
`on delete set null`, la tarjeta se queda sin evento y nadie se entera.

### 3. «Hecha» y «archivada» son dos cosas distintas

Se pidió distinguirlas y están separadas en la propia tabla:

- `done` · está hecha, sigue en su lista, a la vista, y se desmarca;
- `archived_at` · fuera del tablero, pero **no se ha borrado nada**:
  sigue entera, con su checklist y con su estado.

Una tarjeta archivada puede estar hecha o pendiente, y las dos se
recuperan igual, a su lista o a otra.

### 4. Una lista se borra solo si está vacía

«Nunca se deben eliminar tareas accidentalmente». La regla más simple
que cumple eso: `delete_internal_list` se niega si la lista tiene
tarjetas, **y las archivadas cuentan igual que las activas**. Si no
contaran, borrar una lista se llevaría por delante el histórico que se
pidió conservar.

El error dice el camino: muévelas a otra lista. La clave ajena lleva
`on delete restrict` como red por si alguien lo intenta desde Supabase.

### 5. Dos maneras de mover una tarjeta, y las dos hacen falta

Arrastrando, con el mismo arrastre nativo que ya usa el calendario
(`CalendarWeek`), sin añadir ninguna biblioteca. Y con el desplegable
«Lista» de la tarjeta abierta.

El desplegable **no es un premio de consolación**: el arrastre nativo
del navegador no funciona con el dedo en una pantalla táctil, así que en
el móvil es el único camino.

### 6. Lo que se borra de verdad, y lo que lo destapó

La primera versión concedía `delete` a las tres tablas. La prueba
`borrados` del archivo `70_tests_fase7` falló enseguida: el proyecto
mantiene una regla —«el único borrado que queda abierto es el de la
papelera»— que ninguna documentación recogía.

Se respetó. Lo poco que hace falta borrar (una lista vacía, un elemento
del checklist) va por funciones `security definer`. Las tarjetas no se
borran nunca.

Otra prueba del mismo archivo, `indices`, exigió índices no parciales
para cada clave ajena. También se respetó.

### 7. Sin historial y sin datos de ejemplo

`trg_audit` tendría que aprender tres tablas para escribir cosas como
«marcó una casilla del checklist», que es ruido. El histórico que sí se
pidió es otro: las tarjetas archivadas, y eso se resuelve con una
columna.

Y el tablero nace vacío a propósito: las listas las decide
administración. Sin filas de ejemplo no hay nada que limpiar, así que
las tablas no llevan `is_demo` y `clear_demo` no se toca.


## PACK 2 · Documentos, permisos de trabajadores y Gestiones internas

### 1. Por qué los PDF de origen no tenían ojo

No era cosa de los PDF ni de Storage. `RelatedDocsPanel` condicionaba el
botón a `isViewable(d)`, que solo admite fotos y vídeos. El panel de
documentos de siempre lo pinta **sin condición** y deja que `ver()`
decida el destino: al visor si es foto o vídeo, a una pestaña con enlace
firmado si no.

Por eso el mismo PDF subido a mano sí se abría y el llegado por correo
no. Se igualaron los dos paneles. No hay un segundo visor, y los
permisos no se tocan: el enlace lo firma Supabase o no lo firma.

### 2. La mejora de los trabajadores era solo backend

Las páginas del trabajador **ya tenían** `DocumentsPanel` y
`CommentsPanel`, y ninguno de los dos mira el rol. Lo que faltaba era
permiso, y solo en un sitio:

| | Antes | Ahora |
|---|---|---|
| Comentar en su proyecto o aviso | ya se podía | igual |
| Subir a su proyecto | ya se podía | igual |
| **Leer** archivos de su aviso | ya se podía | igual |
| **Subir** a su aviso | **no** | sí, si está asignado |

Esa asimetría era todo el agujero. Se cierra con una rama en
`documents_insert` y otra en `storage_can_upload`, porque son **dos
puertas**: con la política sola, la fila entra y el archivo no.

No se abrió nada más. Sigue exigiéndose `uploaded_by = auth.uid()`,
`scope = 'tecnica'` y que el aviso sea suyo y no esté archivado.

### 3. Las fotos de los partes no se copian

Dos ramas más en `related_documents`, que es la que ya hacía esto con
presupuestos, visitas y correos. Cero archivos duplicados y cero cambios
de esquema: el archivo sigue siendo del parte, y se mira desde el
proyecto o el aviso.

Un parte sin proyecto ni aviso no empareja con nada y no aparece. Ni
error, ni fila con el destino en nulo —que sería peor, porque se colaría
en cualquier consulta—.

### 4. El texto vertical era una línea de CSS

`.kanban-card` era `display: flex` sin `flex-wrap`. La línea de pies
—notas, checklist, fecha— lleva `flex-basis: 100%` para ocupar su propia
línea, pero sin `wrap` intentaba caber **al lado** del título y lo dejaba
en **0 px de ancho**. Con `overflow-wrap: anywhere` puesto, el navegador
hace lo único que puede: partir cada palabra letra a letra.

De ahí que solo pasara en tarjetas **con** nota o checklist: sin ellas no
se dibujan los pies y no hay quien estruje.

La prueba lo mide en píxeles, no en texto. Una comprobación de contenido
no habría visto nada: el texto estaba, solo que en columna. Al quitar el
`flex-wrap`, la prueba dice «título 0 px de 268 px».

Y se le puso techo de cuatro líneas al título, para que una nota larga no
estire la tarjeta sin fin. El texto completo está al abrirla y en el
`title` del botón.

### 5. Los adjuntos de una tarjeta son archivos normales

Una columna de dueño más en `documents` —`internal_task_id`—, como se
hizo con los proyectos, las órdenes, los partes, las obras y los correos.
Mismo panel, mismo visor, misma cuota. No hay bucket nuevo ni rutas
inventadas.

Y **no hizo falta tocar Storage**: las dos funciones de permisos empiezan
por `is_admin()`, así que administración ya llegaba; y `internas/` no
está entre las carpetas que reconocen, así que cae en su `else false` y
ningún trabajador llega. Se comprobó leyendo las funciones, y hay pruebas
que lo fijan.

Lo que sí hubo que regenerar es `documents_one_owner`: sin contar la
columna nueva, `num_nonnulls` habría dado cero y ningún adjunto habría
entrado.

### 6. Eliminar una tarjeta: qué se lleva y qué no

- el **checklist**, por su clave ajena en cascada;
- los **adjuntos**, por la clave ajena nueva;
- el **evento del calendario, NO**.

Lo último es la decisión que importa. Una tarjeta apunta a una nota
normal de `calendar_notes`: puede haberse mirado, comentado o contado con
ella. Borrar la tarjeta no es decir que la reunión no existe. Se queda, y
de ahí se quita desde el calendario.

Los archivos del almacén no se borran a ciegas: la función devuelve **las
rutas de esa tarjeta y solo de esa**, y la pantalla las retira. Si la
retirada fallara, lo peor que queda es un archivo sin dueño; lo que no
puede pasar es llevarse el de otro. Una mutación lo comprobó: al
devolver todas las rutas en vez de las suyas, la prueba cayó.

`delete_internal_task_file` lleva la misma vigilancia: se niega si el
documento no es de una tarjeta. Sin eso, serviría para borrar el plano de
cualquier obra saltándose la papelera.


## PACK 3 · Buscador, calendario y notificaciones

### 1. El calendario no necesitaba un sistema de eventos

Se pedía «crear eventos de fabricación y montaje desde el calendario»,
pero la planificación ya existía desde el archivo 30 y estaba donde
tocaba: `projects.fab_start/fab_end` y `mont_start/mont_end`, con
`set_phase_dates` (archivo 34) para ponerla y quitarla, y el calendario
ya pintando esos tramos en todos sus días.

Así que **no se creó ninguna tabla de eventos**. La ventana de
planificar llama a la función de siempre. Consecuencia directa: la
asignación queda vinculada al proyecto **por construcción**, no por una
relación que haya que mantener, y se ve en su ficha sin hacer nada más.

Una tabla de eventos habría dejado las fechas de un proyecto en dos
sitios, y tarde o temprano discrepando.

### 2. Un tramo por fase, y es una decisión, no una limitación

La estructura guarda un periodo de fabricación y uno de montaje por
proyecto. Partir la fabricación en dos tramos separados exigiría una
tabla nueva y migrar lo que hay, y afectaría al calendario, al panel y
a la planificación automática.

Se preguntó expresamente antes de implementar y se confirmó que no hace
falta. Volver a asignar **mueve** el tramo, y la pantalla avisa antes de
hacerlo.

### 3. La observación del tramo necesitaba columna propia

`projects.observations` ya existía, pero es del proyecto entero: la nota
de la fabricación la habría mezclado con todo lo demás y la del montaje
la habría pisado. Dos columnas, `fab_note` y `mont_note`, que es lo
mínimo que distingue las dos cosas.

Quitar las fechas del tramo borra su nota: una observación sobre un
montaje que ya no está planificado no le sirve a nadie.

### 4. Mover un tramo entre proyectos es una sola operación

Cambiar el proyecto de una asignación es quitar las fechas de uno y
ponerlas en otro. En dos llamadas desde la pantalla, un fallo a medio
camino deja el tramo sin asignar a nadie y nadie se entera.
`move_phase_dates` lo hace dentro de una sola operación, apoyándose en
`set_phase_dates` en vez de repetir sus reglas.

Una mutación lo comprobó: al dejar de limpiar el proyecto de origen, el
tramo aparecía en los dos y la prueba cayó.

### 5. El buscador es una función, no tres consultas

Lo que se pedía —buscar por el nombre del cliente y que salgan sus
proyectos, presupuestos y avisos— cruza tablas: el nombre no está en el
proyecto, está en `clients`. Ningún buscador de listado lo hacía.

Desde el navegador serían tres consultas con sus cruces, tres viajes y
la relevancia mezclada a mano. `search_admin` lo hace en uno, ordenado
por relevancia y sin duplicados por construcción: cada proyecto y cada
ficha salen de **una** fila con todas las condiciones en un `or`, así
que lo que encaja por dos motivos aparece una vez con la puntuación más
alta.

Y la puerta está en el servidor. La función empieza por
`assert_admin()`, de modo que un trabajador no saca nada aunque llame a
la API por su cuenta. Esconder la caja de búsqueda no habría protegido
nada. Es `security definer` —se salta las políticas de fila— y por eso
esa comprobación es lo primero que hace: solo responde a quien ya podía
ver todo eso por su cuenta.

### 6. Las notificaciones: claves ajenas, no un «tipo + id» genérico

`notifications` solo sabía apuntar a una orden de trabajo —módulo
retirado en la fase 4, por eso la campana no enseñaba ningún enlace— y a
un parte. Faltaban el presupuesto o aviso y el proyecto.

Se añadieron con el mismo patrón con el que se añadió `report_id`: una
columna con clave ajena por destino. Un par genérico `tipo + id` aguanta
cualquier destino futuro, pero no tiene integridad: si el elemento se
borra, la notificación apunta a un fantasma y hay que comprobarlo a mano
cada vez. Con clave ajena, `on delete cascade` se lleva la notificación
con su elemento, y así el requisito de «si ya no existe, no provocar
errores» se cumple solo: no hay enlace roto porque no hay notificación.

### 7. Lo que se enlaza es lo que existe

El encargo citaba «Nuevo presupuesto pendiente de aprobación», pero hoy
**no hay ninguna notificación que nazca de un presupuesto ni de un
aviso**. Las únicas que se generan son de partes, de comentarios y de
material retrasado.

Se preguntó antes de inventar nada y se decidió enlazar solo lo que ya
existe: los avisos de parte abren el parte, y los de material retrasado
abren su proyecto —ese aviso **nombraba** el proyecto en su texto pero
no lo enlazaba—. Las columnas quedan listas para cuando haya avisos de
presupuesto, si algún día se crean.

Y una notificación sin destino **no se vuelve pulsable**: mandar a
alguien a una pantalla que ya no existe es peor que no ofrecerle nada.

---

# PACK 4 · Peticiones de material, filtros, actividad y papelera

## 1. El octavo dueño, y por qué no hay un segundo sistema de archivos

Adjuntar documentos a una petición de material se podía resolver de dos
maneras: una tabla propia de adjuntos de petición, o un dueño más en
`documents`. Se eligió lo segundo, igual que se hizo con los correos
recibidos (archivo 61) y con las tarjetas de Gestiones internas (71).

No es por ahorrar una tabla. Es que el adjunto de una petición hereda
**por construcción** la papelera, la cuota, el visor, el límite de
tamaño, las dos categorías y el historial. Una tabla propia habría
obligado a volver a resolver cada una de esas siete cosas, y a
arreglarlas dos veces para siempre.

La restricción `documents_one_owner` se vuelve a declarar con las ocho
columnas. Es obligatorio: `num_nonnulls` no cuenta lo que no se le
nombra, así que sin esa línea un adjunto de petición daría **cero**
dueños y no entraría.

## 2. La regla del proyecto no se «arregló»: se quitó

Pedir material desde un parte sin proyecto devolvía «este parte todavía
no tiene proyecto: el aviso de material va contra un proyecto». Antes de
tocar nada se miró si la cadena aguantaba una petición sin proyecto, y
resultó que **ya la aguantaba entera**:

- el archivo 32 quitó el `not null` de `material_requests.project_id`;
- el archivo 53 quitó el de `materials.project_id` y enseñó a
  `accept_material_request` a crear material **de taller**, sin proyecto,
  con su parámetro `p_project`;
- y `submit_material_need` ya aceptaba peticiones sin proyecto desde el
  botón «Solicitar material».

Es decir: el único sitio que seguía cerrado era ese `if`. El mismo
trabajador podía pedir material sin proyecto desde un botón y no desde
el parte que tenía delante. La mejora es **una regla menos**, no una
funcionalidad nueva, y por eso la función se vuelve a declarar entera
derivada de su definición viva: para que se vea que no cambia nada más.

## 3. «Última actividad» no se arregló reparando el camino

La columna enseñaba «Sin actividad» en todas las filas. Se revisó la
cadena entera —`fetchConActividad`, `touch_activity`, la vista, la
pantalla— y **el código estaba bien de punta a punta**. Lo que falla es
otra cosa: ese camino solo se escribe desde el navegador y **empezó a
escribirse el día que se instaló el archivo 62**. Si esa migración no
llegó a ejecutarse en Supabase, la columna `last_activity_at` ni
siquiera existe, la consulta entera falla y todas las filas dicen «Sin
actividad» aunque la gente esté trabajando.

Reparar solo el camino habría dejado la columna empezando hoy. Así que
la vista mira **las dos fuentes** y se queda con la más reciente:
`user_activity` sabe de **navegar**, y `audit_log` sabe de **hacer** —y
sabe **qué**— desde el primer día. No se crea ningún historial nuevo:
`audit_log` ya existía y no se escribe ni una fila más por esto.

Las filas del sistema (`actor_id` vacío) no son de nadie: en los datos
de ejemplo son 120 de 705, y si se colaran todo el mundo parecería haber
hecho lo mismo a la vez.

## 4. Los filtros viven en la dirección, y se recuerdan en memoria

Dos piezas, y las dos hacen falta porque resuelven cosas distintas.

**La dirección** (`?fase=fabricacion&pagina=3`) hace que el botón
«atrás» del navegador funcione solo y que la lista filtrada se pueda
copiar y mandar por WhatsApp.

**El recuerdo** hace falta porque el botón «← Proyectos» de la ficha de
un proyecto **no es** el «atrás» del navegador: es un enlace a
`/admin/proyectos`, sin filtros. Cambiar los doce enlaces de ese tipo
para que arrastraran la dirección habría sido tocar media docena de
pantallas para resolverlo a medias.

El recuerdo está **en memoria**, en un `Map` del propio módulo, y no en
`localStorage`: se pidió no añadir almacenamiento persistente que no
haga falta, dura lo que dura la pestaña abierta —que es exactamente lo
que dura «estoy trabajando en esto»— y no deja rastro en el ordenador de
nadie. Al recargar o abrir una pestaña nueva, la lista sale limpia.

**Y solo se repone al llegar, nunca después.** Sin esa distinción,
quitar el último filtro sería imposible: al quitarlo la dirección se
queda vacía, se volvería a mirar el recuerdo y se repondría lo que se
acababa de quitar. Lo cazó una prueba de navegador, no una lectura.

## 5. La papelera: lo que se pidió que NO existiera

Se pidió expresamente que no hubiera una operación capaz de vaciar un
contenedor del almacén, y que la operación quedara restringida al
contenido de la papelera. Así está hecho:

- `purge_trashed_documents` borra **filas de `documents`**, y solo las
  que tienen `deleted_at` puesto. Esa condición está escrita en el
  `where`, en una línea, a la vista;
- devuelve **las rutas** de lo que ha borrado, y el navegador retira del
  almacén exactamente esas y ninguna otra. No hay en ningún sitio un
  «borra todo lo del contenedor»;
- se prueba **por los dos lados**: que vaciar entero no toca el archivo
  vivo, y que pedir expresamente que se borre un archivo vivo,
  nombrándolo por su identificador, no borra nada.

Se intentó dejar la función con los permisos de quien llama, para que la
política `documents_delete` del archivo 28 siguiera aplicándose encima
como segunda barrera. **No se puede**: anotar en el historial exige
`log_event`, que solo puede ejecutar el servidor, y así tiene que ser.
Entre una papelera que se vacía sin dejar rastro y una función `security
definer` con el candado escrito a la vista, se eligió lo segundo.

## 6. El ZIP de la papelera no necesitó ninguna dependencia

Se preguntó si añadir JSZip y se dijo que sí. Al ir a añadirlo se miró
qué hay, y **la casa ya escribe ZIP** desde la fase de las copias de
seguridad: `src/lib/export/zip.ts`, sin comprimir y sin librerías, el
mismo escritor que usa el backup y el Excel. Así que no se ha añadido
ninguna dependencia, porque la instrucción permanente es no añadir las
que no hacen falta y esta no hace falta.

## 7. Adjuntar se pregunta, no se impone

La primera versión abría el panel de archivos automáticamente después de
mandar la petición. Dos baterías de pruebas que ya existían empezaron a
fallar, y por un motivo que no era un detalle técnico: **la ventana
tapaba la pantalla de alguien que ya había terminado**. La mayoría de
las peticiones son una frase y nada más.

Ahora hay dos botones: «Enviar», que manda y cierra, y «Mandar y
adjuntar», que manda igual y además abre el panel. Lo decide quien
escribe la petición, antes de mandarla.

## 8. Una prueba antigua que cambió de verdad, y se dice

`99_tests_ultima_conexion.sql` exigía que `user_last_sign_in` tuviera
**exactamente cuatro columnas, en orden**. Ahora son seis. No se ha
relajado la prueba: se sigue exigiendo la lista exacta y en orden, y se
ha añadido una comprobación más de que las cuatro de siempre siguen
primeras y con el mismo nombre. Lo que ha cambiado es cuál es la lista
correcta, y queda escrito en el propio archivo —igual que se hizo cuando
el archivo 62 la llevó de tres a cuatro—.

---

# PACK 5 · Varios periodos, eventos de varios días y menciones

## 1. Una tabla, y por qué no cabía en las columnas

Se pidió que un proyecto pudiera tener varios periodos de fabricación y
varios de montaje, con días sin trabajo entre medias, y se pidió con
estas palabras: «no quiero tener que ampliar artificialmente un único
intervalo para incluir días en los que realmente no se trabaja».

Cuatro columnas en `projects` solo pueden guardar un intervalo por fase.
Dos periodos con un hueco no se pueden representar en un intervalo por
mucho que se estire; estirarlo es exactamente lo que se pidió no hacer.
Así que hay tabla nueva: `project_spans`, una fila por periodo.

## 2. Dónde está la verdad, y qué se queda de espejo

**La tabla es la fuente de verdad.** `fab_start`, `fab_end`,
`mont_start`, `mont_end`, `fab_manual`, `mont_manual`, `fab_note` y
`mont_note` se quedan, pero pasan a ser **el sobre de los tramos**
—primer inicio, último final, ¿hay alguno a mano?, la nota del
primero—, mantenido por un disparador.

Se eligió el espejo y no retirar las columnas porque las leen hoy
`worker_projects`, `work_summary`, los informes y el orden de los
proyectos por lo que toca antes. Retirarlas obligaba a **borrar y
recrear vistas** —`create or replace view` no deja quitar columnas— y a
tocar media docena de pantallas que funcionan. Con el espejo, nada de
eso se entera.

**Lo que el espejo no puede contar es el hueco.** Un proyecto con
fabricación del 7 al 9 y del 15 al 17 tiene `fab_start = 7` y
`fab_end = 17`. Por eso el calendario y la ficha del proyecto leen los
tramos, y a `worker_projects` se le añadieron dos columnas —`fab_spans`
y `mont_spans`— para que la pantalla del trabajador pueda decir «2
periodos» en vez de dar a entender once días seguidos.

**Lo que salió gratis:** `find_free_slot` —el hueco que busca la
planificación automática— ya leía `planned_spans` y no las columnas. Al
pasar esa vista a los tramos, los huecos pasaron a estar de verdad
libres para el automático sin tocar ni una línea de esa función.

## 3. El espejo va en un sentido, pero las fechas huérfanas se adoptan

Un espejo de un solo sentido deja dos agujeros reales:

- **el restaurador.** Una copia de seguridad guarda `projects` con sus
  fechas pero **no** guarda `project_spans` —la copia cubre un
  subconjunto de tablas y tampoco incluye `work_reports` ni
  `calendar_notes`—. Al restaurar llegarían las fechas sin tramos y el
  calendario se quedaría vacío;
- **el editor SQL.** El proyecto dice expresamente que los datos se
  pueden tocar desde el editor de Supabase.

Así que hay un segundo disparador, `zzy_projects_adopta_fechas`, con una
regla de un solo sentido: si se escribe una fecha y esa fase no tiene
tramos, se crea uno; si se pone en nulo, se quitan; y si la fase ya
tiene tramos, **no se toca nada** y el espejo vuelve a su sitio.
Converge en dos pasos porque el espejo no escribe cuando los valores ya
son los que tienen que ser.

**Lo que esto no puede devolver son los huecos**: al restaurar, un
proyecto con dos periodos vuelve como uno del primer día al último.
Para que una copia los conservara habría que añadir `project_spans` a
la lista de tablas de la copia, y el sistema de copias no se toca sin
autorización.

## 4. `v_calendar_spans.id` pasa a ser el tramo; `v_calendar.id` no

La pantalla lee `v_calendar_spans`. Ahí `id` **era el proyecto** y ahora
**es el tramo**: con dos periodos, el proyecto en `id` los dejaba
indistinguibles y no había manera de arrastrar, abrir o borrar uno solo.

`v_calendar` —la vista por días, la de compatibilidad— **conserva el
proyecto en `id`**, porque la consultan pruebas y consultas que
preguntan por proyecto y no había ningún motivo para romperlas.

De ese cambio salieron tres pruebas antiguas que preguntaban por `id` en
`v_calendar_spans`. No se relajaron: preguntan por `project_id`, que es
lo que querían saber, y se añadió una que fija el significado nuevo.

## 5. Los solapes se impiden, y con un disparador

Dos periodos de la misma fase y el mismo proyecto no pueden pisarse: un
solape es casi siempre un despiste al escribir las fechas, y el error
dice con qué tramo choca. Se hizo con un disparador y no con una
restricción de exclusión porque esa necesitaría la extensión
`btree_gist`, y no hace falta instalar nada en Supabase para esto.

Fases **distintas** sí pueden solaparse: fabricar y montar a la vez es
raro, no imposible, y ya se permitía.

## 6. Las cinco funciones de siempre siguen siendo «un tramo por fase»

`set_phase_dates`, `move_project_phase`, `plan_project`,
`release_project_phase` y `set_phase_workers` se conservan con su
significado: dejan la fase con un solo periodo. Era lo que hacían, lo
llaman el arrastre antiguo y las pruebas de packs anteriores, y
cambiarles el significado habría roto cosas que funcionan.

Lo nuevo va aparte: `add_project_span` añade sin tocar nada,
`update_project_span` y `delete_project_span` trabajan sobre uno, y
`move_project_span` es lo que usa el arrastre del calendario desde este
pack. `move_phase_dates` no se tocó: ya era un envoltorio de
`set_phase_dates` y se arregló sola.

En la ficha del proyecto, el editor antiguo de «un tramo por fase» deja
de ofrecerse cuando la fase tiene varios periodos: usarlo ahí se
llevaría el segundo por delante sin avisar.

## 7. Los eventos «Otros»: una columna, no una tabla

`calendar_notes` ya tenía título, observación, proyecto opcional y
permisos desde el archivo 30. Lo único que faltaba era la fecha de
final, así que es una columna: `end_day`, que admite nulos, y nulo
quiere decir un solo día. Los eventos que ya existían no hay ni que
migrarlos.

`save_calendar_note` se soltó y se volvió a crear con el parámetro
nuevo en vez de añadírselo: un parámetro con valor por omisión **crea
una segunda función** con otra firma, y PostgREST se queda sin saber a
cuál llamar. Es el mismo tropiezo que ya se documentó en el Pack 3 con
`set_phase_dates`.

Y los días no laborables **sí** cuentan en un evento «Otros»: un cierre
de instalaciones del viernes al lunes incluye el fin de semana, que es
justo el ejemplo que se puso.

## 8. El filtro «Otros» no tenía ninguna preferencia que respetar

El encargo pedía definir cómo actualizar el valor predeterminado «sin
sobrescribir injustificadamente las selecciones que el usuario haya
realizado voluntariamente». Se fue a mirar y **no hay nada que
sobrescribir**: el filtro del calendario vive en un `useState` que
arranca valiendo `CALENDAR_DEFECTO`. Ni `localStorage`, ni dirección, ni
base de datos. Así que la mejora es una línea, y el calendario sigue
saliendo igual al recargar porque es lo que hacía antes.

## 9. La mención en un comentario no llevaba a ninguna parte

El encargo pedía que la notificación llevara al comentario. Al mirarlo
resultó ser peor: una mención en el comentario de un **proyecto**, de un
**presupuesto**, de un **aviso** o de una **obra** llegaba **sin destino
ninguno**. `post_comment` llamaba a `notify_user(..., p_order)` con
`p_order` en nulo, así que el aviso no apuntaba a nada y en pantalla no
se podía ni pulsar. Solo los comentarios de un parte llevaban destino.

Se añadieron dos columnas a `notifications`: `comment_id` y `work_id`
—las obras admiten comentarios y menciones, así que necesitaban destino
como las demás—. Y una función propia, `notify_mention`, en vez de
añadir parámetros a `notify_user`, que la llaman veinte sitios y habría
quedado duplicada.

`comment_id` es `on delete set null` y no `cascade` a propósito: con
`cascade`, perder el comentario se llevaría el aviso de la campana. Con
`set null`, el aviso sobrevive, sigue abriendo su elemento y la pantalla
puede decir que el comentario ya no está, que es lo que se pidió.

La dirección lleva `?comentario=…` y no un `#ancla`: la aplicación
encamina por `hash`, así que un segundo `#` no llegaría a ninguna parte.
El destacado dura unos segundos y se suelta; un resaltado permanente
acabaría pareciendo parte del comentario.

Una cosa que conviene saber: **a una obra solo se puede mencionar a
administración**, porque una obra no tiene trabajadores asignados y
`comment_mention_candidates` solo ofrece a quien puede ver el
comentario. No es de este pack; es cómo está construido el permiso.
