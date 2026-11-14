import { supabase, unwrap } from '@/lib/supabase';
import { STORAGE_BUCKET } from '@/config/env';
import { makeZip } from '@/lib/export/zip';
import { safeFileName } from '@/lib/download';
import type { DocCategory, DocScope } from '@/types/db';

/**
 * PACK 4 · MEJORA 4 · LA PAPELERA DE ARCHIVOS, DE UNA VEZ.
 *
 * La papelera no es un sitio aparte: es «documents» con «deleted_at»
 * puesto. Hasta ahora se vaciaba archivo por archivo, desde la ficha,
 * el proyecto o el parte donde estaba cada uno, lo que en la práctica
 * significaba que no se vaciaba nunca y el espacio no bajaba.
 */

/** Una línea de la papelera, tal como la devuelve «trashed_documents». */
export interface TrashedDocument {
  id: string;
  file_name: string;
  storage_path: string;
  size_bytes: number;
  category: DocCategory;
  scope: DocScope;
  deleted_at: string;
  deleted_by: string | null;
  deleted_by_name: string;
  /** De dónde venía, en palabras: «Proyecto PROY-2026-012». */
  de: string;
}

/**
 * Lo que hay en la papelera, lo más reciente primero.
 *
 * La vista aplica los permisos de quien pregunta, así que no hay nada
 * que filtrar aquí: a quien no sea administración le llega vacío.
 */
export async function listTrash() {
  return unwrap(
    await supabase.from('trashed_documents').select('*')
      .order('deleted_at', { ascending: false }),
  ) as unknown as TrashedDocument[];
}

/**
 * VACIAR: del todo y sin vuelta atrás.
 *
 * Dos pasos, y el orden importa:
 *
 *   1. la base de datos borra las FILAS y devuelve sus rutas. Es ella
 *      quien decide qué entra: la función «purge_trashed_documents»
 *      solo mira lo que tiene «deleted_at» puesto, así que desde aquí
 *      no hay manera de alcanzar un archivo vivo ni pasándole su
 *      identificador a mano;
 *   2. con esas rutas —y solo con esas— se retiran los archivos del
 *      almacén, de cien en cien.
 *
 * NO EXISTE EN NINGÚN SITIO UN «BORRA TODO EL CONTENEDOR», que es lo
 * que se pidió expresamente que no existiera. Si el segundo paso
 * fallara a medias, lo peor que queda es un archivo sin ficha ocupando
 * espacio; nunca al revés, que sería una ficha apuntando a un archivo
 * que ya no está.
 */
export async function purgeTrash(ids?: string[]) {
  const rutas = unwrap(
    await supabase.rpc('purge_trashed_documents', { p_ids: ids ?? null }),
  ) as unknown as string[] | null;

  const lista = rutas ?? [];
  for (let i = 0; i < lista.length; i += 100) {
    await supabase.storage.from(STORAGE_BUCKET).remove(lista.slice(i, i + 100));
  }
  return lista.length;
}

/**
 * DESCARGAR LA PAPELERA ENTERA EN UN ZIP, ANTES DE VACIARLA.
 *
 * SIN NINGUNA DEPENDENCIA NUEVA. La casa ya escribe ZIP desde la fase
 * de las copias de seguridad («src/lib/export/zip.ts»), sin comprimir y
 * sin librerías, y ese mismo escritor vale aquí. Se miró si hacía falta
 * añadir una: no hace falta, y se había pedido no añadir dependencias
 * que no hicieran falta.
 *
 * LOS NOMBRES DENTRO DEL ZIP llevan delante de dónde venía cada
 * archivo: «Proyecto PROY-2026-012/plano.pdf». Sin eso, una papelera
 * con treinta fotos sería treinta «foto.jpg» sin saber de qué obra.
 *
 * SE DESCARGA DE DIEZ EN DIEZ: pedir doscientos enlaces firmados a la
 * vez es la manera de que el navegador empiece a cancelar peticiones.
 *
 * LO QUE NO SE PUEDA DESCARGAR NO DETIENE EL RESTO: se apunta en un
 * «LEEME.txt» dentro del propio ZIP. Un archivo que falla no puede
 * dejar a los otros ciento noventa y nueve sin bajar.
 */
export async function downloadTrashZip(
  docs: TrashedDocument[],
  onProgress?: (hechos: number, total: number) => void,
) {
  const entradas: { name: string; data: Uint8Array }[] = [];
  const fallos: string[] = [];
  const usados = new Set<string>();

  for (let i = 0; i < docs.length; i += 10) {
    const lote = docs.slice(i, i + 10);
    const { data: firmados } = await supabase.storage.from(STORAGE_BUCKET)
      .createSignedUrls(lote.map((d) => d.storage_path), 3600);
    const porRuta = new Map((firmados ?? []).map((r) => [r.path ?? '', r.signedUrl]));

    await Promise.all(lote.map(async (d) => {
      const url = porRuta.get(d.storage_path);
      if (!url) { fallos.push(`${d.de} · ${d.file_name}`); return; }
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        const bytes = new Uint8Array(await res.arrayBuffer());

        // Dos archivos pueden llamarse igual y venir de sitios
        // distintos; y dos del mismo sitio, también. Se numeran para
        // que ninguno pise a otro dentro del ZIP.
        let nombre = `${safeFileName(d.de)}/${safeFileName(d.file_name)}`;
        let n = 2;
        while (usados.has(nombre)) {
          nombre = `${safeFileName(d.de)}/${n}-${safeFileName(d.file_name)}`;
          n += 1;
        }
        usados.add(nombre);
        entradas.push({ name: nombre, data: bytes });
      } catch {
        fallos.push(`${d.de} · ${d.file_name}`);
      }
    }));

    onProgress?.(Math.min(i + 10, docs.length), docs.length);
  }

  const resumen = [
    'METALPLAFER360 · copia de la papelera de archivos',
    `Generada el ${new Date().toLocaleString('es-ES')}`,
    `Archivos incluidos: ${entradas.length} de ${docs.length}`,
    '',
    fallos.length
      ? `NO SE HAN PODIDO DESCARGAR ${fallos.length}:\n${fallos.map((f) => `  · ${f}`).join('\n')}`
      : 'Se han descargado todos.',
    '',
    'Esta copia NO vacía la papelera: lo que hay dentro sigue en la aplicación',
    'hasta que se vacíe expresamente desde Configuración.',
  ].join('\n');
  entradas.push({ name: 'LEEME.txt', data: new TextEncoder().encode(resumen) });

  return {
    bytes: makeZip(entradas),
    incluidos: entradas.length - 1,
    fallos: fallos.length,
    fileName: `metalplafer360-papelera-${new Date().toISOString().slice(0, 10)}.zip`,
  };
}
