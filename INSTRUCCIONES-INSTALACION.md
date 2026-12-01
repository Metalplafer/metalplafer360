# PACK 5 · Varios periodos, eventos de varios días y menciones

Cuatro mejoras. Esto es todo lo que tienes que hacer tú, en orden.

> **Antes de nada, cinco cosas que tienes que saber:**
>
> 1. **No he ejecutado nada en tu Supabase, ni he publicado en GitHub, ni
>    he hecho commit ni push.** La migración es un archivo para que la
>    ejecutes tú.
> 2. **Tu RAR del 1 de diciembre y mi entrega del Pack 4 son idénticos.**
>    Los comparé archivo por archivo, ignorando los finales de línea de
>    Windows: ni una diferencia de código. Partes de ahí sin conflictos.
> 3. **Esta es la migración más grande de todos los packs.** Cambia dónde
>    vive la planificación de un proyecto. Apartado 4, que es el que más
>    importa leer.
> 4. **Hay tres comprobaciones que fallan y no son de este pack.**
>    Apartado 11, con la demostración de que fallaban antes.
> 5. **Los cuatro archivos de contexto que me nombras** —
>    `01_METALPLAFER_CONTEXT.md`, `02_METALPLAFER360_TECHNICAL.md`,
>    `03_METALPLAFER360_ROADMAP.md`,
>    `04_DECISIONES_Y_PROBLEMAS_METALPLAFER360.md` — **no están en el
>    proyecto.** Los tendrás en otro sitio, así que el roadmap y la
>    documentación técnica que me nombras no los he podido actualizar: si
>    me los pasas, lo hago. He trabajado con los que sí están —
>    `docs/DECISIONES.md` y `README.md`— y he actualizado los dos.
>    `docs/PUESTA-EN-MARCHA.md` no lo he tocado: solo cubre la
>    instalación inicial de los veintiún primeros archivos y ningún pack
>    anterior lo ha ampliado.
>
> Las instrucciones del Pack 4 se han guardado en `ENTREGA-PACK-4.md`.

---

## 1. Lo que cambia, y dónde

| Mejora | Dónde se resuelve | Migración |
|---|---|---|
| 1 · Varios periodos de fabricación y montaje | **1 tabla nueva** + 2 vistas + 9 funciones | 74 |
| 2 · Eventos «Otros» de varios días | **1 columna**, sin tabla nueva | 74 |
| 3 · «Otros» marcado al abrir el calendario | **una línea del navegador** | — |
| 4 · La mención lleva al comentario | 2 columnas + 1 función | 74 |

**Una sola migración, la 74.** No borra ni pierde ninguna fecha ni
ninguna observación: las que ya existen se convierten en el primer
periodo de cada fase.

---

## 2. Qué tienes que hacer, en orden

### Paso 1 · Ejecutar la migración en Supabase

1. Supabase → **SQL Editor** → **New query**.
2. Pega **el archivo entero**
   `supabase/sql/74_pack5_tramos_eventos_menciones.sql`.
3. **Run.**

Se puede ejecutar varias veces sin hacer daño. Es larga, pero tarda un
segundo: lo único que recorre datos es la conversión de las fechas que
ya tienes, y son una docena de proyectos.

### Paso 2 · Comprobar que las fechas se convirtieron bien

**Esta es la comprobación que más importa de todo el pack.** Si alguna
fecha no se hubiera convertido, el calendario la perdería.

```sql
-- 1) NINGÚN proyecto con fechas se ha quedado sin periodos.
--    Tiene que devolver 0 filas.
select p.code, p.fab_start, p.fab_end, p.mont_start, p.mont_end
  from public.projects p
 where (p.fab_start  is not null and not exists (
          select 1 from public.project_spans s
           where s.project_id = p.id and s.phase = 'fabricacion'))
    or (p.mont_start is not null and not exists (
          select 1 from public.project_spans s
           where s.project_id = p.id and s.phase = 'montaje'));

-- 2) El espejo cuadra con los periodos. También 0 filas.
select p.code, p.fab_start, f.desde, p.fab_end, f.hasta
  from public.projects p
  left join (select project_id, min(starts) desde, max(ends) hasta
               from public.project_spans where phase = 'fabricacion'
              group by project_id) f on f.project_id = p.id
 where p.fab_start is distinct from f.desde
    or p.fab_end   is distinct from f.hasta;

-- 3) Cuántos periodos hay, por fase. Recién ejecutada la migración,
--    uno por cada fase que tuvieras planificada.
select phase, count(*) as periodos, count(distinct project_id) as proyectos,
       count(*) filter (where manual) as a_mano
  from public.project_spans group by phase;

-- 4) Las columnas de destino de un aviso: tienen que salir las SEIS.
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'notifications'
   and column_name like '%_id' order by column_name;
-- comment_id, ficha_id, order_id, project_id, report_id, work_id

-- 5) Y la columna de los eventos de varios días.
select count(*) from information_schema.columns
 where table_schema = 'public' and table_name = 'calendar_notes'
   and column_name = 'end_day';
```

