import { useNavigate } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { useAsync } from '@/hooks/useAsync';
import { estiloDeObra } from '@/lib/colores';
import { useDebounce } from '@/hooks/useDebounce';
import { useFiltros } from '@/hooks/useFiltros';
import { listProjects, projectCounts, type ProjectFilters } from '@/services/projects';
import { Badge, PageHeader, Pagination } from '@/components/ui/Layout';
import { PhaseMini } from '@/components/ui/PhaseRail';
import { Empty, ErrorBox, Loading } from '@/components/ui/Feedback';
import {
  BILLING_LABEL, BILLING_TONE, PHASES, PHASE_LABEL, PHASE_TONE, SUBSTATUSES, substatusLabel,
} from '@/config/constants';
import { fmtDate, fmtEur } from '@/lib/format';
import type { ProjectPhase } from '@/types/db';

const PAGE_SIZE = 25;

export default function ProjectsList() {
  const navigate = useNavigate();

  /*
    PACK 4 · MEJORA 2 · Los cinco filtros viven en la dirección, no en
    el componente. Al volver de la ficha de un proyecto se encuentran
    tal como se dejaron, y los nombres de abajo —«phase», «page»…— no
    cambian: solo cambia DÓNDE se guardan.
  */
  const { f, set } = useFiltros({
    fase: 'activos', estado: 'activos', buscar: '', pagina: '0', subestado: '',
  });
  const phase = f.fase as ProjectPhase | 'activos';
  const state = f.estado as NonNullable<ProjectFilters['state']>;
  const search = f.buscar;
  const page = Number(f.pagina) || 0;
  /**
   * EL SUBESTADO por el que se filtra, si se ha elegido uno.
   *
   * Es lo que hace falta para la pregunta de todos los días: «¿qué hay
   * esperando material?». Antes había que abrir los proyectos uno a uno.
   */
  const substatus = f.subestado;

  const debounced = useDebounce(search, 300);
  const counts = useAsync(projectCounts, []);
  const projects = useAsync(
    () => listProjects({
      phase, state, search: debounced, substatus: substatus || undefined,
      page, pageSize: PAGE_SIZE,
    }),
    [phase, state, debounced, substatus, page],
  );

  /**
   * Los subestados que se ofrecen, SIN REPETIR.
   *
   * Con una fase elegida, los suyos. Viendo todo, los de todas las
   * fases, pero cada uno una sola vez: «Falta material» está en
   * Fabricación Y en Montaje, y si se listara por fase aparecería dos
   * veces con el mismo valor. Se dice de qué fases es, que es lo útil.
   *
   * Que esté en dos fases no es un problema para el filtro: busca por el
   * subestado, así que «¿qué está esperando material?» responde de las
   * dos, que es justo lo que se quiere saber.
   */
  const opcionesSubestado = (() => {
    const fases: ProjectPhase[] = phase === 'activos' || state === 'archivados'
      ? [...PHASES] : [phase];
    const porClave = new Map<string, { key: string; label: string; fases: ProjectPhase[] }>();
    for (const f of fases) {
      for (const s of SUBSTATUSES[f] ?? []) {
        const ya = porClave.get(s.key);
        if (ya) ya.fases.push(f);
        else porClave.set(s.key, { key: s.key, label: s.label, fases: [f] });
      }
    }
    return [...porClave.values()];
  })();

  /**
   * Cambiar de fase SUELTA el subestado si esa fase no lo tiene.
   *
   * Si no, al pasar de Fabricación a Montaje con «Falta material»
   * puesto, la lista saldría vacía y nadie sabría por qué: el subestado
   * habría quedado escondido en un selector que ya no lo ofrece.
   */
  function cambiarFase(siguiente: ProjectPhase | 'activos') {
    const permitidos = siguiente === 'activos'
      ? PHASES.flatMap((x) => SUBSTATUSES[x] ?? [])
      : SUBSTATUSES[siguiente] ?? [];
    const sigue = substatus && permitidos.some((s) => s.key === substatus);
    set({ fase: siguiente, pagina: '0', subestado: sigue ? substatus : '' });
    // Un subestado que la fase nueva SÍ tiene se queda puesto: pasar de
    // Fabricación a Montaje con «Falta material» es una pregunta legítima.
  }

  const total = Object.values(counts.data ?? {}).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader
        title="Proyectos"
        sub="El trabajo real, desde la preparación hasta el cobro."
        actions={<Link className="btn btn-primary" to="/admin/proyectos/nuevo"><Plus />Nuevo proyecto</Link>}
      />

      <section className="panel">
        <div className="toolbar">
          <div style={{ position: 'relative', flex: 1, minWidth: 200, maxWidth: 380 }}>
            <Search size={17} style={{ position: 'absolute', left: 11, top: 11, color: 'var(--faint)' }} aria-hidden />
            <label htmlFor="project-search" className="sr-only">Buscar proyectos</label>
            <input id="project-search" className="input" style={{ paddingLeft: 36 }}
                   placeholder="Buscar por código, nombre o dirección"
                   value={search}
                   onChange={(e) => set({ buscar: e.target.value, pagina: '0' })} />
          </div>

          <div className="row" style={{ gap: 6 }}>
            <button className="chip" aria-pressed={phase === 'activos'}
                    onClick={() => cambiarFase('activos')}>
              En curso {total > 0 && <span className="cond">{total - (counts.data?.finalizado ?? 0)}</span>}
            </button>
            {PHASES.map((p) => (
              <button key={p} className="chip" aria-pressed={phase === p}
                      onClick={() => cambiarFase(p)}>
                {PHASE_LABEL[p]} {counts.data && <span className="cond">{counts.data[p]}</span>}
              </button>
            ))}
          </div>

          <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
            <label htmlFor="project-substatus" className="sr-only">Filtrar por subestado</label>
            <select id="project-substatus" className="select" style={{ maxWidth: 240 }}
                    value={substatus}
                    onChange={(e) => set({ subestado: e.target.value, pagina: '0' })}>
              <option value="">Cualquier subestado</option>
              {opcionesSubestado.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                  {s.fases.length > 1 && ` · ${s.fases.map((f) => PHASE_LABEL[f]).join(' y ')}`}
                </option>
              ))}
            </select>
            <button className="chip" aria-pressed={state === 'archivados'}
                    onClick={() => set({
                      estado: state === 'archivados' ? 'activos' : 'archivados', pagina: '0',
                    })}>
              Archivados
            </button>
          </div>
        </div>

        <div className="panel-body tight">
          {projects.loading && !projects.data ? <Loading />
            : projects.error ? <div style={{ padding: 16 }}><ErrorBox message={projects.error} onRetry={projects.reload} /></div>
            : !projects.data?.rows.length ? (
              <Empty title={
                debounced ? `Sin resultados para «${debounced}»`
                  : substatus
                    ? `Ningún proyecto está en «${opcionesSubestado
                      .find((s) => s.key === substatus)?.label ?? substatus}»`
                    : 'No hay proyectos aquí'
              }>
                {substatus
                  ? 'Que no haya ninguno también es una respuesta. Quita el filtro para ver el resto.'
                  : !debounced && state !== 'archivados'
                    ? 'Crea uno con «Nuevo proyecto», o convierte un presupuesto aceptado desde su ficha.'
                    : undefined}
              </Empty>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Código</th>
                        <th>Proyecto</th>
                        <th>Cliente</th>
                        <th>Fase</th>
                        <th>Situación</th>
                        <th>Creado</th>
                        <th className="right">Presupuesto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projects.data.rows.map((p) => {
                        const subs = (p.substatuses ?? []).filter((s) => s.phase === p.phase);
                        return (
                          <tr key={p.id} className="clickable" onClick={() => navigate(`/admin/proyectos/${p.id}`)}>
                            <td>
                              {/*
                                MEJORA 1 · La pastilla lleva el color de la obra.
                                Sale del propio proyecto —viene con la consulta—,
                                así que cambiar el color de una obra se nota en
                                todos sus proyectos sin tocar ninguno. Sin obra, o
                                con una obra sin color, se queda como siempre.
                              */}
                              <span className="plate" style={estiloDeObra(p.work?.color)}
                                    title={p.work ? `Obra ${p.work.code} · ${p.work.name}` : undefined}>
                                {p.code}
                              </span>
                            </td>
                            <td>
                              <span className="cell-main">
                                <strong>{p.name}</strong>
                                {p.address && <small>{p.address}</small>}
                              </span>
                            </td>
                            <td>{p.client?.name ?? '—'}</td>
                            <td className="nowrap">
                              <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                                <PhaseMini phase={p.phase} />
                                <Badge tone={PHASE_TONE[p.phase]}>{PHASE_LABEL[p.phase]}</Badge>
                              </span>
                            </td>
                            <td>
                              {p.phase === 'facturacion' || p.phase === 'finalizado' ? (
                                <Badge tone={BILLING_TONE[p.billing_status]}>{BILLING_LABEL[p.billing_status]}</Badge>
                              ) : subs.length ? (
                                <span className="cell-main">
                                  {subs.map((s) => (
                                    <small key={s.substatus}>{substatusLabel(p.phase, s.substatus)}</small>
                                  ))}
                                </span>
                              ) : p.no_assembly ? <span className="faint">Sin montaje</span>
                                : <span className="faint">—</span>}
                            </td>
                            <td className="nowrap">{fmtDate(p.created_at)}</td>
                            <td className="right num">{fmtEur(p.budget_amount)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination page={page} pageSize={PAGE_SIZE} count={projects.data.count} onPage={(n) => set({ pagina: String(n) })} />
              </>
            )}
        </div>
      </section>
    </>
  );
}
