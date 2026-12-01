import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Field } from '@/components/ui/Layout';
import { useDialogs } from '@/components/ui/Dialogs';
import { useAsync } from '@/hooks/useAsync';
import { listProjects } from '@/services/projects';
import {
  addProjectSpan, deleteProjectSpan, listProjectSpans, updateProjectSpan,
} from '@/services/calendar';
import { fmtDate } from '@/lib/format';
import type { Project } from '@/types/db';

type Fase = 'fabricacion' | 'montaje';

const NOMBRE: Record<Fase, string> = { fabricacion: 'Fabricación', montaje: 'Montaje' };

/**
 * PLANIFICAR FABRICACIÓN O MONTAJE DESDE EL CALENDARIO.
 *
 * NO CREA UN EVENTO SUELTO: escribe un TRAMO del proyecto
 * («project_spans»), así que la asignación queda vinculada al proyecto
 * por construcción y se ve desde su ficha sin hacer nada más.
 *
 *
 * PACK 5 · MEJORA 1 · VARIOS TRAMOS POR FASE
 *
 * Lo que cambia respecto al Pack 3, y es el encargo entero:
 *
 *   ANTES · un proyecto tenía UN periodo de fabricación y UNO de
 *           montaje. Guardar sobre un proyecto que ya tenía fechas las
 *           MOVÍA, y esta ventana avisaba de ello antes de pisarlas.
 *   AHORA · guardar AÑADE UN TRAMO MÁS y no toca ninguno de los que ya
 *           hay. Fabricar del 7 al 9 y del 15 al 17 son dos tramos con
 *           un hueco de verdad en medio, que es justo lo que se pidió:
 *           «no quiero tener que ampliar artificialmente un único
 *           intervalo para incluir días en los que realmente no se
 *           trabaja».
 *
 * Por eso el aviso de «esto lo moverá» ha desaparecido: ya no mueve
 * nada. En su lugar se enseña LO QUE EL PROYECTO YA TIENE en esa fase,
 * que es la información que de verdad hace falta para decidir si el
 * tramo nuevo va donde se piensa.
 *
 * ABIERTA DESDE UNA PASTILLA, edita ESE tramo y solo ese: cambiarle las
 * fechas, la observación o el proyecto, o quitarlo. Los demás tramos del
 * mismo proyecto no se enteran.
 *
 * LOS SOLAPES LOS RECHAZA LA BASE DE DATOS, no esta pantalla, y diciendo
 * con qué tramo choca. Se decidió así —y no «avisar y guardar»— porque
 * dos periodos de la misma fase pisándose es casi siempre un despiste al
 * escribir las fechas.
 */
