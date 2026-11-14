import { supabase, unwrap } from '@/lib/supabase';
import { STORAGE_BUCKET } from '@/config/env';
import { categoryFor, safeStorageName, validateFileSize } from '@/lib/files';
import type { DocScope, DocumentRow, RelatedDocument, WorkDocument } from '@/types/db';

const SELECT = '*, uploader:profiles!documents_uploaded_by_fkey(full_name)';

/**
 * Los documentos cuelgan de una ficha, de un proyecto, de una orden o de
 * un parte de trabajo. Siempre de uno solo: la base de datos lo impone.
 */
export type DocOwner =
  { fichaId: string } | { projectId: string } | { orderId: string } | { reportId: string }
  | { workId: string }
  /**
   * MEJORA 6 · Los adjuntos de un correo son archivos normales, con su
   * categoría, su papelera y sus permisos. Por eso la bandeja usa EL
   * MISMO panel de documentos que los presupuestos: un dueño más, no un
   * segundo sistema de archivos.
   */
  | { mailRequestId: string }
  /**
   * PACK 2 · MEJORA 5 · Los adjuntos de una tarjeta de Gestiones
   * internas. Un dueño más, igual que el correo: no hay un segundo
   * sistema de archivos ni un «bucket» nuevo.
   */
  | { internalTaskId: string }
  /**
   * PACK 4 · MEJORA 1 · Los adjuntos de una petición de material: la
   * foto del perfil doblado, el albarán, la etiqueta del proveedor.
   * Octavo dueño, mismo sistema de archivos. La carpeta «peticiones/»
   * SÍ la conoce «storage_can_read» desde el archivo 73, y la abre solo
   * a quien escribió la petición y a administración.
   */
  | { materialRequestId: string };

function ownerColumn(owner: DocOwner) {
  if ('fichaId' in owner) return { column: 'ficha_id', id: owner.fichaId, folder: `fichas/${owner.fichaId}` };
  if ('projectId' in owner) return { column: 'project_id', id: owner.projectId, folder: `projects/${owner.projectId}` };
  if ('reportId' in owner) return { column: 'report_id', id: owner.reportId, folder: `reports/${owner.reportId}` };
  // FASE 3.5 · La obra tiene documentación propia, en su propia carpeta.
  if ('workId' in owner) return { column: 'work_id', id: owner.workId, folder: `works/${owner.workId}` };
  // MEJORA 6 · La carpeta «mail/» es la que la función de permisos del
  // almacén NO reconoce, así que solo administración lee lo que hay
  // dentro. Se comprobó leyendo «storage_can_read»: cae en «else false».
  if ('mailRequestId' in owner) {
    return { column: 'mail_request_id', id: owner.mailRequestId, folder: `mail/${owner.mailRequestId}` };
  }
  // PACK 2 · MEJORA 5 · «internas/» tampoco la conoce
  // «storage_can_read», así que cae en «else false» y solo
  // administración lee lo que hay dentro. Se comprobó leyendo la
  // función; no se ha modificado.
  if ('internalTaskId' in owner) {
    return {
      column: 'internal_task_id', id: owner.internalTaskId,
      folder: `internas/${owner.internalTaskId}`,
    };
  }
  // PACK 4 · MEJORA 1 · «peticiones/<id>/…». El segundo trozo de la
  // ruta es el identificador de la petición, que es justo lo que mira
  // «storage_can_read» para decidir quién entra.
  if ('materialRequestId' in owner) {
    return {
      column: 'material_request_id', id: owner.materialRequestId,
      folder: `peticiones/${owner.materialRequestId}`,
    };
  }
  return { column: 'order_id', id: owner.orderId, folder: `orders/${owner.orderId}` };
}

export function ownerKey(owner: DocOwner) {
  const { column, id } = ownerColumn(owner);
  return `${column}:${id}`;
}

export async function listDocuments(owner: DocOwner, only?: DocumentRow['category'][]) {
  const { column, id } = ownerColumn(owner);
  let q = supabase.from('documents').select(SELECT)
    .eq(column, id).is('deleted_at', null)
    .order('created_at', { ascending: false });
  if (only?.length) q = q.in('category', only);
  return unwrap(await q) as DocumentRow[];
}

/** Lo que está en la papelera de esta ficha, proyecto u orden. */
export async function listTrashed(owner: DocOwner) {
  const { column, id } = ownerColumn(owner);
  return unwrap(
    await supabase.from('documents').select(SELECT)
      .eq(column, id).not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false }),
  ) as DocumentRow[];
}

/**
 * Sube un archivo y lo registra. Si el registro falla, se borra el
 * archivo para no dejar basura en el almacenamiento.
 */