El archivo 74 lleva siete consultas de comprobación más, comentadas al
final.

### Paso 3 · Subir el código

Directo sobre `main`, sin ramas ni pull requests.

```powershell
cd "C:\Users\Joel\Desktop\Metalplafer\2026\METALPLAFER 360\metalplafer360-final"

git checkout main
git pull
git status
```

`git status` debe salir limpio salvo el pendiente que ya sabes (la
migración 63, el correo y las pruebas de la fase de visita). Si no lo
está, guárdalo antes con `git stash` o el ZIP lo pisa.

Descomprime el ZIP encima y comprueba:

```powershell
git status

npm run typecheck
npm run build
```

`git status` tiene que enseñar **25 archivos** (4 nuevos, 21
modificados). Si sale alguno más o alguno menos, para y dímelo. No
cuentes los `tests/capturas/*.png`: son capturas que se regeneran al
ejecutar las pruebas y no van en el ZIP.

Y entonces:

```powershell
git add supabase/sql/74_pack5_tramos_eventos_menciones.sql
git add src/components/shared/PlanificarModal.tsx
git add src/components/shared/CommentsPanel.tsx
git add src/components/shared/PlanLine.tsx
git add src/pages/admin/CalendarPage.tsx src/pages/admin/ProjectDetail.tsx
git add src/services/calendar.ts src/config/constants.ts src/lib/avisos.ts
git add src/types/db.ts src/styles/components.css
git add tests/sql/99_tests_pack5.sql tests/sql/99_tests_calendario.sql
git add tests/unit/calendario.test.ts
git add tests/e2e/pack5.mjs tests/e2e/fake-supabase.mjs
git add tests/e2e/pack3.mjs tests/e2e/bloque3.mjs
git add tests/e2e/mejoras3.mjs tests/e2e/mejoras4.mjs
git add package.json README.md docs/DECISIONES.md
git add INSTRUCCIONES-INSTALACION.md ENTREGA-PACK-4.md

git status

git commit -m "Pack 5: varios periodos por proyecto, eventos Otros de varios dias, Otros por defecto y menciones que llevan al comentario"

git push origin main

Start-Process "https://github.com/Metalplafer/metalplafer360/actions"
```

Espera el ✅ y entra en **https://metalplafer.github.io/metalplafer360/**
con **Ctrl+F5**.

> **El paso 1 antes del 3.** Si publicas el código con la migración sin
> ejecutar, el calendario pedirá una columna que no existe y se quedará
> en blanco.

### Paso 4 · Probarlo con las manos

| Mejora | Qué hacer | Qué tiene que pasar |
|---|---|---|
| 1 | Calendario → `+` en un día → Fabricación → un proyecto que YA tenga fechas → Guardar | Se **añade** un periodo; el que había sigue donde estaba |
| 1 | Mira el proyecto en el calendario | Dos pastillas, y los días de en medio **libres** |
| 1 | Pulsa una pastilla → cambia las fechas → Guardar | Cambia solo esa |
| 1 | Pulsa una pastilla → Quitar | Se va solo esa |
| 1 | Arrastra una pastilla a otro día | Se mueve solo ella, conservando lo que dura |
| 1 | Proyectos → ese proyecto → Planificación | Salen **los dos periodos**, cada uno con su lápiz |
| 1 | Intenta poner un periodo encima de otro de la misma fase | Lo rechaza diciendo con cuál choca |
| 2 | Calendario → Nuevo evento → Desde el viernes, Hasta el lunes | Una sola pastilla que cruza el fin de semana |
| 2 | Púlsalo → cambia el «Hasta» → Guardar | Cambia el mismo evento, no se duplica |
| 3 | Entra en el calendario | «Otros» ya viene marcado |
| 4 | Que alguien te mencione en un comentario de un proyecto → pulsa el aviso | Abre el proyecto, **baja hasta el comentario** y lo destaca |

