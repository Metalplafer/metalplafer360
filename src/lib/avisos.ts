import type { NotificationRow } from '@/types/db';

/**
 * A DÓNDE LLEVA UN AVISO.
 *
 * Un aviso guarda a qué apunta en una de sus columnas de destino. Esto
 * traduce eso a una dirección de la aplicación, y solo cuando de verdad
 * hay una pantalla a la que ir.
 *
 * DEVUELVE «null» MÁS VECES DE LAS QUE PARECE, y es a propósito:
 *
 *   · «order_id» · las órdenes de trabajo se retiraron en la fase 4 y
 *     su pantalla ya no existe. Los avisos antiguos que apuntan ahí se
 *     siguen leyendo, pero sin enlace: mandar a alguien a una pantalla
 *     que no existe es peor que no ofrecerle nada;
 *   · el material retrasado del TALLER no tiene proyecto, así que no
 *     hay a dónde ir. No es un caso raro: es una columna vacía;
 *   · y si el elemento se borró, la clave ajena se llevó el aviso por
 *     delante, así que no queda nada que enlazar.
 *
 * El orden de las comprobaciones es el de lo más concreto a lo menos:
 * si un aviso llevara parte y proyecto, el parte es lo que lo generó.
 */
export function rutaDelAviso(n: NotificationRow): string | null {
  const base = n.report_id ? `/admin/partes/${n.report_id}`
    : n.ficha_id ? `/admin/fichas/${n.ficha_id}`
    : n.project_id ? `/admin/proyectos/${n.project_id}`
    // PACK 5 · MEJORA 4 · Las obras admiten comentarios y menciones, así
    // que también tienen a dónde llevar. Antes no: una mención en una
    // obra llegaba sin destino y el aviso no se podía ni pulsar.
    : n.work_id ? `/admin/obras/${n.work_id}`
    : null;

  return base ? conComentario(base, n) : null;
}

/**
 * PACK 5 · MEJORA 4 · Y SI EL AVISO VIENE DE UN COMENTARIO, HASTA ÉL.
 *
 * Se añade «?comentario=…» a la dirección y el panel de comentarios lo
 * lee: baja hasta ese comentario y lo destaca unos segundos.
 *
 * Un parámetro de búsqueda y NO un «#ancla» a propósito: la aplicación
 * usa encaminamiento por «hash» —«#/admin/proyectos/…»—, así que un
 * segundo «#» dentro de la dirección no llegaría a ninguna parte.
 *
 * Si el comentario ya no existe, «comment_id» viene vacío —su clave
 * ajena es «on delete set null»— y el aviso lleva al elemento sin más,
 * que es lo correcto: el sitio sigue ahí aunque el comentario no.
 */
function conComentario(base: string, n: NotificationRow): string {
  return n.comment_id ? `${base}?comentario=${n.comment_id}` : base;
}

/**
 * Lo mismo para la zona del trabajador, que tiene sus propias
 * pantallas. Un trabajador solo recibe avisos de sus partes.
 *
 * Esto NO es lo que decide si puede entrar: de eso se encargan las
 * políticas de la base de datos y el guardián de la ruta. Esto decide
 * si se le ofrece el enlace, que es otra cosa: no se enseña un camino
 * que va a acabar en un «no tienes permiso».
 */
export function rutaDelAvisoTrabajador(n: NotificationRow): string | null {
  // PACK 5 · con su comentario, si de ahí viene: un trabajador
  // mencionado en el comentario de su parte también tiene derecho a que
  // el aviso le lleve al comentario y no solo al parte.
  if (n.report_id) return conComentario(`/t/partes/${n.report_id}`, n);
  return null;
}
