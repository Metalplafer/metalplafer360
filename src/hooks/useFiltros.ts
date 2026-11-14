import { useCallback, useMemo, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

/**
 * PACK 4 · MEJORA 2 · LOS FILTROS NO SE PIERDEN AL VOLVER ATRÁS.
 *
 * EL PROBLEMA, TAL CUAL PASA: administración filtra proyectos por fase
 * «fabricación», se va a la página 3, abre un proyecto para mirar una
 * cosa, vuelve con «← Proyectos»… y se encuentra la lista entera desde
 * el principio. Hay que volver a filtrar y volver a paginar. Cada vez.
 *
 * POR QUÉ PASABA. Los filtros vivían en «useState» dentro de cada
 * pantalla. Al navegar a otra ruta, React desmonta el componente y ese
 * estado se va con él: no es un fallo, es lo que hace React.
 *
 *
 * CÓMO SE ARREGLA, Y POR QUÉ ASÍ
 *
 * Dos piezas, y las dos hacen falta porque resuelven cosas distintas:
 *
 *   1. LOS FILTROS VIVEN EN LA DIRECCIÓN. «?fase=fabricacion&pagina=3».
 *      Con eso, el botón «atrás» del navegador funciona solo —vuelve a
 *      una dirección que YA lleva los filtros— y además la dirección se
 *      puede copiar y mandar por WhatsApp, que es algo que no se pidió
 *      pero sale gratis.
 *
 *   2. LA ÚLTIMA DIRECCIÓN DE CADA LISTA SE RECUERDA. Hace falta
 *      porque el botón «← Proyectos» de la ficha de un proyecto NO es
 *      el «atrás» del navegador: es un enlace a «/admin/proyectos», sin
 *      filtros. Y cambiarlos todos para que arrastren la dirección
 *      sería tocar una docena de pantallas para resolverlo a medias.
 *      Así que, cuando se llega a una lista SIN filtros en la
 *      dirección, se reponen los últimos que tuvo.
 *
 * DÓNDE SE RECUERDA, Y POR QUÉ AHÍ. En memoria, en este módulo. NO en
 * «localStorage» ni en «sessionStorage»:
 *
 *   · se pidió expresamente no añadir almacenamiento persistente que no
 *     haga falta, y aquí no hace falta;
 *   · lo que se recuerda dura lo que dura la pestaña abierta, que es
 *     exactamente lo que dura «estoy trabajando en esto». Al recargar o
 *     al abrir una pestaña nueva, la lista sale limpia, que es lo que
 *     cualquiera espera;
 *   · y no deja rastro en el ordenador de nadie.
 *
 * NO SE AÑADE NINGUNA DEPENDENCIA: «useSearchParams» ya venía con
 * «react-router-dom», que ya estaba.
 */

/** La última dirección que tuvo cada lista. Muere con la pestaña. */
const ultima = new Map<string, string>();

/** Para las pruebas: deja el recuerdo como si se acabara de abrir. */
export function olvidarFiltros() { ultima.clear(); }

/**
 * Los valores son cadenas porque una dirección solo sabe de cadenas.
 * Quien use esto convierte lo que necesite —«Number(f.pagina)»— en su
 * sitio, que es donde se sabe qué significa cada filtro.
 */
export type Filtros = Record<string, string>;

export function useFiltros<T extends Filtros>(defectos: T): {
  /** Los filtros de ahora mismo, siempre completos. */
  f: T;
  /** Cambia los que se le digan y deja los demás como estaban. */
  set: (cambio: Partial<T>) => void;
  /** Vuelve a los valores de partida y limpia la dirección. */
  limpiar: () => void;
  /** Si hay algo filtrado, para poder ofrecer «quitar filtros». */
  filtrado: boolean;
} {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();

  const query = params.toString();

  /*
    SOLO AL LLEGAR, Y NUNCA DESPUÉS.

    Si se entra en la lista sin nada en la dirección y esta lista tenía
    filtros, se reponen. Pero eso solo puede pasar EN EL PRIMER RENDER:
    a partir de ahí manda la dirección, incluso cuando se queda vacía.

    Y esto no es un detalle: sin la distinción, quitar el último filtro
    sería imposible. Al quitarlo la dirección se queda vacía, se
    volvería a mirar el recuerdo, se repondría lo que se acababa de
    quitar, y el filtro no habría manera de soltarlo.

    «replace» a propósito: la dirección sin filtros no merece una
    entrada en el historial del navegador, porque si la tuviera, el
    botón «atrás» rebotaría entre la lista con filtros y la lista sin
    ellos sin salir nunca.

    Se hace durante el render y no en un «useEffect» para que la lista
    no llegue a pedirse una vez sin filtros y otra con ellos: eso sería
    una consulta de más y un parpadeo que se vería.
  */
  const montado = useRef(false);
  const primerRender = !montado.current;
  montado.current = true;

  if (primerRender && !query && ultima.get(pathname)) {
    const guardada = ultima.get(pathname)!;
    queueMicrotask(() => setParams(new URLSearchParams(guardada), { replace: true }));
  } else if (query) {
    ultima.set(pathname, query);
  } else if (!primerRender) {
    // Se han quitado todos los filtros a mano: se olvida el recuerdo,
    // porque «sin filtros» también es una decisión y hay que respetarla
    // la próxima vez que se vuelva.
    ultima.delete(pathname);
  }

  const f = useMemo(() => {
    const salida = { ...defectos };
    for (const clave of Object.keys(defectos)) {
      const valor = params.get(clave);
      if (valor !== null) (salida as Filtros)[clave] = valor;
    }
    return salida;
    // «defectos» se reconstruye en cada render de quien llama, así que
    // se compara por su contenido y no por su identidad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, JSON.stringify(defectos)]);

  const set = useCallback((cambio: Partial<T>) => {
    setParams((previos) => {
      const siguientes = new URLSearchParams(previos);
      for (const [clave, valor] of Object.entries(cambio)) {
        const texto = String(valor ?? '');
        // Lo que vale lo de siempre no se escribe: así la dirección se
        // queda corta y legible en vez de arrastrar «?estado=&pagina=0».
        if (texto === '' || texto === String(defectos[clave] ?? '')) siguientes.delete(clave);
        else siguientes.set(clave, texto);
      }
      return siguientes;
      // «replace» para que cada letra tecleada en el buscador no deje
      // una entrada en el historial: si no, salir de la lista con
      // «atrás» exigiría pulsar veinte veces.
    }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setParams, JSON.stringify(defectos)]);

  const limpiar = useCallback(() => {
    ultima.delete(pathname);
    setParams(new URLSearchParams(), { replace: true });
  }, [setParams, pathname]);

  const filtrado = Object.keys(defectos).some(
    (clave) => (f as Filtros)[clave] !== String(defectos[clave] ?? ''),
  );

  return { f, set, limpiar, filtrado };
}