---

## 3. Archivos

### Nuevos (4)

| Archivo | Qué es |
|---|---|
| `supabase/sql/74_pack5_tramos_eventos_menciones.sql` | La migración. **La ejecutas tú.** |
| `tests/sql/99_tests_pack5.sql` | 73 comprobaciones contra PostgreSQL. |
| `tests/e2e/pack5.mjs` | 44 comprobaciones en navegador. |
| `ENTREGA-PACK-4.md` | Las instrucciones del Pack 4, guardadas. |

### Modificados (21)

| Archivo | Qué cambia |
|---|---|
| `src/components/shared/PlanificarModal.tsx` | Añade un periodo en vez de sustituirlo; edita y quita uno. |
| `src/components/shared/CommentsPanel.tsx` | Baja hasta el comentario de la mención y lo destaca. |
| `src/components/shared/PlanLine.tsx` | Dice cuántos periodos tiene cada fase. |
| `src/pages/admin/CalendarPage.tsx` | Arrastra por tramo; el evento «Otros» con fecha final. |
| `src/pages/admin/ProjectDetail.tsx` | La lista de periodos de cada fase, con su lápiz. |
| `src/services/calendar.ts` | Las cuatro operaciones sobre un tramo. |
| `src/config/constants.ts` | «Otros» en lo que se ve al abrir el calendario. |
| `src/lib/avisos.ts` | El destino lleva el comentario; y las obras tienen destino. |
| `src/types/db.ts` | `ProjectSpan`, y las columnas nuevas de aviso y proyecto. |
| `src/styles/components.css` | La lista de periodos y el destacado del comentario. |
| `tests/sql/99_tests_calendario.sql` | `v_calendar_spans.id` pasa a ser el tramo. Apartado 10. |
| `tests/unit/calendario.test.ts` | El filtro de salida son tres categorías. Apartado 10. |
| `tests/e2e/fake-supabase.mjs` | El simulador aprende los tramos y lo demás. |
| `tests/e2e/pack3.mjs`, `bloque3.mjs`, `mejoras3.mjs`, `mejoras4.mjs` | Apartado 10. |
| `package.json` | `npm run test:pack5`. **Sin dependencias nuevas.** |
| `README.md`, `docs/DECISIONES.md`, este archivo | Documentación. |

---

## 4. CÓMO SE HAN MIGRADO LAS FECHAS, Y DÓNDE VIVE AHORA LA PLANIFICACIÓN

Esto es lo que me pediste que explicara, y es lo que más conviene que
tengas claro.

### La tabla nueva es la verdad

`project_spans`: **una fila por periodo**. Un proyecto puede tener
varios de fabricación y varios de montaje, con días sin trabajo entre
medias.

### Las columnas de siempre se quedan, como espejo

`fab_start`, `fab_end`, `mont_start`, `mont_end`, `fab_manual`,
`mont_manual`, `fab_note` y `mont_note` **no se han quitado**. Pasan a
ser **el sobre de los periodos**, que mantiene un disparador:

```
fab_start  = el inicio del primer periodo
fab_end    = el final del último
fab_manual = ¿hay algún periodo puesto a mano?
fab_note   = la observación del primero
```

**Por qué no las he quitado:** las leen la vista del trabajador, el
resumen de las obras, los informes y el orden de los proyectos por lo
que toca antes. Quitarlas obligaba a borrar y recrear vistas y a tocar
media docena de pantallas que funcionan bien. Lo decidiste tú cuando te
pregunté, y es la opción con menos riesgo.

**Lo que el espejo NO puede contar es el hueco.** Un proyecto con
fabricación del 7 al 9 y del 15 al 17 tiene `fab_start = 7` y
`fab_end = 17`. Por eso el calendario y la ficha del proyecto leen los
periodos, y a la vista del trabajador le he añadido dos columnas
—`fab_spans` y `mont_spans`— para que su pantalla pueda decir «2
periodos» en vez de dar a entender once días seguidos.