export function PlanificarModal({ dia, inicial, onClose, onGuardado }: {
  /** El día que se pulsó en el calendario: entra ya puesto como inicio. */
  dia: string;
  /** Si se abre desde un tramo que ya existe, cuál es y qué tiene. */
  inicial?: {
    spanId: string; projectId: string; fase: Fase;
    start: string; end: string; note: string | null;
  };
  onClose: () => void;
  onGuardado: () => void;
}) {
  const { toast, confirm } = useDialogs();
  const editando = Boolean(inicial);

  const [fase, setFase] = useState<Fase>(inicial?.fase ?? 'fabricacion');
  const [projectId, setProjectId] = useState(inicial?.projectId ?? '');
  const [desde, setDesde] = useState(inicial?.start ?? dia);
  const [hasta, setHasta] = useState(inicial?.end ?? dia);
  const [nota, setNota] = useState(inicial?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [filtro, setFiltro] = useState('');

  // Los proyectos activos, para elegir. Se piden una vez y se filtran
  // aquí: son pocos y así escribir no dispara una consulta por letra.
  const proyectos = useAsync(
    () => listProjects({ state: 'activos', pageSize: 200 }).then((r) => r.rows),
    [],
  );

  /**
   * LO QUE ESE PROYECTO YA TIENE PLANIFICADO.
   *
   * Se pide al elegirlo, no al abrir la ventana: hasta que no hay
   * proyecto no hay nada que enseñar, y pedir los tramos de doscientos
   * proyectos para usar los de uno sería tirar la consulta.
   */
  const tramos = useAsync(
    () => (projectId ? listProjectSpans(projectId) : Promise.resolve([])),
    [projectId],
  );

  const lista = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    const todos = (proyectos.data ?? []) as Project[];
    if (!f) return todos;
    return todos.filter((p) => `${p.code} ${p.name} ${p.client?.name ?? ''}`
      .toLowerCase().includes(f));
  }, [proyectos.data, filtro]);

  const elegido = (proyectos.data ?? []).find((p) => p.id === projectId) ?? null;

  // El final no puede ir antes del inicio: se corrige al vuelo en vez de
  // dejar guardar algo que el servidor va a rechazar.
  useEffect(() => { if (hasta < desde) setHasta(desde); }, [desde, hasta]);

  /** Los tramos que ese proyecto ya tiene EN LA FASE que se está viendo. */
  const yaTiene = (tramos.data ?? [])
    .filter((t) => t.phase === fase && t.id !== inicial?.spanId);

  async function guardar() {
    if (!projectId) { toast.error('Elige el proyecto'); return; }

    setBusy(true);
    try {
      if (editando) {
        // Cambiar de proyecto va en la misma operación: es una columna
        // más del mismo tramo, así que no puede quedarse a medias.
        await updateProjectSpan(inicial!.spanId, projectId, desde, hasta, nota || null);
        toast.success('Tramo actualizado');
      } else {
        await addProjectSpan(projectId, fase, desde, hasta, nota || null);
        toast.success(`${NOMBRE[fase]} añadida`);
      }
      onGuardado();
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }

  async function quitar() {
    if (!inicial) return;
    const ok = await confirm({
      title: 'Quitar este tramo',
      message: <>Se quitará <strong>solo este periodo</strong> de{' '}
        {NOMBRE[inicial.fase].toLowerCase()} ({fmtDate(inicial.start)} – {fmtDate(inicial.end)}).
        {yaTiene.length > 0
          ? <> Los otros {yaTiene.length} periodo(s) de esta fase se quedan como están.</>
          : <> El proyecto se quedará sin fechas de esta fase y volverá al cálculo automático.</>}
        {' '}El proyecto no se borra ni se toca nada más.</>,
      confirmLabel: 'Quitar el tramo',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteProjectSpan(inicial.spanId);
      toast.success('Tramo quitado');
      onGuardado();
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }

  return (
    <Modal
      title={editando ? 'Editar el tramo' : 'Planificar trabajo'}
      onClose={onClose}
      footer={
        <>
          {editando && (
            <button type="button" className="btn btn-danger" onClick={quitar} disabled={busy}>
              <Trash2 size={15} />Quitar
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn-primary" onClick={guardar}
                  disabled={busy || !projectId}>
            <CalendarRange size={15} />
            {busy ? 'Guardando…' : editando ? 'Guardar' : 'Añadir el tramo'}
          </button>
        </>
      }
    >
      <div className="stack">
        <Field label="Tipo de trabajo"
               hint={editando
                 ? 'La fase de un tramo no se cambia: quítalo y añádelo en la otra.'
                 : undefined}>
          <div className="row">
            {(['fabricacion', 'montaje'] as Fase[]).map((f) => (
              <button key={f} type="button" className="chip" aria-pressed={fase === f}
                      disabled={editando}
                      onClick={() => setFase(f)}>
                {NOMBRE[f]}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Proyecto" htmlFor="pl-filtro"
               hint="Escribe para buscar por código, nombre o cliente.">
          <input id="pl-filtro" className="input" value={filtro} placeholder="Buscar proyecto…"
                 onChange={(e) => setFiltro(e.target.value)} />
          <select className="select" size={6} value={projectId} style={{ marginTop: 6 }}
                  aria-label="Proyecto al que asignar el trabajo"
                  onChange={(e) => setProjectId(e.target.value)}>
            {lista.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}{p.client?.name ? ` · ${p.client.name}` : ''}
              </option>
            ))}
          </select>
          {proyectos.loading && !proyectos.data && <p className="hint">Cargando proyectos…</p>}
          {!proyectos.loading && !lista.length && (
            <p className="hint">Ningún proyecto activo coincide con «{filtro}».</p>
          )}
        </Field>

        <div className="form-grid">
          <Field label="Desde" htmlFor="pl-desde">
            <input id="pl-desde" className="input" type="date" value={desde}
                   onChange={(e) => setDesde(e.target.value)} />
          </Field>
          <Field label="Hasta" htmlFor="pl-hasta"
                 hint="El trabajo ocupará todos los días entre las dos fechas.">
            <input id="pl-hasta" className="input" type="date" value={hasta} min={desde}
                   onChange={(e) => setHasta(e.target.value)} />
          </Field>
        </div>

        <Field label="Observación" htmlFor="pl-nota"
               hint="Opcional. Es de este tramo, no del proyecto entero.">
          <textarea id="pl-nota" className="textarea" rows={2} maxLength={500} value={nota}
                    onChange={(e) => setNota(e.target.value)} />
        </Field>

        {/*
          PACK 5 · LO QUE ESE PROYECTO YA TIENE EN ESTA FASE.

          Sustituye al aviso de «esto lo moverá» del Pack 3, que ya no es
          verdad: añadir un tramo no mueve nada. Lo que hace falta ahora
          es ver los periodos que ya hay, para no colocar el nuevo encima
          —la base de datos lo rechazaría— ni dejar un hueco sin querer.
        */}
        {projectId && yaTiene.length > 0 && (
          <div className="pl-tramos">
            <strong>{elegido?.code} ya tiene {NOMBRE[fase].toLowerCase()}:</strong>
            <ul>
              {yaTiene.map((t) => (
                <li key={t.id}>
                  {fmtDate(t.starts)} – {fmtDate(t.ends)}
                  {t.note ? <span className="faint"> · {t.note}</span> : null}
                  {!t.manual ? <span className="faint"> · automático</span> : null}
                </li>
              ))}
            </ul>
            <span className="hint">
              {editando
                ? 'Estos no se tocan: se está editando otro.'
                : 'El tramo nuevo se añade a estos, no los sustituye.'}
            </span>
          </div>
        )}

        {elegido && (
          <p className="hint" style={{ marginBottom: 0 }}>
            <Link to={`/admin/proyectos/${elegido.id}`} onClick={onClose}>
              Abrir {elegido.code}
            </Link>{' '}· los tramos quedan guardados en el proyecto, no solo en el calendario.
          </p>
        )}
      </div>
    </Modal>
  );
}