export async function uploadDocument(
  owner: DocOwner,
  file: File,
  opts: { userId: string; maxMb: number; category?: DocumentRow['category']; scope?: DocScope },
) {
  const sizeError = validateFileSize(file, opts.maxMb);
  if (sizeError) throw new Error(sizeError);

  const { column, id, folder } = ownerColumn(owner);
  const path = `${folder}/${safeStorageName(file.name)}`;
  const contentType = file.type || 'application/octet-stream';

  const upload = await supabase.storage.from(STORAGE_BUCKET)
    .upload(path, file, { contentType, upsert: false });
  if (upload.error) throw upload.error;

  const { data, error } = await supabase.from('documents').insert({
    [column]: id,
    bucket: STORAGE_BUCKET,
    storage_path: path,
    file_name: file.name,
    mime_type: contentType,
    size_bytes: file.size,
    category: opts.category ?? categoryFor(contentType, file.name),
    // Técnica si no se dice otra cosa: lo que sube un trabajador es
    // siempre técnico, y la base de datos no le deja poner otra cosa.
    scope: opts.scope ?? 'tecnica',
    uploaded_by: opts.userId,
  }).select(SELECT).single();

  if (error) {
    await supabase.storage.from(STORAGE_BUCKET).remove([path]).catch(() => undefined);
    throw error;
  }
  return data as DocumentRow;
}

/** Enlace temporal (1 hora) para ver o descargar un archivo privado. */
export async function signedUrl(path: string, downloadAs?: string) {
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET)
    .createSignedUrl(path, 3600, downloadAs ? { download: downloadAs } : undefined);
  if (error) throw error;
  return data.signedUrl;
}

/** Miniaturas de varias fotos de una vez. */
export async function signedUrls(paths: string[]) {
  if (!paths.length) return {};
  const { data } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrls(paths, 3600);
  const map: Record<string, string> = {};
  data?.forEach((r) => { if (r.signedUrl && r.path) map[r.path] = r.signedUrl; });
  return map;
}

export async function trashDocument(id: string) {
  unwrap(await supabase.rpc('trash_document', { p_doc: id }));
}

export async function restoreDocument(id: string) {
  unwrap(await supabase.rpc('restore_document', { p_doc: id }));
}

/**
 * Mover un documento de categoría SIN descargarlo ni volver a subirlo.
 * El archivo no se toca: solo cambia quién puede verlo.
 */
export async function moveDocumentScope(id: string, scope: DocScope) {
  return unwrap(await supabase.rpc('move_document_scope', {
    p_doc: id, p_scope: scope,
  })) as unknown as DocumentRow;
}

/**
 * FASE 3.5 · LOS ARCHIVOS QUE SE VEN DESDE UNA OBRA.
 *
 * Los suyos Y los de sus proyectos, SIN DUPLICAR NINGUNO: el archivo
 * sigue estando una sola vez en el almacén y en la tabla. La vista los
 * junta y dice de qué proyecto viene cada uno.
 */
export async function listWorkDocuments(workId: string) {
  return unwrap(
    await supabase.from('work_documents').select('*')
      .eq('work_id', workId).is('deleted_at', null)
      .order('created_at', { ascending: false }),
  ) as WorkDocument[];
}

/**
 * MEJORA 1 y 2 · LOS ARCHIVOS QUE SE HEREDAN.
 *
 * Lo que este proyecto o esta ficha VE sin ser suyo: los archivos del
 * presupuesto del que nació el proyecto y los de las visitas técnicas
 * vinculadas. Ni uno se copia: la vista «related_documents» los mira
 * donde están y dice de dónde vienen.
 *
 * La vista se ejecuta con los permisos de quien pregunta, así que no hay
 * que filtrar nada aquí: lo que no se pueda ver, no llega.
 */
export async function listRelatedDocuments(
  paraTipo: RelatedDocument['para_tipo'], paraId: string,
) {
  return unwrap(
    await supabase.from('related_documents').select('*')
      .eq('para_tipo', paraTipo).eq('para_id', paraId)
      .order('created_at', { ascending: false }),
  ) as RelatedDocument[];
}

/** Las rutas de todos los archivos de una ficha o un proyecto. */
export async function documentPaths(owner: DocOwner) {
  const { column, id } = ownerColumn(owner);
  const rows = unwrap(await supabase.from('documents')
    .select('storage_path').eq(column, id)) as { storage_path: string }[];
  return rows.map((r) => r.storage_path);
}

/** Retira archivos del almacén. Se usa antes de eliminar su dueño. */
export async function removeStoredFiles(paths: string[]) {
  if (!paths.length) return;
  await supabase.storage.from(STORAGE_BUCKET).remove(paths);
}