### Cómo se convirtieron tus fechas

Un `insert` por fase: cada proyecto con `fab_start` se queda con un
periodo de fabricación con esas mismas fechas, ese mismo «fijado a mano»
y esa misma observación. Lo mismo con el montaje. **No se pierde ni una
fecha ni una observación**, y la consulta 1 del paso 2 lo comprueba.

Es repetible: si ejecutas el archivo dos veces, los proyectos que ya
tienen periodos se saltan y no se duplica nada.

### Si escribes una fecha a mano en el editor SQL

Hay un segundo disparador que lo adopta, y hace falta por dos motivos de
verdad: **el restaurador de copias** —una copia guarda `projects` con
sus fechas pero no guarda `project_spans`— y el editor SQL de Supabase,
que el README dice expresamente que se puede usar.

La regla va en un solo sentido, para que no haya dos verdades:

- escribes una fecha y esa fase **no tiene periodos** → se crea uno;
- pones la fecha **en nulo** → se quitan los de esa fase;
- escribes una fecha y la fase **ya tiene periodos** → **no se toca
  nada**, y el espejo vuelve a ser el sobre de los periodos. Para
  cambiar un periodo está la pantalla.

### Lo que debes saber de las copias de seguridad

**Una copia de seguridad no guarda los periodos**, porque la copia
cubre un subconjunto de tablas —tampoco guarda `work_reports` ni
`calendar_notes`—. Al restaurar, las fechas de `projects` se adoptan y
vuelve **UN periodo por fase, del primer día al último**. Un proyecto
que tuviera dos periodos vuelve como uno solo que incluye el hueco.

No lo he cambiado porque **me dijiste que no tocara el sistema de
copias**. Si quieres que una copia conserve los periodos, es añadir
`project_spans` a la lista de tablas de la copia: dímelo y lo preparo
como un cambio aparte, con sus pruebas.

---

## 5. Qué cambia en tu Supabase, exactamente

**Se añade:**

- una tabla: `project_spans`, con sus tres índices y su RLS;
- una columna: `calendar_notes.end_day`, con su restricción y su índice;
- dos columnas: `notifications.comment_id` y `notifications.work_id`, con
  sus índices;
- dos columnas al final de la vista `worker_projects`: `fab_spans` y
  `mont_spans`;
- dos columnas al final de la vista `planned_spans`: `span_id` y `note`;
- funciones nuevas: `add_project_span`, `update_project_span`,
  `delete_project_span`, `move_project_span`, `poner_tramo_unico`,
  `sync_project_spans`, `notify_mention` y los dos disparadores.

**Se vuelve a declarar (mismo nombre, mismo significado):**

- `planned_spans`, que ahora lee los periodos;
- `v_calendar` (su `id` sigue siendo el proyecto) y `v_calendar_spans`
  (su `id` pasa a ser el periodo);
- `plan_project`, `move_project_phase`, `release_project_phase`,
  `set_phase_workers` y `set_phase_dates`, que **siguen siendo «un
  periodo por fase»**: era lo que hacían y es lo que siguen haciendo;
- `save_calendar_note`, con el parámetro de la fecha final;
- `post_comment`, que ahora manda el comentario en el aviso.

**No se toca nada más.** Ni una fila de datos fuera de la conversión de
las fechas, ni una migración anterior.

### Quién gana permiso, y nadie más

| Quién | Qué puede hacer ahora que antes no |
|---|---|
| Administración | Crear, editar, mover y quitar periodos |
| El trabajador asignado a un proyecto | **Ver** sus periodos. Nada más |
| Cualquier otro trabajador | **Nada** |
| Sin sesión | **Nada** |

`project_spans` **no concede borrado directo a nadie**, como el resto de
la casa: eliminar un periodo pasa siempre por `delete_project_span`, que
comprueba y anota.

---

## 6. La mejora 4 era peor de lo que parecía

Me pediste que la notificación de una mención llevara al comentario. Al
mirarlo encontré que **una mención en el comentario de un proyecto, de
un presupuesto, de un aviso o de una obra llegaba sin destino ninguno**:
el aviso no apuntaba a nada y no se podía ni pulsar. Solo los
comentarios de un parte llevaban destino.

Así que este pack arregla las dos cosas: el destino que faltaba y el
salto hasta el comentario.

