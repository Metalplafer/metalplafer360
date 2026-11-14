import { Paperclip } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { DocumentsPanel } from '@/components/shared/DocumentsPanel';

/**
 * PACK 4 · MEJORA 1 · ADJUNTAR ALGO A LA PETICIÓN RECIÉN ENVIADA.
 *
 * Se abre SOLO DESPUÉS de que la petición exista, y eso no es un detalle
 * de implementación: un archivo necesita un dueño en la base de datos
 * —lo impone «documents_one_owner»—, así que no hay manera de subir
 * nada «a la petición que voy a escribir». Primero se envía, luego se
 * adjunta. Y como adjuntar es opcional, enviar nunca se queda esperando
 * a que alguien encuentre una foto.
 *
 * NO HAY PANEL PROPIO: se reutiliza «DocumentsPanel», el mismo de los
 * proyectos, los partes y los correos. Así los adjuntos de una petición
 * tienen por construcción la misma papelera, la misma cuota, el mismo
 * visor y los mismos límites de tamaño que todo lo demás. Un panel
 * nuevo habría sido un segundo sitio donde arreglar cada cosa.
 */
export function AdjuntosPeticionModal({ requestId, onClose }: {
  requestId: string;
  onClose: () => void;
}) {
  return (
    <Modal title="Adjuntar a la petición" onClose={onClose}>
      <p className="hint" style={{ marginTop: 0 }}>
        La petición ya está enviada. Si una foto lo explica mejor —el perfil doblado,
        la etiqueta del proveedor, el albarán—, añádela aquí. <strong>Es opcional.</strong>
      </p>

      <DocumentsPanel owner={{ materialRequestId: requestId }} title="Archivos de la petición" />

      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" className="btn btn-primary" onClick={onClose}>
          <Paperclip size={15} />Listo
        </button>
      </div>
    </Modal>
  );
}
