# PACK 4 · Peticiones de material, filtros, actividad y papelera

Cuatro mejoras. Esto es todo lo que tienes que hacer tú, en orden.

> **Antes de nada, cuatro cosas que tienes que saber:**
>
> 1. **No he ejecutado nada en tu Supabase, ni he publicado en GitHub, ni
>    he hecho commit ni push.** La migración es un archivo para que la
>    ejecutes tú.
> 2. **He trabajado sobre tu ZIP del 5 de noviembre MÁS mi entrega del
>    Pack 3.** Tu ZIP no llevaba el Pack 3 —era la base *para* el Pack 3—,
>    así que si no has aplicado el Pack 3 todavía, aplícalo antes: la
>    migración de este pack es la **73** y da por hecha la **72**.
> 3. **No he añadido ninguna dependencia nueva**, aunque habíamos
>    acordado añadir JSZip. Al ir a hacerlo encontré que la aplicación ya
>    escribe ZIP por su cuenta. Apartado 4.
> 4. **Hay dos baterías de pruebas que fallan y no son de este pack.**
>    Apartado 9, con la demostración de que fallaban antes.
>
> Las instrucciones del Pack 3 se han guardado en `ENTREGA-PACK-3.md`.

---

## 1. Lo que cambia, y dónde

| Mejora | Dónde se resuelve | Migración |
|---|---|---|
| 1 · Adjuntos en las peticiones de material | 1 columna + 4 reglas de permisos + 1 panel | 73 |
| 1b · Pedir material desde un parte sin proyecto | **una regla que se quita** | 73 |
| 2 · Los filtros no se pierden al volver atrás | **solo navegador**, ni una línea de SQL | — |
| 3 · «Última actividad» dice la verdad | 2 columnas más en una vista | 73 |
| 4 · Descargar y vaciar la papelera | 1 vista + 1 función | 73 |

**Una sola migración, la 73.** No borra ni modifica ni un dato que ya
exista. No crea ninguna tabla. No desactiva ninguna política.

**Cada bloque se puede probar por separado**, como pediste: los tres
bloques de la migración no se llaman entre sí y no comparten ni una
tabla. Si uno diera guerra, los otros dos siguen funcionando.

---

## 2. Archivos

### Nuevos

| Archivo | Qué es |
|---|---|
| `supabase/sql/73_pack4_peticiones_actividad_papelera.sql` | La migración. **La ejecutas tú.** |
| `src/hooks/useFiltros.ts` | Mejora 2: los filtros en la dirección, con memoria. |
| `src/services/papelera.ts` | Mejora 4: listar, descargar en ZIP y vaciar. |
| `src/components/shared/AdjuntosPeticionModal.tsx` | Mejora 1: adjuntar a la petición recién enviada. |
| `tests/sql/99_tests_pack4.sql` | 55 comprobaciones contra PostgreSQL. |
| `tests/e2e/pack4.mjs` | 38 comprobaciones en navegador. |
| `ENTREGA-PACK-3.md` | Las instrucciones del Pack 3, guardadas. |

### Modificados

| Archivo | Qué cambia |
|---|---|
| `src/types/db.ts` | El octavo dueño de un documento y las dos columnas de actividad. |
| `src/services/documents.ts` | El dueño `materialRequestId` y su carpeta `peticiones/`. |
| `src/services/settings.ts` | Lee las dos columnas nuevas de la vista. |
| `src/components/shared/MaterialNeedButton.tsx` | Botón «Mandar y adjuntar». |
| `src/pages/worker/ReportDetail.tsx` | Lo mismo desde un parte; ya no exige proyecto. |
| `src/pages/admin/MaterialsList.tsx` | Los archivos de cada petición, plegados. |
| `src/pages/admin/ProjectsList.tsx` | Filtros en la dirección. |
| `src/pages/admin/FichasList.tsx` | Filtros en la dirección (ya leía `?tipo=`; ahora también escribe). |
| `src/pages/admin/WorksList.tsx` | Filtros en la dirección. |
| `src/pages/admin/ClientsList.tsx` | Filtros en la dirección. |
| `src/pages/admin/WorkersPage.tsx` | «Última actividad» con su resumen. |
| `src/pages/admin/SettingsPage.tsx` | El panel de la papelera. |
| `src/styles/components.css` | Una clase para el resumen de la actividad. |
| `tests/sql/99_tests_ultima_conexion.sql` | La vista pasa de 4 columnas a 6. Apartado 8. |
| `tests/e2e/fake-supabase.mjs` | El simulador aprende lo nuevo. |
| `package.json` | `npm run test:pack4`. **Sin dependencias nuevas.** |
| `README.md`, `docs/DECISIONES.md`, este archivo | Documentación. |

---

## 3. Qué tienes que hacer, en orden