**Una cosa que conviene que sepas:** a una obra **solo se puede
mencionar a administración**, porque una obra no tiene trabajadores
asignados. No es de este pack, es cómo está construido ese permiso.

---

## 7. Lo que NO he hecho, y por qué

- **No he ejecutado nada en tu Supabase.** Ni una consulta.
- **No he hecho commit, push ni despliegue.** Ni he tocado tu ordenador.
- **No he vuelto a ejecutar `40_importar_holded.sql`.**
- **No he añadido ninguna dependencia.**
- **No he tocado el sistema de copias de seguridad** (apartado 4).
- **No he retirado las columnas antiguas de planificación**, que es lo
  que decidiste.
- **No he tocado archivos ajenos a este pack.**
- **No he arreglado las tres comprobaciones que ya fallaban**
  (apartado 11).
- **No he arreglado `correo.descargaConApi`**, que sigue pendiente desde
  la entrega del correo: la línea `const conClave = Boolean(apiKey);` en
  `mail-inbound/index.ts`.
- **Sigue sin subir tu trabajo pendiente**: la migración
  `63_backup_fallos_visibles.sql`, el correo y las pruebas de la fase de
  visita técnica. Lo vimos el 14 de noviembre y sigue igual: la 63 está
  ejecutada en tu Supabase pero su archivo no está en el repositorio.

---

## 8. Las pruebas de este pack

Todo esto lo he ejecutado yo aquí, contra un PostgreSQL 16 de verdad y
un navegador de verdad. Lo que **no** he probado es tu Supabase ni tu
web publicada.

| Qué | Resultado |
|---|---|
| `npm run typecheck` | Limpio |
| `npm test` (unidad) | **202 de 202** |
| `npm run test:sql` (PostgreSQL 16 real) | **2106 de 2106** (73 nuevas del Pack 5) |
| `npm run test:pack5` (navegador) | **44 de 44** |
| Resto de baterías de navegador | **28 de 30 verdes**; `bloque3` 36 de 37 y `mejoras3` se corta. Las dos, por lo de siempre: apartado 11 |
| `npm run build` | Compila |

### Y ocho mutaciones, para saber si las pruebas sirven

Una prueba que pasa no demuestra nada si también pasaría con el código
roto. Rompí a propósito ocho reglas del pack, una a una, y comprobé que
alguna prueba lo cazaba. **Las ocho cazadas**, y los archivos
restaurados con su huella `sha256` comprobada:

| Qué rompí | Quién lo cazó |
|---|---|
| Quitar la guardia de solapes | `p5_solape` |
| Que el espejo tomara el primer final en vez del último | `p5_espejo` |
| Que la vista enseñara un solo periodo por fase | `p5_hueco` |
| Quitar la adopción de las fechas escritas a mano | `b5_proyectos` |
| Que la mención volviera a avisar sin el comentario | `p5_mencion` |
| Que el evento «Otros» ignorara la fecha de final | `p5_otros` |
| Que el comentario de la mención no se destacara | `pack5.mjs` |
| Quitar «Otros» de lo que se ve al abrir el calendario | `calendario.test.ts` y `pack5.mjs` |

### Tres cosas que encontraron las pruebas mientras lo hacía

1. **Derivé `v_calendar` de la definición equivocada.** La viva está en
   el archivo 53 y partí de la del 32, lo que silenciosamente deshacía un
   cambio del 53: que el material **de taller** —el que no tiene
   proyecto— salga en el calendario de administración. Lo cazó la prueba
   `mt_calendario`, que ya existía. Queda dicho porque es la clase de
   error que no avisa: la vista se crea igual de bien.
2. **Arrastrar una fase sin fechas dejó de hacer nada.** La función
   movía «el primer periodo de la fase», y si no había ninguno no había
   nada que mover. Antes lo creaba. Lo cazó `cal_estimar`.
3. **Pulsar dos avisos seguidos destacaba el comentario del primero.**
   El destacado no se soltaba al no encontrar el nuevo. Lo cazó la
   prueba de navegador de este pack.

---

## 9. Estado de cada cosa

