import { CalendarDays } from 'lucide-react';
import { dayLabel, fmtDate, todayMadrid } from '@/lib/format';

export interface PlanDates {
  fab_start: string | null;
  fab_end: string | null;
  mont_start: string | null;
  mont_end: string | null;
  no_assembly?: boolean;
  /**
   * PACK 5 · MEJORA 1 · Cuántos periodos tiene cada fase.
   *
   * Las cuatro fechas de arriba son el SOBRE de esos periodos: con dos
   * tramos de fabricación —del 7 al 9 y del 15 al 17— aquí llega «del 7
   * al 17», y entre medias hay días en los que no se trabaja. Cuando
   * hay más de uno se dice, porque presentarse un día que no toca es
   * justo lo que esto evita.
   *
   * Lo trae «worker_projects». Si no viene, se lee como antes.
   */
  fab_spans?: number | null;
  mont_spans?: number | null;
}

/** «Del 02/12 al 03/12», o un solo día si empieza y acaba igual. */
function tramo(desde: string | null, hasta: string | null) {
  if (!desde) return null;
  if (!hasta || hasta === desde) return fmtDate(desde);
  return `del ${fmtDate(desde)} al ${fmtDate(hasta)}`;
}

/**
 * CUÁNDO LE TOCA.
 *
 * Las fechas que administración ha planificado, tal como las ve el
 * trabajador: para consultar y priorizar. Desde aquí no se cambia nada;
 * la planificación la mueve administración.
 */
/** «· 2 periodos», cuando la fase tiene más de uno. */
function periodos(n: number | null | undefined) {
  return n && n > 1 ? ` · ${n} periodos` : '';
}

export function PlanLine({ plan, compact }: { plan: PlanDates; compact?: boolean }) {
  const fab = tramo(plan.fab_start, plan.fab_end);
  const mont = tramo(plan.mont_start, plan.mont_end);
  const varios = (plan.fab_spans ?? 0) > 1 || (plan.mont_spans ?? 0) > 1;

  if (!fab && !mont) {
    return compact
      ? <span className="plan-compacta faint">Sin fecha todavía</span>
      : <p className="muted" style={{ margin: 0 }}>
          Administración todavía no le ha puesto fecha. Cuando la tenga, aparecerá aquí
          y en tu calendario.
        </p>;
  }

  if (compact) {
    return (
      <span className="plan-compacta">
        <CalendarDays size={15} aria-hidden />
        {fab ? `Fabricación ${fab}${periodos(plan.fab_spans)}` : ''}
        {fab && mont ? ' · ' : ''}
        {mont ? `Montaje ${mont}${periodos(plan.mont_spans)}` : ''}
      </span>
    );
  }

  const hoy = todayMadrid();
  return (
    <>
    {varios && (
      <p className="hint" style={{ margin: '0 0 6px' }}>
        Este proyecto se trabaja en <strong>varios periodos</strong>, no todos los días
        seguidos. En tu calendario se ven los días exactos.
      </p>
    )}
    <dl className="kv tight">
      {fab && (
        <>
          <dt>Fabricación</dt>
          <dd>
            {fab}{periodos(plan.fab_spans)}
            {plan.fab_start && plan.fab_start >= hoy && (
              <div className="faint">Empieza: {dayLabel(plan.fab_start, hoy)}</div>
            )}
          </dd>
        </>
      )}
      {mont ? (
        <>
          <dt>Montaje</dt>
          <dd>
            {mont}{periodos(plan.mont_spans)}
            {plan.mont_start && plan.mont_start >= hoy && (
              <div className="faint">Empieza: {dayLabel(plan.mont_start, hoy)}</div>
            )}
          </dd>
        </>
      ) : plan.no_assembly ? (
        <>
          <dt>Montaje</dt>
          <dd className="faint">Este proyecto no lleva montaje.</dd>
        </>
      ) : null}
    </dl>
    </>
  );
}