### Paso 1 · Ejecutar la migración en Supabase

1. Entra en tu proyecto de Supabase → **SQL Editor** → **New query**.
2. Pega **el archivo entero**
   `supabase/sql/73_pack4_peticiones_actividad_papelera.sql`.
3. **Run.**

Se puede ejecutar varias veces sin hacer daño. Tarda un segundo.

> **Si da error en el bloque B**, mira primero si llegaste a ejecutar el
> archivo `62_ultima_actividad.sql`. Es muy probable que no, y es justo
> la causa más probable de que «Última actividad» enseñe «Sin actividad»
> en todas las filas. La primera consulta del apartado 5 te lo dice.

### Paso 2 · Comprobar que entró

Pega esto en el mismo editor. El archivo 73 lleva seis consultas de
comprobación comentadas al final; estas son las tres que más importan:

```sql
-- 1) El octavo dueño existe y la restricción lo cuenta
select pg_get_constraintdef(oid) from pg_constraint
 where conname = 'documents_one_owner';
-- Tiene que nombrar «material_request_id».

-- 2) La regla del proyecto ya no está
select prosrc not like '%raise exception ''Este parte%' as regla_quitada
  from pg_proc where proname = 'submit_material_request_report';
-- Tiene que devolver «t».

-- 3) La vista de actividad tiene seis columnas, en orden
select string_agg(column_name, ', ' order by ordinal_position)
  from information_schema.columns
 where table_schema = 'public' and table_name = 'user_last_sign_in';
-- user_id, last_sign_in_at, account_created_at, last_activity_at,
-- last_action_at, last_action_label
```

### Paso 3 · Subir el código

Nuestro procedimiento de siempre: directo sobre `main`, sin ramas ni
pull requests.

```powershell
cd C:\ruta\a\metalplafer360

git checkout main
git pull

git add supabase/sql/73_pack4_peticiones_actividad_papelera.sql
git add src/hooks/useFiltros.ts
git add src/services/papelera.ts
git add src/components/shared/AdjuntosPeticionModal.tsx
git add src/components/shared/MaterialNeedButton.tsx
git add src/services/documents.ts src/services/settings.ts src/types/db.ts
git add src/pages/worker/ReportDetail.tsx
git add src/pages/admin/MaterialsList.tsx src/pages/admin/ProjectsList.tsx
git add src/pages/admin/FichasList.tsx src/pages/admin/WorksList.tsx
git add src/pages/admin/ClientsList.tsx src/pages/admin/WorkersPage.tsx
git add src/pages/admin/SettingsPage.tsx src/styles/components.css
git add tests/sql/99_tests_pack4.sql tests/sql/99_tests_ultima_conexion.sql
git add tests/e2e/pack4.mjs tests/e2e/fake-supabase.mjs
git add package.json README.md docs/DECISIONES.md
git add INSTRUCCIONES-INSTALACION.md ENTREGA-PACK-3.md

git commit -m "Pack 4: adjuntos en peticiones de material, filtros que se conservan, ultima actividad real y papelera"

git push origin main
```

GitHub Actions publica solo. Mira la pestaña **Actions** hasta el ✅ y
entra en <https://metalplafer.github.io/metalplafer360/>.

> **Haz el paso 1 antes que el paso 3.** Si publicas el código con la
> migración sin ejecutar, la pantalla de Configuración pedirá una vista
> que todavía no existe y el panel de la papelera dará error.

### Paso 4 · Probarlo con las manos

| Mejora | Qué hacer | Qué tiene que pasar |
|---|---|---|
| 1 | Material → Avisos del taller → «Archivos» en una petición | Se despliega el panel y deja subir |
| 1 | Desde el móvil: Solicitar material → «Mandar y adjuntar» | Manda y abre el panel |
| 1b | Un parte **sin proyecto** → «Falta material» → Enviar | Entra sin error y sale en Avisos del taller |
| 2 | Proyectos → filtra por fase y escribe en el buscador → abre uno → «← Proyectos» | Vuelve con los filtros puestos |
| 2 | Y pulsa otra vez el chip de la fase para quitarlo | Se quita de verdad y se ven todos |
| 3 | Configuración → Trabajadores | Ya no pone «Sin actividad» a quien ha hecho algo, y dice qué hizo |
| 4 | Configuración → Almacenamiento → «Ver qué hay» | Sale la lista con de dónde venía cada archivo |
| 4 | «Descargar todo en un ZIP» y **luego** «Vaciar la papelera» | Baja el ZIP; al vaciar, el espacio ocupado baja |

---

## 4. Lo de JSZip: no hizo falta