| Qué | Estado |
|---|---|
| Las cuatro mejoras | **Implementado** |
| Pruebas contra PostgreSQL 16, navegador y unidad | **Probado en desarrollo** |
| La migración 74 en tu Supabase | **Pendiente de ejecutar** |
| Las pruebas a mano del paso 4 | **Pendiente de probar en tu ordenador** |
| El commit, el push y la publicación | **Pendiente de publicar** |
| Que la copia de seguridad conserve los periodos | **Opcional** (apartado 4) |
| Arreglar las tres comprobaciones antiguas | **Opcional** (apartado 11) |
| Subir la 63, el correo y las pruebas de la visita | **Pendiente, de antes** |

---

## 10. Las pruebas antiguas que he tocado, y por qué no es trampa

Cinco archivos de pruebas que ya existían cambian. En los cinco casos lo
que ha cambiado es **cuál es la verdad**, no cuánto se exige, y el
motivo está escrito dentro de cada archivo.

| Archivo | Qué exigía | Qué exige ahora |
|---|---|---|
| `tests/unit/calendario.test.ts` | Que al abrir el calendario hubiera **dos** categorías | **Tres**: es la mejora 3. Sigue exigiendo la lista exacta y en orden, y he añadido una comprobación más |
| `tests/e2e/mejoras3.mjs`, `mejoras4.mjs`, `bloque3.mjs` | Pulsaban «Otros» para encenderlo | Ya viene encendido, así que pulsarlo lo apagaría. Se quitan esos clics; lo que comprueban —que encender una categoría no apaga las demás— no cambia |
| `tests/sql/99_tests_calendario.sql` | Preguntaba por `v_calendar_spans.id` esperando el **proyecto** | Pregunta por `project_id`, que es lo que quería saber. `id` es ahora el **periodo**, y he añadido una prueba que lo fija |
| `tests/e2e/pack3.mjs` | Pulsaba el botón «Guardar» de la ventana de planificar | Ese botón dice «Añadir el tramo» al crear. Se pulsa por su papel —el botón principal— y no por su texto |

Si alguno de estos cambios no te convence, dímelo y lo revisamos.

---

## 11. Las tres comprobaciones que fallan y no son de este pack

```
bloque3  ✗ El trabajador ve en su calendario el proyecto que tiene asignado
mejoras3 ✗ Y en la rejilla están la nota Y los proyectos a la vez
mejoras3 ✗ Un proyecto con dos fases da DOS barras, una por fase
mejoras3   (y después se corta con un tiempo de espera agotado, buscando
            la barra de montaje de PROY-2026-001)
```

**Lo he demostrado, no supuesto:** he ejecutado esas dos baterías contra
**el RAR que me mandaste el 1 de diciembre, sin tocar**, y fallan
exactamente igual. No son del Pack 5.

Son las herederas de las de `bloque3`/`bloque4` que ya te expliqué en el
Pack 4: las pruebas eligen un día de la rejilla con aritmética de fechas
y, según el día en que se ejecuten, ese día cae fuera del mes que el
calendario está pintando. Cambian de sitio con el calendario real, y por
eso ahora fallan unas distintas de las de noviembre.

**El arreglo**, si lo autorizas, es el mismo que te propuse entonces:
elegir el día como «el lunes de la primera semana de la rejilla + 14
días», que siempre cae dentro. **No lo he aplicado**: es tocar pruebas
que no son de este pack.

---

## 12. Si algo va mal

| Qué ves | Qué pasa | Qué hacer |
|---|---|---|
| El calendario sale en blanco | La migración 74 no se ha ejecutado | Paso 1 |
| Un proyecto perdió sus fechas | La conversión no llegó a ese proyecto | Consulta 1 del paso 2, y pásame el resultado |
| «Ese proyecto ya tiene fabricación del… » | Estás poniendo un periodo encima de otro | Cambia las fechas, o edita el que ya existe |
| Dos periodos salen como un solo bloque | El navegador tiene el código viejo | **Ctrl+F5** |
| «Otros» no viene marcado | Lo mismo | **Ctrl+F5** |
| El aviso de una mención no baja al comentario | Es un aviso de ANTES del pack: no lleva el comentario dentro | Los nuevos sí. Los viejos abren el elemento, como hasta ahora |
| Después de restaurar una copia, un proyecto tiene un solo periodo | Es lo esperado | Apartado 4, último punto |

Nada de esto deja datos a medias: la migración no borra ninguna fila
existente, así que volver atrás es ejecutar el 74 otra vez cuando toque.