Te pregunté si añadía JSZip para el ZIP de la papelera y dijiste que sí.
Al ir a añadirlo miré qué hay en el proyecto, y la aplicación **ya
escribe ZIP**: `src/lib/export/zip.ts`, el mismo escritor que usan las
copias de seguridad y la exportación a Excel. Sin comprimir y sin
librerías, a propósito, para que los archivos se abran dentro de diez
años sin depender de nada.

Así que no he añadido la dependencia, porque tu instrucción permanente
es no añadir las que no hagan falta y esta no hace falta. Si aun así
prefieres JSZip, dímelo y lo cambio: son unas quince líneas.

**Un límite que debes conocer:** ese escritor no usa ZIP64, así que el
ZIP de la papelera no puede pasar de 4 GB en total. Con papeleras
normales no lo vas a rozar; si algún día la tuya fuera mayor, vacíala en
dos veces o dímelo y le pongo ZIP64.

---

## 5. Si «Última actividad» sigue vacía después de esto

Lo más probable es que el archivo `62_ultima_actividad.sql` no llegara a
ejecutarse nunca en tu Supabase. Compruébalo:

```sql
select count(*) as existe_la_tabla
  from information_schema.tables
 where table_schema = 'public' and table_name = 'user_activity';
```

- **Devuelve 0** → ejecuta primero `supabase/sql/62_ultima_actividad.sql`
  y después el 73. Ahí estaba el fallo.
- **Devuelve 1** → la tabla existe. Mira qué ve la pantalla:

```sql
select user_id, last_activity_at, last_action_at, last_action_label
  from public.user_last_sign_in
 order by last_action_at desc nulls last;
```

Si `last_action_at` sale con fecha y la pantalla sigue diciendo «Sin
actividad», entonces el que no se ha actualizado es el código: repite el
paso 3 y recarga con **Ctrl+F5**.

---

## 6. Qué cambia en tu Supabase, exactamente

**Se añade:**

- una columna: `documents.material_request_id`, con su índice;
- una función nueva: `owns_material_request(uuid)`;
- una vista nueva: `trashed_documents`;
- una función nueva: `purge_trashed_documents(uuid[])`;
- dos columnas al final de la vista `user_last_sign_in`.

**Se vuelve a declarar (mismo nombre, una rama más cada una):**

- la restricción `documents_one_owner`, ahora con ocho dueños;
- las funciones `storage_can_read` y `storage_can_upload`;
- las políticas `documents_select` y `documents_insert`;
- la función `submit_material_request_report`, con **una regla menos**.

**No se toca nada más.** Ni una fila de datos, ni una migración
anterior, ni los permisos de nadie más allá de lo que dice la tabla de
abajo.

### Quién gana permiso, y nadie más

| Quién | Qué puede hacer ahora que antes no |
|---|---|
| El trabajador que **escribió** una petición | Ver y subir archivos de **esa** petición |
| Administración | Lo mismo, como en todo lo demás |
| Cualquier otro trabajador | **Nada.** Ni ve ni sube a peticiones ajenas |
| Sin sesión | **Nada** |

Las carpetas `mail/` e `internas/` siguen cerradas al trabajador: añadir
una rama al `case` de `storage_can_read` no podía abrirlas, y hay una
prueba que lo deja fijado para que siga siendo así.

---

## 7. Lo que NO he hecho, y por qué

- **No he ejecutado nada en tu Supabase.** Ni una consulta.
- **No he hecho commit, push ni despliegue.** Ni he tocado tu ordenador.
- **No he vuelto a ejecutar `40_importar_holded.sql`.**
- **No he añadido ninguna dependencia** (apartado 4).
- **No he añadido almacenamiento persistente.** El recuerdo de los
  filtros vive en memoria y muere con la pestaña.
- **No he creado ninguna operación que vacíe un contenedor del almacén.**
  Vaciar la papelera borra filas con `deleted_at` puesto y retira del
  almacén **solo esas rutas**, una por una.
- **No he tocado archivos ajenos a este pack.**
- **No he arreglado `bloque3`/`bloque4`** (apartado 9): fallan desde
  antes y arreglarlos no es de este pack. Te digo cuál es el arreglo por
  si lo quieres.
- **No he arreglado `correo.descargaConApi`**, que sigue pendiente desde
  la entrega del correo: es la línea `const conClave = Boolean(apiKey);`
  en `mail-inbound/index.ts`. Sigue fuera de este pack y sin
  autorización.

---

## 8. Una prueba antigua que ha cambiado, y por qué no es trampa

`tests/sql/99_tests_ultima_conexion.sql` exigía que la vista
`user_last_sign_in` tuviera **exactamente cuatro columnas, en orden**.
Este pack le añade dos al final, así que esa prueba fallaba.

**No la he relajado.** Sigue exigiendo la lista exacta y en orden —ahora
de seis—, y le he **añadido** una comprobación más: que las cuatro de
siempre siguen primeras y con el mismo nombre, que es lo que rompería a
quien ya consultaba esa vista. El motivo está escrito dentro del propio
archivo, igual que se hizo cuando el archivo 62 la llevó de tres a
cuatro.

Si el cambio no te convence, dímelo y la dejo como estaba: entonces la
vista no puede crecer y la mejora 3 habría que resolverla de otra forma.

---

## 9. Las dos pruebas que fallan y no son de este pack

`npm run test:bloque3` y `npm run test:bloque4` fallan:

```
✗ El proyecto avisa de que esa fase está fijada a mano
✗ La obra aparece en el calendario como un elemento más
```

**Lo he demostrado, no supuesto:** he ejecutado esas dos baterías contra
**el ZIP que me mandaste el 5 de noviembre, sin tocar**, y fallan
exactamente igual, con el mismo texto. No son del Pack 3 ni del Pack 4.

**La causa.** Las dos pruebas eligen «el primer lunes del mes que viene»
y luego buscan esa casilla en la rejilla del mes **actual**, que tiene 42
casillas. Según el día en que se ejecuten, ese lunes cae en el índice 42:
una casilla fuera. La prueba se salta en silencio el bloque de arrastrar
—`if (destinoIdx >= 0 && destinoIdx < 42)`— y la comprobación de después
falla porque el arrastre nunca llegó a hacerse.

**El arreglo**, si lo autorizas, son dos líneas por archivo: elegir el
día como `mondayOf(startOfMonth(HOY)) + 14 días`, que siempre cae en el
índice 14 y siempre está dentro. **No lo he aplicado**: es tocar pruebas
que no son de este pack, y eso no se hace sin que lo digas.

---

## 10. Las pruebas de este pack

Todo esto lo he ejecutado yo aquí, contra un PostgreSQL 16 de verdad y
un navegador de verdad. Lo que **no** he podido probar es tu Supabase ni
tu publicación, y eso lo tienes que mirar tú.

| Qué | Resultado |
|---|---|
| `npm run typecheck` | Limpio |
| `npm test` (unidad) | **201 de 201** |
| `npm run test:sql` (PostgreSQL 16 real) | **2032 de 2032** (56 más que antes del pack) |
| `npm run test:pack4` (navegador) | **38 de 38** |
| Resto de baterías de navegador | **26 de 28 verdes** (las dos de siempre, apartado 9) |
| `npm run build` | Compila |

### Y cinco mutaciones, para saber si las pruebas sirven

Una prueba que pasa no demuestra nada si también pasaría con el código
roto. Rompí a propósito cinco reglas del pack, una a una, y comprobé que
alguna prueba lo cazaba. **Las cinco cazadas**, y los archivos
restaurados con la huella `sha256` comprobada:

| Qué rompí | Quién lo cazó |
|---|---|
| Quitar la carpeta `peticiones/` de `storage_can_read` | `p4_almacen` |
| Quitar `deleted_at is not null` al vaciar la papelera | `p4_papelera` · «Y EL ARCHIVO VIVO SIGUE AHÍ» |
| Quitar `assert_admin()` de vaciar la papelera | `p4_papelera_permisos` |
| Que la actividad mirara solo la navegación | `p4_actividad` |
| Que los filtros dejaran de recordarse | `pack4.mjs` · «Al volver con ← Proyectos» |

### Dos fallos que encontraron las pruebas mientras lo hacía

1. **El mecanismo de filtros no dejaba quitar el último filtro.** Al
   quitarlo, la dirección se quedaba vacía, se volvía a mirar el
   recuerdo y se reponía lo que se acababa de quitar. Lo cazó la prueba
   de navegador, no una lectura del código.
2. **Abrir el panel de adjuntos automáticamente tapaba la pantalla.**
   Dos baterías que ya existían empezaron a fallar porque la ventana se
   ponía delante de alguien que ya había terminado. Por eso ahora hay
   dos botones y lo decide quien escribe la petición.

Los dos están corregidos y los dos tienen una comprobación que los
vigila.

---

## 11. Si algo va mal

| Qué ves | Qué pasa | Qué hacer |
|---|---|---|
| «Sin actividad» en todas las filas | Falta el archivo 62 | Apartado 5 |
| El panel de la papelera da error | La migración 73 no se ha ejecutado | Paso 1 |
| «No tienes permisos» al vaciar | No eres administración | Entra con tu cuenta |
| El ZIP baja con menos archivos de los que esperabas | Alguno no se pudo leer | Mira el `LEEME.txt` dentro del ZIP: dice cuáles y por qué |
| Los filtros no se conservan | El navegador tiene el código viejo | **Ctrl+F5** |
| «Este parte todavía no tiene proyecto» | La migración 73 no se ha ejecutado | Paso 1 |

Nada de esto deja datos a medias: la migración no borra ni modifica
ninguna fila existente.
