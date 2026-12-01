/**
 * METALPLAFER360 · Supabase de mentira para las pruebas de navegador.
 *
 * Imita lo justo de la API de Supabase (acceso, consultas, altas y
 * cambios) para poder recorrer la aplicación con datos en memoria.
 * Reproduce a propósito algunas reglas de la base de datos —los códigos
 * y los estados iniciales— para que las pantallas se comporten igual.
 *
 * Las reglas de verdad se prueban contra PostgreSQL en tests/sql.
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const SUPABASE = 'https://ejemplo.supabase.co';
export const YEAR = new Date().getFullYear();

export const ADMIN = {
  id: '11111111-1111-4111-8111-111111111111',
  full_name: 'Salvi Plaza', username: 'salvi', email: 'salvi@metalplafer.com',
  role: 'admin', phone: null, active: true, preferences: {}, is_demo: false,
  created_at: '2026-01-15T09:00:00Z', updated_at: '2026-01-15T09:00:00Z',
};

export const WORKER = {
  ...ADMIN, id: '22222222-2222-4222-8222-222222222222',
  full_name: 'Juan Ortega', username: 'juan', email: 'juan@metalplafer.com',
  role: 'worker', phone: '600111222',
};

// ---------------------------------------------------------------------
// Construir y servir la aplicación
// ---------------------------------------------------------------------
/**
 * DÓNDE ESTÁ EL VITE DE ESTE PROYECTO.
 *
 * Antes se llamaba a «npx vite», y en Windows eso REVIENTA: el ejecutable
 * se llama «npx.cmd», y «execFileSync» sin shell no resuelve las
 * extensiones de Windows, así que falla con «spawnSync npx ENOENT».
 *
 * La salida no es pasar por un shell —eso trae comillas, rutas con
 * espacios y diferencias entre cmd y bash— sino ejecutar el propio
 * archivo de Vite con el MISMO Node que está corriendo estas pruebas.
 * Así no depende de ningún «npx» global, ni de la variable PATH, ni de
 * cómo se llamen los ejecutables en cada sistema.
 *
 * Se resuelve desde «vite/package.json» y NO desde «vite/bin/vite.js»,
 * aunque sea ese el archivo que se quiere: Vite 5 declara un mapa
 * «exports» que no incluye la carpeta «bin», así que resolverlo
 * directamente falla con ERR_PACKAGE_PATH_NOT_EXPORTED. El
 * «package.json» sí está exportado, y de ahí se calcula la ruta.
 *
 * Resolverlo así —y no con una ruta fija a «node_modules»— también
 * aguanta que las dependencias estén colocadas de otra manera, como pasa
 * con pnpm o con un monorepo.
 */
function rutaDeVite() {
  const require = createRequire(import.meta.url);
  let paquete;
  try {
    paquete = require.resolve('vite/package.json');
  } catch {
    throw new Error(
      'No encuentro Vite en este proyecto. Instala las dependencias antes '
      + 'de ejecutar las pruebas:\n\n  npm install\n',
    );
  }
  const bin = join(dirname(paquete), 'bin', 'vite.js');
  if (!existsSync(bin)) {
    throw new Error(
      `Vite está instalado pero no encuentro su ejecutable en ${bin}. `
      + 'Prueba a reinstalar las dependencias: npm install\n',
    );
  }
  return bin;
}

export function buildApp() {
  console.log('   Construyendo la aplicación para la prueba…');
  execFileSync(process.execPath, [rutaDeVite(), 'build', '--logLevel', 'error'], {
    cwd: ROOT, stdio: 'inherit',
    env: {
      ...process.env,
      VITE_SUPABASE_URL: SUPABASE,
      VITE_SUPABASE_ANON_KEY: 'clave-de-ejemplo-solo-para-la-prueba',
      VITE_LOGIN_DOMAIN: 'metalplafer.com',
    },
  });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};

export async function serveApp(port) {
  const dist = join(ROOT, 'dist');
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://localhost:${port}`);
      let file = join(dist, normalize(decodeURIComponent(url.pathname)));
      if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
      const info = await stat(file).catch(() => null);
      if (!info || info.isDirectory()) file = join(dist, 'index.html');
      /*
        El archivo se lee ANTES de escribir la cabecera.
        Al revés —que es como estaba— si la lectura fallaba después del
        «writeHead(200)», el «catch» intentaba responder un 404 sobre una
        respuesta ya empezada, y eso no es un fallo recogido: es una
        excepción que se lleva por delante el proceso entero y con él los
        resultados de la prueba. Pasó ejecutando «navegacion.mjs»: las 48
        comprobaciones habían salido bien y el proceso murió antes de
        imprimir el total.
      */
      const bytes = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
         .end(bytes);
    } catch {
      // Y si la cabecera ya se mandó, no se puede mandar otra: lo único
      // que queda es cerrar.
      if (res.headersSent) res.end();
      else res.writeHead(404).end('no encontrado');
    }
  });
  await new Promise((resolve) => server.listen(port, resolve));
  return server;
}

export async function launchBrowser() {
  const systemChrome = ['/opt/pw-browsers/chromium', process.env.CHROME_PATH]
    .filter(Boolean).find((p) => existsSync(p));
  return chromium.launch({
    args: ['--no-sandbox'],
    ...(systemChrome ? { executablePath: systemChrome } : {}),
  });
}

// ---------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------
export function createChecker() {
  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ name, ok });
    console.log(`   ${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` → ${detail}`}`);
  };
  const report = () => {
    const failed = results.filter((r) => !r.ok);
    console.log('   ──────────────────────────────');
    console.log(`   TOTAL: ${results.length - failed.length} de ${results.length} comprobaciones correctas`);
    return failed.length;
  };
  return { check, report };
}

// ---------------------------------------------------------------------
// Base de datos en memoria
// ---------------------------------------------------------------------
export const norm = (s) =>
  (s ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * El nombre reducido a lo COMPARABLE, igual que «norm_client_name» en la
 * base de datos: sin acentos, los puntos y apóstrofos se QUITAN y el
 * resto de signos pasa a espacio. Por eso «Aceros Vallès, S.L.» y
 * «ACEROS VALLES SL» son el mismo.
 */
export const normProveedor = (s) => norm(s)
  .replace(/[.'´`·]/g, '')
  .replace(/[^a-z0-9ñ ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim() || null;

function crearDbBase(seed = {}) {
  return {
    clients: [], client_contacts: [], fichas: [], projects: [], project_substatuses: [],
    work_orders: [], work_order_workers: [], notifications: [],
    project_workers: [], work_reports: [],
    // Los trabajadores de un AVISO DE CLIENTE. Convive con
    // «fichas.assigned_to», que sigue siendo el responsable.
    ficha_workers: [],
    // LOS DEMÁS que estuvieron en el trabajo de un parte, con SUS
    // horas. El autor NO está aquí: está en «work_reports». Así sus
    // horas no se pueden contar dos veces.
    work_report_workers: [],
    non_working_days: [], calendar_notes: [],
    // PACK 5 · MEJORA 1 · LOS TRAMOS de cada proyecto: varios de
    // fabricación y varios de montaje, con huecos en medio. Es la
    // fuente de verdad; las columnas «fab_start/fab_end/…» de un
    // proyecto son su espejo, igual que en la base de datos de verdad.
    project_spans: [],
    works: [], work_extras: [],
    materials: [], material_requests: [], payments: [],
    // LAS PIEZAS de un proyecto. Un proyecto SIN filas aquí enseña sus
    // propias columnas como un único producto «heredado», igual que la
    // vista de verdad: así nada depende de migrar los datos viejos.
    project_products: [],
    // PROVEEDORES. Son de administración: un trabajador no los ve.
    suppliers: [], material_suppliers: [],
    // A QUIÉN se ha mencionado en cada comentario. El texto del
    // comentario conserva su «@Nombre Apellido» legible; esto es el
    // vínculo con la persona, que es lo que decide a quién avisar.
    comment_mentions: [],
    documents: [], comments: [], audit_log: [], backups: [],
    // MEJORA 6 · La bandeja de entrada: cada correo recibido es una
    // ficha provisional. Las crea el servidor, nunca el navegador.
    mail_requests: [],
    // GESTIONES INTERNAS · el tablero que sustituye al Trello interno.
    internal_lists: [], internal_tasks: [], internal_task_items: [],
    counters: { PRES: 0, VIS: 0, AVI: 0, PROY: 0, OT: 0, PT: 0, OBRA: 0 },
    code_counters: [
      { prefix: 'PRES', year: YEAR, last_value: 0 }, { prefix: 'VIS', year: YEAR, last_value: 0 },
      { prefix: 'AVI', year: YEAR, last_value: 0 }, { prefix: 'PROY', year: YEAR, last_value: 0 },
      { prefix: 'OT', year: YEAR, last_value: 0 },
      { prefix: 'PT', year: YEAR, last_value: 0 },
      { prefix: 'OBRA', year: YEAR, last_value: 0 },
    ],
    drive: {
      connected: false, account_email: null, folder_id: null, folder_name: null,
      connected_at: null, last_ok_at: null, last_error: null,
    },
    settings: {
      id: 1,
      company: {
        name: 'METALPLAFER S.L.', tax_id: 'B12345678', phone: '937 000 000',
        address: 'Carrer del Ferro, 3', city: 'Sabadell', postal_code: '08203',
        email: 'taller@metalplafer.com',
      },
      max_file_mb: 100,
      gap_days: 1,
      backup_retention_days: 30,
      backup: { enabled: true, hour: 2, folder: 'METALPLAFER360 · Copias de seguridad' },
      // SIN DECLARAR, igual que en la base de datos: el límite del plan
      // no se puede consultar, así que nace vacío.
      storage_quota_mb: null, db_quota_mb: null,
      quota_checked_on: null, quota_note: null,
      // MEJORA 4.2 · Sin ningún color cambiado: lo que falta son los de
      // serie, igual que en la base de datos.
      calendar_colors: {},
      updated_at: '2026-01-15T09:00:00Z',
    },
    ...seed,
  };
}

/**
 * El material de los juegos de pruebas que no diga de dónde sale es
 * material PEDIDO, igual que todo lo que había en la base de datos antes
 * de que existiera la distinción. Sin esto, filtrar por «origin» dejaría
 * fuera las filas de los juegos de pruebas que se escribieron antes.
 */
export function createDb(seed = {}) {
  const db = crearDbBase(seed);
  db.materials = db.materials.map((m) => ({
    ...m,
    origin: m.origin ?? 'pedido',
    // MEJORA 3 · Nada nace preparado, igual que en la base de datos.
    prepared: m.prepared ?? false,
  }));

  /*
    PACK 5 · LAS FECHAS DE LOS PROYECTOS DEL JUEGO DE DATOS SE ADOPTAN
    COMO TRAMOS, igual que hace el disparador «zzy_projects_adopta_fechas»
    en la base de datos de verdad.

    Sin esto, un proyecto sembrado con «fab_start» no saldría en el
    calendario —que lee los tramos— y todas las pruebas que ya existían
    empezarían a fallar sin que nada esté mal.

    Los tramos que la propia prueba siembre en «project_spans» se
    respetan: solo se adopta la fase que no tenga ninguno.
  */
  let n = 0;
  for (const p of db.projects) {
    for (const [fase, pre] of [['fabricacion', 'fab'], ['montaje', 'mont']]) {
      const desde = p[`${pre}_start`];
      if (!desde) continue;
      if (db.project_spans.some((s) => s.project_id === p.id && s.phase === fase)) continue;
      n += 1;
      db.project_spans.push({
        id: `span-seed-${n}`,
        project_id: p.id,
        phase: fase,
        starts: desde,
        ends: p[`${pre}_end`] ?? desde,
        note: p[`${pre}_note`] ?? null,
        manual: Boolean(p[`${pre}_manual`]),
        created_by: null,
        is_demo: Boolean(p.is_demo),
        created_at: p.created_at ?? new Date().toISOString(),
        updated_at: p.updated_at ?? new Date().toISOString(),
      });
    }
  }
  return db;
}

/**
 * MEJORA 3 · La regla de cuándo se puede preparar un material, la misma
 * que la restricción «materials_preparado_valido» y la misma que usa la
 * pantalla: lo de almacén, o lo pedido que ya ha llegado.
 */
export const sePuedePreparar = (m) => m.origin === 'almacen' || Boolean(m.received);

/** Fecha de hoy en Madrid, como 'YYYY-MM-DD'. */
export const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const startOfMonth = (iso) => `${iso.slice(0, 7)}-01`;

/**
 * El día laborable más cercano, mirando hacia atrás (hoy, si se trabaja).
 *
 * Las pruebas de calendario necesitan una fecha que se PINTE: un tramo
 * planificado que cae en sábado o domingo no se dibuja (así se decidió en
 * el BLOQUE 3), y la prueba fallaría solo por ejecutarse en fin de
 * semana. Se mira hacia atrás para no salirse de la semana visible.
 */
export function diaLaborable(iso = today()) {
  let d = iso;
  for (let i = 0; i < 7; i++) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();   // 0 domingo, 6 sábado
    if (dow !== 0 && dow !== 6) return d;
    d = addDays(d, -1);
  }
  return iso;
}

/**
 * El PRÓXIMO día laborable, contando desde hoy hacia DELANTE.
 *
 * Hace falta para lo que se tiene que ver en la AGENDA, que va de hoy en
 * adelante. «diaLaborable» camina hacia atrás, así que en sábado o
 * domingo devuelve el viernes pasado: un evento ahí no sale en la agenda,
 * y una prueba que lo esperase fallaría solo los fines de semana.
 */
export function proximoLaborable(iso = today()) {
  let d = iso;
  for (let i = 0; i < 7; i++) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();   // 0 domingo, 6 sábado
    if (dow !== 0 && dow !== 6) return d;
    d = addDays(d, 1);
  }
  return iso;
}

export function mondayOf(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return addDays(iso, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7));
}

/**
 * El «order» de PostgREST. La base de datos de verdad ordena, así que las
 * vistas de mentira también: si no, una prueba de orden pasaría sola.
 */
function applyOrder(rows, url) {
  const order = url.searchParams.get('order');
  if (!order) return rows;
  const keys = order.split(',').map((part) => {
    const [col, ...rest] = part.split('.');
    return {
      col,
      sign: rest.includes('desc') ? -1 : 1,
      nullsLast: !rest.includes('nullsfirst'),
    };
  });
  return [...rows].sort((a, b) => {
    for (const { col, sign, nullsLast } of keys) {
      const x = a[col]; const y = b[col];
      const vacioX = x === null || x === undefined || x === '';
      const vacioY = y === null || y === undefined || y === '';
      if (vacioX && vacioY) continue;
      if (vacioX) return nullsLast ? 1 : -1;
      if (vacioY) return nullsLast ? -1 : 1;
      const diff = String(x).localeCompare(String(y)) * sign;
      if (diff) return diff;
    }
    return 0;
  });
}

/** Filtros de PostgREST que usa la aplicación. */
function applyFilters(rows, url) {
  let out = rows;
  for (const [key, raw] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(key)) continue;

    if (key === 'or') {
      const terms = raw.replace(/^\(|\)$/g, '').split(',');
      out = out.filter((r) => terms.some((t) => {
        const col = t.split('.')[0];
        const value = t.split('.').slice(2).join('.');
        return norm(r[col]).includes(norm(value.replace(/%/g, '')));
      }));
      continue;
    }

    const [op, ...rest] = raw.split('.');
    const value = rest.join('.');
    out = out.filter((r) => {
      const cell = r[key];
      if (op === 'eq') {
        return String(cell) === value
          || (value === 'true' && cell === true) || (value === 'false' && cell === false);
      }
      if (op === 'neq') return String(cell) !== value;
      if (op === 'is') return value === 'null' ? cell === null || cell === undefined : Boolean(cell) === (value === 'true');
      if (op === 'not') {
        const [innerOp, ...innerRest] = value.split('.');
        const innerValue = innerRest.join('.');
        if (innerOp === 'is') return innerValue === 'null' ? cell !== null && cell !== undefined : true;
        if (innerOp === 'in') return !innerValue.replace(/^\(|\)$/g, '').split(',').includes(String(cell));
        return true;
      }
      if (op === 'in') return value.replace(/^\(|\)$/g, '').split(',').includes(String(cell));
      if (op === 'ilike') return norm(cell).includes(norm(value.replace(/%/g, '')));
      if (op === 'lt')  return String(cell) < value;
      if (op === 'lte') return String(cell) <= value;
      if (op === 'gt')  return String(cell) > value;
      if (op === 'gte') return String(cell) >= value;
      if (op === 'cs') {
        const wanted = value.replace(/^\{|\}$/g, '').split(',').filter(Boolean);
        return Array.isArray(cell) && wanted.every((w) => cell.includes(w));
      }
      return true;
    });
  }
  return out;
}

/** Imagen mínima para imitar las fotografías guardadas. */
const PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const ORDER_STATUS_ES = {
  pendiente: 'Pendiente', en_curso: 'En curso',
  realizada: 'Realizada · pendiente de revisión', validada: 'Validada', devuelta: 'Devuelta',
};

const FICHA_STATUS_ES = {
  por_asignar: 'Por asignar', pendiente: 'Pendiente', avanzado: 'Presupuesto avanzado',
  por_revisar: 'Presupuesto por revisar', enviado: 'Presupuesto enviado',
  aceptado: 'Presupuesto aceptado', cancelado: 'Presupuesto cancelado',
  asignada: 'Asignada', realizada: 'Realizada', cancelada: 'Cancelada',
  asignado: 'Asignado', en_curso: 'En curso', realizado: 'Realizado', cerrado: 'Cerrado',
};

/**
 * Los subestados en castellano, como los escribe «label_es» en el
 * historial de verdad. Que esta lista sea la misma que la de la
 * aplicación y la de la base de datos lo vigila
 * tests/unit/catalogos.test.ts: aquí una copia que se quede atrás haría
 * que la prueba del navegador dijera que todo va bien.
 */
const SUBSTATUS_ES = {
  pendiente_visita_tecnica: 'Pendiente visita técnica',
  pendiente_planos: 'Pendiente planos',
  pendiente_material: 'Pendiente material',
  por_empezar: 'Por empezar',
  en_fabricacion: 'En fabricación',
  falta_material: 'Falta material',
  lacado_zincado: 'Lacado-Zincado',
  por_finalizar: 'Por finalizar',
  pendiente_montaje: 'Pendiente de montaje',
  en_montaje: 'En montaje',
  por_finalizar_montaje: 'Por finalizar montaje',
  pendiente_rematar: 'Pendiente de rematar',
};

/** Apartados que se pueden restaurar por separado (igual que en la aplicación). */
const RESTORE_SCOPES = {
  clientes: ['clients', 'client_contacts'],
  fichas: ['fichas'],
  proyectos: ['projects', 'project_substatuses'],
  ordenes: ['work_orders', 'work_order_workers'],
  material: ['materials', 'material_requests'],
  cobros: ['payments'],
  documentos: ['documents', 'comments'],
  usuarios: ['profiles'],
  configuracion: ['app_settings', 'code_counters'],
  historial: ['audit_log'],
};

/**
 * Al restaurar, los valores llegan como texto (vienen de un CSV). La base
 * de datos los convierte al tipo de cada columna; aquí se imita mirando
 * qué tipo tiene ese mismo dato en una fila que ya existe.
 */
function convertirFila(fila, referencia) {
  const salida = {};
  for (const [clave, valor] of Object.entries(fila)) {
    if (valor === null || valor === undefined) { salida[clave] = null; continue; }
    if (typeof valor !== 'string') { salida[clave] = valor; continue; }

    const modelo = referencia?.[clave];
    if (typeof modelo === 'boolean' || valor === 'true' || valor === 'false') {
      salida[clave] = valor === '' ? null : valor === 'true';
    } else if (typeof modelo === 'number') {
      salida[clave] = valor === '' ? null : Number(valor);
    } else if (valor === '' && modelo !== '') {
      salida[clave] = null;
    } else {
      salida[clave] = valor;
    }
  }
  return salida;
}

/** Orden de dependencia: primero lo que otros necesitan. */
const BACKUP_ORDER = [
  'app_settings', 'code_counters', 'profiles', 'clients', 'client_contacts', 'fichas',
  'projects', 'project_substatuses', 'work_orders', 'work_order_workers',
  'materials', 'material_requests', 'payments', 'documents', 'comments', 'audit_log',
];

/** Los informes enseñan los estados en castellano, como label_es() en la base. */
const BILLING_LABEL = {
  por_facturar: 'Por facturar', pendiente_cobro: 'Pendiente de cobro',
  cobrado_parcial: 'Cobrado parcialmente', cobrado: 'Cobrado',
};

/** Tablas que se vacían al limpiar los datos de ejemplo, en orden. */
// La misma lista que «clear_demo» en 31_obras.sql, en el mismo orden:
// de la tabla más dependiente a la menos.
const DEMO_TABLES = [
  'comments', 'documents', 'payments', 'material_requests', 'materials',
  'work_reports', 'project_workers',
  'work_order_workers', 'work_orders', 'project_substatuses',
  'calendar_notes', 'work_extras', 'projects', 'works',
  'fichas', 'client_contacts', 'clients',
  'non_working_days', 'notifications', 'audit_log',
];

const cuentaDemo = (filas) => (Array.isArray(filas) ? filas.filter((r) => r.is_demo).length : 0);

function demoResumen(db, people = []) {
  return {
    hay_datos: db.clients.some((c) => c.is_demo),
    clientes: cuentaDemo(db.clients),
    fichas: cuentaDemo(db.fichas),
    proyectos: cuentaDemo(db.projects),
    trabajadores: people.filter((p) => p.is_demo).length,
    ordenes: cuentaDemo(db.work_orders),
    materiales: cuentaDemo(db.materials),
    documentos: cuentaDemo(db.documents),
    cobros: cuentaDemo(db.payments),
  };
}

/**
 * Un ejemplo reducido: aquí solo hace falta comprobar que se pone, que
 * se ve y que al limpiarlo NO se lleva por delante lo de verdad. Los
 * volúmenes exactos (10 clientes, 15 fichas…) se prueban contra
 * PostgreSQL en tests/sql/70_tests_fase7.sql.
 */
function sembrarDemo(db, people) {
  const hoy = today();
  for (let i = 1; i <= 3; i++) {
    db.clients.push({
      id: `demo-c${i}`, kind: 'empresa', name: `Cliente de ejemplo ${i}`,
      tax_id: `B9900000${i}`, phone: '937 000 00' + i, email: null,
      address: 'Carrer de Prova, ' + i, city: 'Sabadell', postal_code: '08201',
      notes: null, active: true, archived_at: null, is_demo: true,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    db.projects.push({
      id: `demo-p${i}`, code: `PROY-${YEAR}-90${i}`, client_id: `demo-c${i}`, contact_id: null,
      source_ficha_id: null, name: `Proyecto de ejemplo ${i}`, description: null,
      measures: null, finish: null, location: null, address: null, observations: null,
      budget_amount: 1000 * i, advance_amount: null, budget_hours_fab: 8, budget_hours_mont: 4,
      phase: 'fabricacion', no_assembly: false, billing_status: 'por_facturar',
      finished_at: null, archived_at: null, is_demo: true,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    db.work_orders.push({
      id: `demo-o${i}`, code: `OT-${YEAR}-90${i}`, project_id: `demo-p${i}`,
      type: 'fabricacion', scheduled_date: hoy, description: 'Trabajo de ejemplo',
      planned_hours: 8, admin_notes: null, status: 'pendiente', submitted_at: null,
      validated_at: null, validated_by: null, returned_at: null, return_reason: null,
      archived_at: null, is_demo: true,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    db.materials.push({
      id: `demo-m${i}`, project_id: `demo-p${i}`, order_id: null,
      name: `Material de ejemplo ${i}`, units: 5, supplier: 'Proveedor de ejemplo',
      ordered_on: hoy, expected_on: hoy, received: false, notes: null,
      late_notified_on: null, archived_at: null, is_demo: true,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
  }
  people.push({
    id: 'demo-u1', full_name: 'Jordi Pujol Camps', username: 'demo.jordi',
    email: 'demo.jordi@demo.metalplafer', role: 'worker', phone: '600 111 002',
    active: true, preferences: {}, is_demo: true,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
}

const PREFIX = { presupuesto: 'PRES', visita: 'VIS', aviso: 'AVI' };
const NEXT_WHEN_ASSIGNED = { presupuesto: 'pendiente', visita: 'asignada', aviso: 'asignado' };
// El orden importa: es el que usa el reparto por fase del panel y el
// informe de proyectos. «pendiente_visita_tecnica» va la primera desde
// la migración 68, igual que en el tipo enumerado de la base de datos.
const PHASES = ['pendiente_visita_tecnica', 'preparacion', 'fabricacion',
  'montaje', 'facturacion', 'finalizado'];
const PHASE_LABEL = {
  pendiente_visita_tecnica: 'Pendiente de visita técnica',
  preparacion: 'En preparación', fabricacion: 'Fabricación', montaje: 'Montaje',
  facturacion: 'Facturación', finalizado: 'Finalizado',
};

/**
 * Instala el Supabase de mentira en un contexto del navegador.
 * `getUser` decide quién ha iniciado sesión (o null para fallar el acceso).
 */
export async function stubSupabase(context, {
  db, getUser = () => ADMIN, people = [ADMIN, WORKER], driveConfigured = true,
} = {}) {
  const actor = () => getUser() ?? ADMIN;
  const actorName = () => actor().full_name;

  const registrar = (summary, entityCode, entityType = 'x') => {
    db.audit_log.unshift({
      id: db.audit_log.length + 1, occurred_at: new Date().toISOString(),
      actor_id: actor().id, actor_name: actorName(), action: 'insert',
      entity_type: entityType, entity_id: null, entity_code: entityCode, summary, details: {},
    });
  };

  /**
   * PACK 5 · EL ESPEJO. Recalcula las cuatro columnas de fechas de un
   * proyecto a partir de sus tramos: el sobre —primer inicio, último
   * final—, si hay alguno a mano, y la observación del primero.
   *
   * Es lo mismo que hace «sync_project_spans» en la base de datos, y
   * está aquí por el mismo motivo que todo este archivo: que la prueba
   * del navegador compruebe el comportamiento de verdad.
   */
  const espejoTramos = (projectId) => {
    const p = db.projects.find((x) => x.id === projectId);
    if (!p) return;
    for (const [fase, pre] of [['fabricacion', 'fab'], ['montaje', 'mont']]) {
      const suyos = db.project_spans
        .filter((s) => s.project_id === projectId && s.phase === fase)
        .sort((a2, b2) => a2.starts.localeCompare(b2.starts));
      p[`${pre}_start`] = suyos.length ? suyos[0].starts : null;
      p[`${pre}_end`] = suyos.length ? suyos.reduce((m, s) => (s.ends > m ? s.ends : m), suyos[0].ends) : null;
      p[`${pre}_manual`] = suyos.some((s) => s.manual);
      p[`${pre}_note`] = suyos.length ? suyos[0].note ?? null : null;
    }
    p.updated_at = new Date().toISOString();
  };

  /**
   * PACK 5 · LO MISMO QUE EL DISPARADOR «zzy_projects_adopta_fechas».
   *
   * Hay funciones de siempre —la planificación automática, escribir las
   * fechas a mano, arrastrar una fase, cambiar la gente— que escriben
   * las columnas del proyecto. En la base de datos un disparador las
   * convierte en tramos; aquí hace falta lo mismo, porque si no, lo que
   * escriben no llegaría al calendario, que lee los tramos.
   *
   * La regla es la misma y va en un solo sentido:
   *   · fecha y la fase sin tramos → se crea uno;
   *   · fecha en nulo              → se quitan los de esa fase;
   *   · fecha y la fase CON tramos → no se toca nada, y el espejo
   *                                  vuelve a ser el sobre de los tramos.
   */
  const adoptarFechas = (projectId) => {
    const p = db.projects.find((x) => x.id === projectId);
    if (!p) return;
    for (const [fase, pre] of [['fabricacion', 'fab'], ['montaje', 'mont']]) {
      const desde = p[`${pre}_start`];
      const tiene = db.project_spans.some(
        (s) => s.project_id === p.id && s.phase === fase);
      if (!desde) {
        if (tiene) {
          db.project_spans = db.project_spans.filter(
            (s) => !(s.project_id === p.id && s.phase === fase));
        }
      } else if (!tiene) {
        db.project_spans.push({
          id: `span-${Math.random().toString(36).slice(2, 8)}`,
          project_id: p.id, phase: fase, starts: desde,
          ends: p[`${pre}_end`] ?? desde, note: p[`${pre}_note`] ?? null,
          manual: Boolean(p[`${pre}_manual`]), created_by: null,
          is_demo: Boolean(p.is_demo),
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        });
      }
    }
    espejoTramos(p.id);
  };

  /**
   * PACK 5 · DEJAR LA FASE CON UN SOLO TRAMO, el de sus columnas.
   *
   * Es lo que hacen en la base de datos «set_phase_dates»,
   * «move_project_phase», «plan_project» y «set_phase_workers»: siguen
   * siendo funciones de «un tramo por fase», que es lo que eran. Aquí se
   * reproduce igual, leyendo las columnas que esas funciones acaban de
   * escribir y dejando después el espejo al día.
   *
   * Con «soloAuto» se respetan los tramos puestos a mano, que es lo que
   * hace la planificación automática.
   */
  const tramoDesdeColumnas = (projectId, fase, { soloAuto = false, sinEspejo = false } = {}) => {
    const p = db.projects.find((x) => x.id === projectId);
    if (!p) return;
    const pre = fase === 'fabricacion' ? 'fab' : 'mont';
    db.project_spans = db.project_spans.filter(
      (s) => !(s.project_id === projectId && s.phase === fase && (!soloAuto || !s.manual)));
    if (p[`${pre}_start`]) {
      db.project_spans.push({
        id: `span-${Math.random().toString(36).slice(2, 8)}`,
        project_id: projectId, phase: fase,
        starts: p[`${pre}_start`], ends: p[`${pre}_end`] ?? p[`${pre}_start`],
        note: p[`${pre}_note`] ?? null, manual: Boolean(p[`${pre}_manual`]),
        created_by: actor()?.id ?? null, is_demo: Boolean(p.is_demo),
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      });
    }
    /*
      «sinEspejo» hace falta cuando se convierten LAS DOS FASES seguidas:
      el espejo recalcula las cuatro columnas a partir de los tramos, así
      que si se llamara después de la primera fase, borraría las columnas
      de la segunda —que todavía no tiene tramo— y la segunda vuelta no
      encontraría nada que convertir. Se convierten las dos y se refleja
      una vez.
    */
    if (!sinEspejo) espejoTramos(projectId);
  };

  /**
   * PACK 5 · ADOPCIÓN PEREZOSA, ANTES DE LEER.
   *
   * Muchas pruebas que ya existían escriben las fechas de un proyecto
   * directamente en «db.projects[0].fab_start = …», DESPUÉS de haber
   * construido la base. Eso no pasa por ninguna función, así que no hay
   * manera de convertirlo en tramos en el momento de escribirlo.
   *
   * La base de datos de verdad lo resuelve con un disparador, que se
   * dispara sí o sí. Aquí se resuelve adoptando justo antes de leer: el
   * resultado es el mismo y ninguna de esas pruebas se tiene que tocar.
   */
  const adoptarTodo = () => { db.projects.forEach((p) => adoptarFechas(p.id)); };

  /** ¿Pisa algún otro tramo de la misma fase y el mismo proyecto? */
  const solapa = (projectId, phase, starts, ends, exceptoId) => db.project_spans.some(
    (s) => s.project_id === projectId && s.phase === phase && s.id !== exceptoId
      && s.starts <= ends && s.ends >= starts,
  );

  /** Los tramos de una fase, en orden. */
  const tramosDe = (projectId, phase) => db.project_spans
    .filter((s) => s.project_id === projectId && s.phase === phase)
    .sort((a2, b2) => a2.starts.localeCompare(b2.starts));

  const avisar = (userId, kind, title, body, orderId) => {
    if (!userId || userId === actor().id) return;
    db.notifications.unshift({
      id: `noti-${Math.random().toString(36).slice(2, 8)}`,
      user_id: userId, kind, title, body: body ?? null, order_id: orderId ?? null,
      read_at: null, is_demo: false, created_at: new Date().toISOString(),
    });
  };

  /**
   * ¿PUEDE ESTA PERSONA COMENTAR AQUÍ?
   *
   * La misma regla que «can_comment_on» en la base de datos y que la
   * política «comments_insert»: administración, o estar asignado a ese
   * proyecto, aviso, orden o parte. Una obra solo la comenta
   * administración.
   */
  const puedeComentar = (user, b) => {
    if (user.role === 'admin') return true;
    if (b.p_project) return assignedProjects(user).has(b.p_project);
    if (b.p_ficha) return assignedFichas(user).has(b.p_ficha);
    if (b.p_order) {
      return db.work_order_workers.some(
        (ow) => ow.order_id === b.p_order && ow.worker_id === user.id);
    }
    if (b.p_report) return canReadReport(user, b.p_report);
    return false;
  };

  const orderCaption = (order) => {
    const project = db.projects.find((p) => p.id === order.project_id);
    return `${order.code} · ${order.type === 'montaje' ? 'Montaje' : 'Fabricación'} · `
      + `${order.scheduled_date.split('-').reverse().join('/')}`
      + (project ? ` · ${project.name}` : '');
  };

  /** Mismo recálculo del estado de cobro que hace la base de datos. */
  const recomputeBilling = (project) => {
    const total = Number(project.budget_amount ?? 0);
    const cobrado = db.payments.filter((p) => p.project_id === project.id && !p.voided_at)
      .reduce((t, p) => t + Number(p.amount), 0);
    const antes = project.billing_status;
    if (cobrado > 0 && total > 0 && cobrado >= total) project.billing_status = 'cobrado';
    else if (cobrado > 0) project.billing_status = 'cobrado_parcial';
    else if (['cobrado', 'cobrado_parcial'].includes(antes)) project.billing_status = 'pendiente_cobro';
    project.updated_at = new Date().toISOString();
  };

  /** Mismo recálculo que hace la base de datos con los partes. */
  const recompute = (order) => {
    if (order.status === 'validada') return;
    const parts = db.work_order_workers.filter((w) => w.order_id === order.id);
    const sent = parts.filter((w) => w.submitted_at).length;
    const touched = parts.filter((w) => w.submitted_at || Number(w.hours ?? 0) > 0
      || (w.work_done ?? '').trim()).length;
    if (parts.length > 0 && sent === parts.length) {
      order.status = 'realizada';
      order.submitted_at = order.submitted_at ?? new Date().toISOString();
    } else if (touched > 0) {
      order.status = 'en_curso';
      order.submitted_at = null;
    } else if (order.status !== 'devuelta') {
      order.status = 'pendiente';
      order.submitted_at = null;
    }
    order.updated_at = new Date().toISOString();
  };

  const embed = (table, row) => {
    if (table === 'clients') {
      const fichas = db.fichas.filter((f) => f.client_id === row.id && !f.archived_at);
      return {
        ...row,
        activity: {
          client_id: row.id,
          budgets: fichas.filter((f) => f.type === 'presupuesto').length,
          visits: fichas.filter((f) => f.type === 'visita').length,
          notices: fichas.filter((f) => f.type === 'aviso').length,
          open_notices: fichas.filter((f) => f.type === 'aviso' && !['realizado', 'cerrado'].includes(f.status)).length,
          last_activity: fichas[0]?.created_at ?? null,
        },
      };
    }
    if (table === 'fichas') {
      const client = db.clients.find((c) => c.id === row.client_id) ?? null;
      const person = people.find((p) => p.id === row.assigned_to) ?? null;
      return {
        ...row,
        client: client ? { id: client.id, name: client.name, phone: client.phone, kind: client.kind } : null,
        contact: null,
        assignee: person ? { id: person.id, full_name: person.full_name } : null,
      };
    }
    if (table === 'projects') {
      const client = db.clients.find((c) => c.id === row.client_id) ?? null;
      const source = db.fichas.find((f) => f.id === row.source_ficha_id) ?? null;
      const contact = db.client_contacts.find((k) => k.id === row.contact_id) ?? null;
      return {
        ...row,
        client: client
          ? { id: client.id, name: client.name, phone: client.phone, kind: client.kind, address: client.address }
          : null,
        contact: contact ? { id: contact.id, name: contact.name, phone: contact.phone } : null,
        source: source ? { id: source.id, code: source.code } : null,
        substatuses: db.project_substatuses
          .filter((s) => s.project_id === row.id)
          .map((s) => ({ phase: s.phase, substatus: s.substatus })),
        // BLOQUE 4: la obra que lo agrupa, si pertenece a alguna.
        work: (() => {
          const w = (db.works ?? []).find((x) => x.id === row.work_id);
          // MEJORA 1 · El COLOR viene con la obra: es lo que tiñe la
          // pastilla del código del proyecto en el listado.
          return w ? { id: w.id, code: w.code, name: w.name, color: w.color ?? null } : null;
        })(),
      };
    }
    if (table === 'works') {
      const client = db.clients.find((c) => c.id === row.client_id) ?? null;
      return { ...row, client: client ? { id: client.id, name: client.name } : null };
    }
    // MEJORA 6 · Una solicitud de correo con lo que la pantalla enseña:
    // su cliente, quién la revisó y a qué se vinculó.
    if (table === 'mail_requests') {
      const client = db.clients.find((c) => c.id === row.client_id) ?? null;
      const revisor = people.find((x) => x.id === row.reviewed_by) ?? null;
      const ficha = db.fichas.find((f) => f.id === row.target_ficha_id) ?? null;
      const proyecto = db.projects.find((x) => x.id === row.target_project_id) ?? null;
      return {
        ...row,
        client: client
          ? { id: client.id, name: client.name, phone: client.phone, kind: client.kind }
          : null,
        reviewer: revisor ? { id: revisor.id, full_name: revisor.full_name } : null,
        target_ficha: ficha ? { id: ficha.id, code: ficha.code, type: ficha.type } : null,
        target_project: proyecto
          ? { id: proyecto.id, code: proyecto.code, name: proyecto.name }
          : null,
      };
    }
    if (table === 'work_orders') {
      const project = db.projects.find((p) => p.id === row.project_id) ?? null;
      const client = project ? db.clients.find((c) => c.id === project.client_id) ?? null : null;
      const validator = people.find((p) => p.id === row.validated_by) ?? null;
      return {
        ...row,
        project: project ? {
          id: project.id, code: project.code, name: project.name, address: project.address,
          phase: project.phase, measures: project.measures, finish: project.finish,
          location: project.location,
          client: client ? { id: client.id, name: client.name, phone: client.phone } : null,
        } : null,
        validator: validator ? { full_name: validator.full_name } : null,
      };
    }
    if (table === 'work_order_workers') {
      const worker = people.find((p) => p.id === row.worker_id) ?? null;
      const order = db.work_orders.find((o) => o.id === row.order_id) ?? null;
      return {
        ...row,
        worker: worker ? { id: worker.id, full_name: worker.full_name } : null,
        order: order
          ? { scheduled_date: order.scheduled_date, status: order.status, archived_at: order.archived_at }
          : null,
      };
    }
    if (table === 'materials') {
      const project = db.projects.find((p) => p.id === row.project_id) ?? null;
      const order = db.work_orders.find((o) => o.id === row.order_id) ?? null;
      return {
        ...row,
        project: project ? { id: project.id, code: project.code, name: project.name } : null,
        order: order ? { id: order.id, code: order.code } : null,
      };
    }
    if (table === 'work_reports') {
      const worker = people.find((x) => x.id === row.worker_id) ?? null;
      const project = db.projects.find((x) => x.id === row.project_id) ?? null;
      const ficha = db.fichas.find((x) => x.id === row.ficha_id) ?? null;
      return {
        ...row,
        worker: worker ? { id: worker.id, full_name: worker.full_name } : null,
        project: project ? { id: project.id, code: project.code, name: project.name } : null,
        ficha: ficha
          ? { id: ficha.id, code: ficha.code, title: ficha.title ?? null, type: ficha.type }
          : null,
      };
    }
    if (table === 'material_requests') {
      const worker = people.find((p) => p.id === row.worker_id) ?? null;
      const project = db.projects.find((p) => p.id === row.project_id) ?? null;
      const order = db.work_orders.find((o) => o.id === row.order_id) ?? null;
      return {
        ...row,
        worker: worker ? { id: worker.id, full_name: worker.full_name } : null,
        project: project ? { id: project.id, code: project.code, name: project.name } : null,
        order: order ? { id: order.id, code: order.code } : null,
      };
    }
    if (table === 'comments') {
      const author = people.find((p) => p.id === row.author_id) ?? ADMIN;
      return { ...row, author: { full_name: author.full_name, role: author.role } };
    }
    if (table === 'documents') {
      const uploader = people.find((p) => p.id === row.uploaded_by) ?? ADMIN;
      return { ...row, uploader: { full_name: uploader.full_name } };
    }
    return row;
  };

  // -------------------------------------------------------------------
  // Se imitan los permisos de la base de datos: un trabajador solo ve sus
  // órdenes, sus partes, sus avisos y los proyectos de esas órdenes.
  // (Las reglas de verdad se prueban contra PostgreSQL en tests/sql.)
  // -------------------------------------------------------------------
  const myOrderIds = (user) => new Set(
    db.work_order_workers.filter((w) => w.worker_id === user.id).map((w) => w.order_id),
  );

  /**
   * A qué proyectos entra una persona: por estar asignada (BLOQUE 1) o,
   * mientras las órdenes sigan existiendo, por tener una orden viva.
   */
  const assignedProjects = (user) => {
    const mine = myOrderIds(user);
    const ids = new Set(
      db.work_orders.filter((o) => mine.has(o.id) && !o.archived_at).map((o) => o.project_id),
    );
    (db.project_workers ?? [])
      .filter((pw) => pw.worker_id === user.id)
      .forEach((pw) => ids.add(pw.project_id));
    return ids;
  };

  /**
   * ¿PUEDO LEER ESTE PARTE? · lo rellené yo o estuve en ese trabajo.
   * Leer, no editar: editarlo sigue siendo del autor.
   */
  const canReadReport = (user, reportId) => {
    if (!user) return false;
    const r = db.work_reports.find((x) => x.id === reportId);
    if (r && r.worker_id === user.id) return true;
    return (db.work_report_workers ?? [])
      .some((w) => w.report_id === reportId && w.worker_id === user.id);
  };

  /**
   * LAS HORAS REALMENTE TRABAJADAS · como la vista «hours_worked».
   *
   * El autor de cada parte validado, los que le acompañaron (cada uno
   * con SUS horas) y las órdenes validadas. Solo lo VALIDADO.
   *
   * El autor no puede estar en «work_report_workers», así que nadie se
   * cuenta dos veces.
   */
  const horasTrabajadas = () => {
    const filas = [];
    db.work_reports.filter((r) => r.status === 'validado').forEach((r) => {
      if (r.hours != null) {
        filas.push({ origen: 'parte', source_id: r.id, worker_id: r.worker_id,
          project_id: r.project_id ?? null, ficha_id: r.ficha_id ?? null,
          work_type: r.work_type, work_date: r.work_date, hours: Number(r.hours) });
      }
      (db.work_report_workers ?? []).filter((w) => w.report_id === r.id).forEach((w) => {
        filas.push({ origen: 'parte', source_id: r.id, worker_id: w.worker_id,
          project_id: r.project_id ?? null, ficha_id: r.ficha_id ?? null,
          work_type: r.work_type, work_date: r.work_date, hours: Number(w.hours) });
      });
    });
    db.work_orders.filter((o) => !o.archived_at && o.status === 'validada').forEach((o) => {
      db.work_order_workers.filter((w) => w.order_id === o.id && w.hours != null)
        .forEach((w) => filas.push({ origen: 'orden', source_id: o.id,
          worker_id: w.worker_id, project_id: o.project_id ?? null, ficha_id: null,
          work_type: o.type, work_date: o.scheduled_date, hours: Number(w.hours) }));
    });
    return filas;
  };

  /**
   * CON QUIÉN SE PUEDE COMPARTIR UN PARTE · los asignados al MISMO
   * proyecto o al MISMO aviso. Lo usan la lista de candidatos Y el
   * guardado, igual que en la base de datos, para que no discrepen.
   */
  const enElMismoTrabajo = (r, workerId) => {
    if (r.project_id) {
      return (db.project_workers ?? [])
        .some((pw) => pw.project_id === r.project_id && pw.worker_id === workerId);
    }
    if (r.ficha_id) {
      const f = db.fichas.find((x) => x.id === r.ficha_id);
      return (db.ficha_workers ?? [])
          .some((fw) => fw.ficha_id === r.ficha_id && fw.worker_id === workerId)
        || f?.assigned_to === workerId;
    }
    return false;
  };

  /**
   * A QUÉ FICHAS ENTRA UNA PERSONA · los dos caminos, como en la base
   * de datos: por ser el responsable («assigned_to», el de siempre) o
   * por estar en el equipo del aviso («ficha_workers», el nuevo).
   */
  const assignedFichas = (user) => {
    const ids = new Set(
      db.fichas
        .filter((f) => f.assigned_to === user.id
          && ['visita', 'aviso'].includes(f.type) && !f.archived_at)
        .map((f) => f.id),
    );
    (db.ficha_workers ?? [])
      .filter((fw) => fw.worker_id === user.id)
      .forEach((fw) => {
        const f = db.fichas.find((x) => x.id === fw.ficha_id);
        if (f && ['visita', 'aviso'].includes(f.type) && !f.archived_at) ids.add(f.id);
      });
    return ids;
  };

  /** ¿Se trabaja ese día? Lunes a viernes y que no sea festivo. */
  const esLaborable = (day) => {
    const d = new Date(`${day}T12:00:00`);
    const dow = d.getDay();            // 0 domingo, 6 sábado
    if (dow === 0 || dow === 6) return false;
    return !(db.non_working_days ?? []).some((x) => x.day === day);
  };
  const sumarDias = (day, n) => {
    const d = new Date(`${day}T12:00:00`);
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const siguienteLaborable = (day) => {
    let d = day;
    for (let i = 0; i < 400 && !esLaborable(d); i++) d = sumarDias(d, 1);
    return d;
  };
  const sumarLaborables = (day, n) => {
    let d = siguienteLaborable(day);
    for (let i = 0; i < n; i++) d = siguienteLaborable(sumarDias(d, 1));
    return d;
  };
  const finDeTramo = (desde, dias) => sumarLaborables(desde, Math.max(dias, 1) - 1);
  const diasDeTrabajo = (horas, gente) => (Number(horas) > 0
    ? Math.max(1, Math.ceil(Number(horas) / Math.max(Number(gente) || 2, 1) / 8))
    : 0);
  const margenLibre = () => Math.max(Math.floor(Number(db.settings.gap_days ?? 1)), 0);

  /** Los días que ocupa un tramo (los no laborables no se pintan). */
  const diasDelTramo = (desde, hasta, aMano) => {
    const out = [];
    let d = desde;
    for (let i = 0; i < 400 && d <= hasta; i++) {
      if (aMano || esLaborable(d)) out.push(d);
      d = sumarDias(d, 1);
    }
    return out;
  };

  const visible = (table, rows) => {
    const user = getUser();
    if (!user || user.role === 'admin') return rows;
    const mine = myOrderIds(user);
    const myProjects = assignedProjects(user);
    if (table === 'work_orders') return rows.filter((r) => mine.has(r.id) && !r.archived_at);
    if (table === 'work_order_workers') return rows.filter((r) => r.worker_id === user.id);
    if (table === 'notifications') return rows.filter((r) => r.user_id === user.id);
    // BLOQUE 1: «projects» es de administración. Ahí están el importe y la
    // paga y señal, y RLS filtra filas, no columnas: el trabajador no saca
    // ni una. Entra por la vista «worker_projects», que no las tiene.
    if (table === 'projects') return [];
    // Cada uno ve sus partes Y los partes en los que estuvo.
    if (table === 'work_reports') {
      return rows.filter((r) => r.worker_id === user.id || canReadReport(user, r.id));
    }
    if (table === 'work_report_workers') {
      return rows.filter((r) => canReadReport(user, r.report_id));
    }
    if (table === 'project_workers') {
      return rows.filter((r) => assignedProjects(user).has(r.project_id));
    }
    // Igual que «project_workers»: de la tabla solo le llegan las filas
    // de los avisos en los que está.
    if (table === 'ficha_workers') {
      return rows.filter((r) => assignedFichas(user).has(r.ficha_id));
    }
    if (table === 'clients') {
      const ids = new Set(db.projects.filter((p) => myProjects.has(p.id)).map((p) => p.client_id));
      return rows.filter((r) => ids.has(r.id));
    }
    // BLOQUE 5: «fichas» guarda el IMPORTE y RLS filtra filas, no
    // columnas. La tabla es de administración; el trabajador entra por
    // «worker_fichas», que se construye sin la columna del dinero.
    if (table === 'fichas') return [];
    // MEJORA 6 · La bandeja es de administración, igual que las fichas.
    if (table === 'mail_requests') return [];
    // GESTIONES INTERNAS · el tablero entero es de administración. Las
    // tres tablas exigen «is_admin()» en sus políticas, así que a un
    // trabajador no le llega ni una fila de ninguna.
    if (table.startsWith('internal_')) return [];
    if (table === 'documents' || table === 'comments') {
      // Los partes que puedo LEER: los míos y los que compartí. Igual
      // que «can_read_report» en la base de datos.
      const misPartes = new Set(db.work_reports
        .filter((x) => canReadReport(user, x.id)).map((x) => x.id));
      // «mail_request_id» no está en la lista a propósito: los adjuntos
      // de un correo son de administración mientras la solicitud no se
      // convierta en algo que el trabajador tenga asignado.
      const suyo = (r) => (r.order_id && mine.has(r.order_id))
        || (r.project_id && myProjects.has(r.project_id))
        || (r.ficha_id && assignedFichas(user).has(r.ficha_id))
        || (r.report_id && misPartes.has(r.report_id));
      // BLOQUE 2: la documentación administrativa no se le devuelve, y
      // el almacén tampoco le firmaría el enlace del archivo.
      if (table === 'documents') {
        return rows.filter((r) => suyo(r) && r.scope !== 'administrativa');
      }
      return rows.filter(suyo);
    }
    if (table === 'audit_log') return rows.filter((r) => r.actor_id === user.id);
    if (table === 'materials') return rows.filter((r) => myProjects.has(r.project_id));
    if (table === 'material_requests') return rows.filter((r) => r.worker_id === user.id);
    // Económico y administración: un trabajador no ve nada de esto, aunque
    // pida la tabla a mano. (En Supabase lo impiden las políticas RLS.)
    // BLOQUE 4: las obras, sus extras y sus cuentas, lo mismo.
    if (table === 'payments' || table === 'backups' || table === 'code_counters'
        || table === 'works' || table === 'work_extras') return [];
    // Los PROVEEDORES, lo mismo: llevan teléfonos, correos y condiciones
    // de compra. El trabajador sigue viendo el material de su proyecto
    // por «materials», que es por donde lo veía antes.
    if (table === 'suppliers' || table === 'material_suppliers') return [];
    return rows;
  };

  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const wantsObject = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object+json');
    const wantsCount = (request.headers()['prefer'] ?? '').includes('count=exact');
    const body = () => { try { return request.postDataJSON(); } catch { return null; } };

    /** Casi todo lo de administración se comprueba así. */
    const soloAdmin = () => (getUser()?.role !== 'admin');

    const json = (data, extraHeaders = {}) => route.fulfill({
      status: 200,
      headers: {
        'content-type': 'application/json',
        'access-control-expose-headers': 'content-range',
        ...extraHeaders,
      },
      body: JSON.stringify(data),
    });

    const count = (total) => route.fulfill({
      status: 206,
      headers: {
        'content-type': 'application/json',
        'content-range': `0-0/${total}`,
        'access-control-expose-headers': 'content-range',
      },
      body: '[]',
    });

    const fail = (message, code = '22023') => route.fulfill({
      status: 400,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message, code }),
    });

    // ---------------- Almacenamiento de archivos ----------------
    if (path.startsWith('/storage/v1/')) {
      const rest = path.replace('/storage/v1/', '');

      // Miniaturas y enlaces temporales: se devuelve una imagen real para
      // que el navegador pueda pintarla igual que lo haría Supabase.
      if (method === 'GET') {
        return route.fulfill({
          status: 200, headers: { 'content-type': 'image/png' },
          body: Buffer.from(PIXEL_PNG, 'base64'),
        });
      }

      if (method === 'POST' && rest.startsWith('object/sign/documentos')) {
        const paths = body()?.paths;
        if (Array.isArray(paths)) {
          return json(paths.map((p) => ({
            path: p, error: null, signedURL: `/object/sign/documentos/${p}?token=prueba`,
          })));
        }
        const single = rest.replace('object/sign/documentos/', '');
        return json({ signedURL: `/object/sign/documentos/${single}?token=prueba` });
      }

      if (method === 'POST' || method === 'PUT') {
        return json({ Key: rest.replace('object/', '') });
      }
      return json({ message: 'ok' });
    }

    // ---------------- Acceso ----------------
    if (path.startsWith('/auth/v1/token')) {
      const user = getUser();
      if (!user) {
        return route.fulfill({
          status: 400, contentType: 'application/json',
          body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }),
        });
      }
      return json({
        access_token: 'token-de-prueba', token_type: 'bearer', expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'refresco',
        user: {
          id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated',
          app_metadata: {}, user_metadata: {}, created_at: user.created_at,
        },
      });
    }
    if (path.startsWith('/auth/v1/')) return route.fulfill({ status: 204, body: '' });

    // ---------------- Funciones ----------------
    /**
     * «touch_activity»: apunta que quien llama sigue usando la
     * aplicación.
     *
     * Se comporta como la de verdad en las tres cosas que importan para
     * las pruebas: escribe SOLO la fila de quien llama, no acepta
     * parámetros, y respeta el freno de los cinco minutos. Sin el freno,
     * una prueba no podría distinguir «se apuntó una vez» de «se apuntó
     * en cada clic».
     */
    /**
     * MEJORA 1 · «set_work_color»: el color de una obra.
     *
     * Se comporta como la de verdad en lo que importa para las pruebas:
     * normaliza a minúsculas, acepta nulo o vacío para quitarlo, y
     * rechaza lo que no sea «#rrggbb».
     */
    if (path === '/rest/v1/rpc/set_work_color') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const { p_work, p_color } = body() ?? {};
      const obra = db.works.find((w) => w.id === p_work);
      if (!obra) return fail('No se encuentra la obra');
      const limpio = String(p_color ?? '').trim().toLowerCase();
      if (limpio && !/^#[0-9a-f]{6}$/.test(limpio)) {
        return fail('El color de una obra se escribe como «#rrggbb», por ejemplo «#2e7d5b»');
      }
      obra.color = limpio || null;
      return json(obra);
    }

    /**
     * MEJORA 7 · «set_aviso_billing»: terminar un aviso, con o sin
     * factura, y marcarlo facturado.
     *
     * Mueve el estado y la situación A LA VEZ, igual que la de verdad, y
     * se niega a facturar lo que no estuviera pendiente.
     */
    if (path === '/rest/v1/rpc/set_aviso_billing') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const { p_ficha, p_state } = body() ?? {};
      const f = db.fichas.find((x) => x.id === p_ficha);
      if (!f) return fail('No se encuentra el aviso');
      if (f.type !== 'aviso') return fail('Esto solo vale para los avisos');
      if (p_state !== null && !['pendiente', 'facturado', 'sin_facturacion'].includes(p_state)) {
        return fail('Esa situación de facturación no existe');
      }
      if (p_state === 'facturado' && f.billing_state !== 'pendiente') {
        return fail('Solo se puede marcar como facturado un aviso que estuviera '
          + 'pendiente de facturar');
      }
      f.status = p_state === 'pendiente' ? 'realizado'
        : p_state === 'sin_facturacion' ? 'cerrado'
        : p_state === 'facturado' ? 'cerrado'
        : 'en_curso';
      f.billing_state = p_state ?? null;
      return json(f);
    }

    if (path === '/rest/v1/rpc/touch_activity') {
      const actual = getUser();
      if (!actual) return json(null, 401);
      db.actividad = db.actividad ?? {};
      const antes = db.actividad[actual.id];
      const ahora = Date.now();
      if (!antes || ahora - new Date(antes).getTime() >= 5 * 60_000) {
        db.actividad[actual.id] = new Date(ahora).toISOString();
        db.actividadEscrituras = (db.actividadEscrituras ?? 0) + 1;
      }
      return json(null);
    }

    if (path === '/rest/v1/rpc/client_config') {
      // MEJORA 4.2 · Los colores del calendario llegan por aquí, igual
      // que en la base de datos: una sola consulta al entrar, y los
      // mismos para administración y para el trabajador.
      return json({
        max_file_mb: db.settings.max_file_mb ?? 100,
        company_name: db.settings.company?.name ?? 'METALPLAFER S.L.',
        calendar_colors: db.settings.calendar_colors ?? {},
      });
    }

    /**
     * MEJORA 4.2 · «set_calendar_colors»: los colores del calendario,
     * para toda la empresa. Se manda el conjunto completo de los
     * cambiados; vacío devuelve los de siempre.
     *
     * Las mismas comprobaciones que la función de la base de datos: solo
     * administración, solo categorías que existen y solo «#rrggbb».
     */
    if (path === '/rest/v1/rpc/set_calendar_colors') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const colores = body()?.p_colors ?? {};
      const CATEGORIAS = ['obra', 'fabricacion', 'montaje', 'material', 'visita', 'aviso', 'otro'];
      if (typeof colores !== 'object' || Array.isArray(colores)) {
        return fail('Los colores del calendario tienen que ser «#rrggbb» y de una categoría que exista');
      }
      const malo = Object.entries(colores).find(
        ([k, v]) => !CATEGORIAS.includes(k) || !/^#[0-9a-fA-F]{6}$/.test(String(v)),
      );
      if (malo) {
        return fail('Los colores del calendario tienen que ser «#rrggbb» y de una categoría que exista');
      }
      db.settings.calendar_colors = { ...colores };
      db.settings.updated_at = new Date().toISOString();
      registrar(`${actorName()} cambió los colores del calendario`, null, 'app_settings');
      return json(db.settings);
    }

    if (path === '/rest/v1/rpc/suggest_clients') {
      const query = norm(body()?.p_query ?? '');
      const words = query.split(/\s+/).filter((w) => w.length >= 3);
      const cif = (body()?.p_query ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const hits = db.clients.filter((c) => !c.archived_at && (
        norm(c.name).includes(query)
        || words.some((w) => norm(c.name).includes(w))
        || (cif.length >= 3 && (c.tax_id ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().startsWith(cif))
      ));
      return json(hits.slice(0, 6).map((c) => ({ ...c, score: 1 })));
    }

    // ---- BLOQUE 1 · asignar trabajadores y mover partes --------------

    /**
     * «save_project_products»: pone las piezas de un proyecto.
     *
     * Se manda la lista COMPLETA. Los bloques que vengan enteros en
     * blanco se descartan, y tiene que quedar al menos uno. El PRIMERO
     * se copia a las columnas del proyecto, porque es por ahí por donde
     * leen el móvil del trabajador y los informes.
     */
    if (path === '/rest/v1/rpc/save_project_products') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const { p_project: proyecto, p_products: lista = [] } = body() ?? {};
      const pr = db.projects.find((x) => x.id === proyecto);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');

      const limpio = (v) => {
        const s = String(v ?? '').trim();
        return s === '' ? null : s;
      };
      const utiles = (lista ?? []).filter((x) =>
        limpio(x?.name) || limpio(x?.description) || limpio(x?.measures) || limpio(x?.finish));
      if (!utiles.length) {
        return fail('Un proyecto tiene que tener al menos un producto. '
                    + 'Rellena el primero antes de guardar.', '22023');
      }

      db.project_products = db.project_products.filter((x) => x.project_id !== proyecto);
      const creados = utiles.map((x, i) => ({
        id: `pp-${Math.random().toString(36).slice(2, 10)}`,
        project_id: proyecto, posicion: i + 1,
        name: limpio(x?.name), description: limpio(x?.description),
        measures: limpio(x?.measures), finish: limpio(x?.finish),
        is_demo: Boolean(pr.is_demo),
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }));
      db.project_products.push(...creados);

      // El primero se copia al proyecto. El NOMBRE no se toca: es su título.
      pr.description = limpio(utiles[0]?.description);
      pr.measures = limpio(utiles[0]?.measures);
      pr.finish = limpio(utiles[0]?.finish);
      pr.updated_at = new Date().toISOString();

      return json(creados);
    }

    if (path === '/rest/v1/rpc/assign_project_workers') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const { p_project: proyecto, p_workers: ids = [] } = body() ?? {};
      const antes = new Set(db.project_workers
        .filter((pw) => pw.project_id === proyecto).map((pw) => pw.worker_id));
      db.project_workers = db.project_workers.filter((pw) => pw.project_id !== proyecto
        || ids.includes(pw.worker_id));
      ids.filter((id) => !antes.has(id)).forEach((id) => {
        db.project_workers.push({
          project_id: proyecto, worker_id: id,
          assigned_at: new Date().toISOString(), assigned_by: actor().id, is_demo: false,
        });
        const persona = people.find((x) => x.id === id);
        const pr = db.projects.find((x) => x.id === proyecto);
        registrar(`${actorName()} asignó a ${persona?.full_name ?? ''} al proyecto ${pr?.code ?? ''}`,
          pr?.code ?? null, 'project_workers');
        avisar(id, 'proyecto_asignado', 'Proyecto asignado', `${pr?.code} · ${pr?.name}`, null);
      });
      return json(ids.map((id) => people.find((x) => x.id === id)).filter(Boolean));
    }

    /**
     * «assign_ficha_workers»: pone el equipo de un AVISO. Se manda la
     * lista completa, igual que en los proyectos. Solo administración y
     * solo avisos: una visita la lleva administración.
     */
    if (path === '/rest/v1/rpc/assign_ficha_workers') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const { p_ficha: fichaId, p_workers: ids = [] } = body() ?? {};
      const f = db.fichas.find((x) => x.id === fichaId);
      if (!f) return fail('No se encuentra el aviso', 'P0002');
      if (f.type !== 'aviso') {
        return fail('Solo se pueden asignar trabajadores a un aviso. '
          + 'Las visitas y los presupuestos los lleva administración.');
      }
      if (ids.some((id) => !people.find((x) => x.id === id && x.active !== false))) {
        return fail('Alguna de las personas no existe o está desactivada');
      }
      const antes = new Set((db.ficha_workers ?? [])
        .filter((fw) => fw.ficha_id === fichaId).map((fw) => fw.worker_id));
      db.ficha_workers = (db.ficha_workers ?? [])
        .filter((fw) => fw.ficha_id !== fichaId || ids.includes(fw.worker_id));
      ids.filter((id) => !antes.has(id)).forEach((id) => {
        db.ficha_workers.push({
          ficha_id: fichaId, worker_id: id,
          assigned_at: new Date().toISOString(), assigned_by: actor().id, is_demo: false,
        });
        const persona = people.find((x) => x.id === id);
        registrar(`${actorName()} asignó a ${persona?.full_name ?? ''} al aviso ${f.code}`,
          f.code, 'ficha_workers');
        avisar(id, 'aviso_asignado', 'Aviso asignado',
          `${f.code}${f.title ? ` · ${f.title}` : ''}`, null);
      });
      // REPARTIRLO lo pone «Asignado», que es lo que mueve un aviso desde
      // que ya no tiene responsable administrativo (migración 43). Y NO
      // lo hace retroceder si ya va por delante: cambiar el equipo de un
      // aviso en curso no deshace el trabajo hecho.
      if (ids.length && ['por_asignar', 'pendiente'].includes(f.status)) {
        f.status = 'asignado';
        f.updated_at = new Date().toISOString();
      }
      return json(ids.map((id) => people.find((x) => x.id === id)).filter(Boolean));
    }

    /** «report_candidates»: con quién se puede compartir este parte. */
    /**
     * «storage_summary»: cuánto ocupa cada cosa y cuánto cabe.
     *
     * Los archivos, la base de datos y las copias van SEPARADOS, y las
     * copias sin capacidad porque ocupan en Drive. Mientras no se
     * declare la capacidad no hay porcentaje: nulo, no cero.
     */
    if (path === '/rest/v1/rpc/storage_summary') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const s = db.settings;
      const mb = (x) => (x == null ? null : x * 1024 * 1024);
      const cuotaArchivos = mb(s.storage_quota_mb);
      const cuotaDb = mb(s.db_quota_mb);
      const vivos = db.documents.filter((d) => !d.deleted_at)
        .reduce((n, d) => n + Number(d.size_bytes ?? 0), 0);
      const papelera = db.documents.filter((d) => d.deleted_at)
        .reduce((n, d) => n + Number(d.size_bytes ?? 0), 0);
      const archivos = vivos + papelera;
      // La base de datos no se puede medir aquí: se declara una cifra
      // estable para que la pantalla tenga algo que pintar.
      const baseDatos = 12 * 1024 * 1024;
      const copias = db.backups.reduce((n, b) => n + Number(b.size_bytes ?? 0), 0);
      const nivel = (usado, cuota) => {
        if (cuota == null || cuota <= 0) return 'sin_cuota';
        if (usado / cuota >= 0.9) return 'critico';
        if (usado / cuota >= 0.7) return 'atencion';
        return 'bien';
      };
      const pct = (usado, cuota) => (cuota == null
        ? null : Math.round((usado * 1000) / cuota) / 10);
      const libre = (usado, cuota) => (cuota == null ? null : Math.max(cuota - usado, 0));
      return json([
        { concepto: 'Archivos', usado_bytes: archivos, cuota_bytes: cuotaArchivos,
          libre_bytes: libre(archivos, cuotaArchivos), porcentaje: pct(archivos, cuotaArchivos),
          nivel: nivel(archivos, cuotaArchivos), medido: true,
          detalle: 'Fotografías, vídeos, firmas y documentos, incluida la papelera.' },
        { concepto: 'De eso, en la papelera', usado_bytes: papelera, cuota_bytes: null,
          libre_bytes: null, porcentaje: archivos ? Math.round((papelera * 1000) / archivos) / 10 : 0,
          nivel: 'bien', medido: true,
          detalle: 'Sigue ocupando hasta que se elimina del todo. Es el espacio más fácil de recuperar.' },
        { concepto: 'Medido en el contenedor', usado_bytes: archivos, cuota_bytes: cuotaArchivos,
          libre_bytes: libre(archivos, cuotaArchivos), porcentaje: pct(archivos, cuotaArchivos),
          nivel: nivel(archivos, cuotaArchivos), medido: true,
          detalle: 'Cuadra con lo que conoce la aplicación.' },
        { concepto: 'Base de datos', usado_bytes: baseDatos, cuota_bytes: cuotaDb,
          libre_bytes: libre(baseDatos, cuotaDb), porcentaje: pct(baseDatos, cuotaDb),
          nivel: nivel(baseDatos, cuotaDb), medido: true,
          detalle: 'Las filas: clientes, proyectos, partes, historial. Nada que ver con los archivos.' },
        { concepto: 'Copias de seguridad', usado_bytes: copias, cuota_bytes: null,
          libre_bytes: null, porcentaje: null, nivel: 'sin_cuota', medido: true,
          detalle: 'Se suben a Google Drive, así que ocupan ALLÍ y no cuentan en la cuota de Supabase.' },
      ]);
    }

    /** «save_storage_quota»: declarar a mano cuánto espacio hay. */
    if (path === '/rest/v1/rpc/save_storage_quota') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const b = body() ?? {};
      if (b.p_storage_mb != null && Number(b.p_storage_mb) <= 0) {
        return fail('La capacidad de los archivos tiene que ser mayor que cero. '
          + 'Si no la sabes, déjala en blanco.');
      }
      if (b.p_db_mb != null && Number(b.p_db_mb) <= 0) {
        return fail('La capacidad de la base de datos tiene que ser mayor que cero. '
          + 'Si no la sabes, déjala en blanco.');
      }
      const vacio = b.p_storage_mb == null && b.p_db_mb == null;
      Object.assign(db.settings, {
        storage_quota_mb: b.p_storage_mb ?? null,
        db_quota_mb: b.p_db_mb ?? null,
        quota_note: (b.p_nota ?? '').trim() || null,
        quota_checked_on: vacio ? null : today(),
        updated_at: new Date().toISOString(),
      });
      registrar(vacio
        ? `${actorName()} retiró la capacidad declarada del almacenamiento`
        : `${actorName()} declaró la capacidad del almacenamiento: `
          + `${b.p_storage_mb ?? 'sin declarar'} MB de archivos`,
        null, 'app_settings');
      return json(db.settings);
    }

    if (path === '/rest/v1/rpc/report_candidates') {
      const user = getUser();
      const r = db.work_reports.find((x) => x.id === body()?.p_report);
      if (!r) return json([]);
      if (!(user?.role === 'admin' || r.worker_id === user?.id)) return json([]);
      return json(people
        .filter((x) => x.active !== false && x.id !== r.worker_id
          && enElMismoTrabajo(r, x.id))
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'es')));
    }

    /**
     * «save_report_workers»: con quién se hizo el trabajo. Se manda la
     * lista completa; vacía deja el parte individual.
     */
    if (path === '/rest/v1/rpc/save_report_workers') {
      const user = getUser();
      const { p_report: rid, p_participantes: lista = [] } = body() ?? {};
      const r = db.work_reports.find((x) => x.id === rid);
      if (!r) return fail('No se encuentra el parte de trabajo', 'P0002');
      if (!(user?.role === 'admin' || r.worker_id === user?.id)) {
        return fail('Ese parte no es tuyo', '42501');
      }
      if (r.status === 'validado') {
        return fail(`El parte ${r.code} ya está validado: sus horas cuentan como trabajo `
          + 'realizado y no se puede cambiar con quién se hizo. Recházalo primero.', '42501');
      }
      if (!r.project_id && !r.ficha_id && lista.length) {
        return fail('Este parte todavía no tiene proyecto ni aviso, así que no hay con quién '
          + 'compartirlo. Pídele a administración que lo asigne y después repártelo.');
      }
      if (lista.some((x) => x.worker_id === r.worker_id)) {
        return fail('Tus horas ya están en el parte: no te añadas a ti mismo como acompañante.');
      }
      const malos = lista.filter((x) => !enElMismoTrabajo(r, x.worker_id))
        .map((x) => people.find((pp) => pp.id === x.worker_id)?.full_name)
        .filter(Boolean);
      if (malos.length) {
        return fail(`No se puede compartir el parte con ${malos.join(', ')}: `
          + 'no está asignado al mismo trabajo.', '42501');
      }
      if (lista.some((x) => !people.find((pp) => pp.id === x.worker_id && pp.active !== false))) {
        return fail('Alguna de las personas no existe o está desactivada');
      }
      const ids = lista.map((x) => x.worker_id);
      db.work_report_workers = (db.work_report_workers ?? [])
        .filter((w) => w.report_id !== rid || ids.includes(w.worker_id));
      lista.forEach((x) => {
        const ya = db.work_report_workers.find(
          (w) => w.report_id === rid && w.worker_id === x.worker_id);
        if (ya) { ya.hours = Number(x.hours); return; }
        db.work_report_workers.push({
          report_id: rid, worker_id: x.worker_id, hours: Number(x.hours),
          added_at: new Date().toISOString(), added_by: user.id, is_demo: false,
        });
      });
      return json(db.work_report_workers.filter((w) => w.report_id === rid));
    }

    if (path === '/rest/v1/rpc/save_work_report') {
      const user = getUser();
      if (!user) return fail('Hace falta tener la sesión iniciada', '42501');
      const b = body() ?? {};
      const horas = b.p_hours == null ? null : Math.round(Number(b.p_hours) * 100) / 100;
      const hecho = (b.p_work_done ?? '').trim() || null;
      const dia = b.p_work_date ?? today();

      if (horas != null && (horas <= 0 || horas > 24)) {
        return fail('Las horas deben estar entre 0 y 24');
      }
      if (dia > today()) {
        return fail('No se puede rellenar un parte de un día que todavía no ha llegado');
      }
      if (b.p_submit && !hecho) return fail('Escribe qué trabajo has hecho antes de enviar el parte');
      if (b.p_submit && !horas) return fail('Indica las horas que has trabajado antes de enviar el parte');

      // Un parte cuelga de un proyecto, de un aviso o de nada: nunca de
      // los dos. Y el aviso tiene que ser uno al que entre de verdad.
      if (b.p_project && b.p_ficha) {
        return fail('Un parte es de un proyecto o de un aviso, no de los dos');
      }
      if (b.p_ficha) {
        const av = db.fichas.find((x) => x.id === b.p_ficha && x.type === 'aviso');
        if (!av) return fail('No se encuentra el aviso', 'P0002');
        if (user.role !== 'admin' && !assignedFichas(user).has(b.p_ficha)) {
          return fail('Ese aviso no está asignado a ti', '42501');
        }
      }

      let parte = b.p_report ? db.work_reports.find((r) => r.id === b.p_report) : null;
      if (b.p_report && !parte) return fail('No se encuentra el parte de trabajo', 'P0002');
      if (parte && parte.worker_id !== user.id) return fail('Ese parte no es tuyo', '42501');
      if (parte && parte.status === 'validado') {
        return fail('El parte ya está validado: no se puede modificar');
      }

      const estado = b.p_submit ? 'enviado' : 'borrador';
      if (!parte) {
        db.counters.PT += 1;
        parte = {
          id: `pt-${Math.random().toString(36).slice(2, 10)}`,
          code: `PT-${YEAR}-${String(db.counters.PT).padStart(3, '0')}`,
          worker_id: user.id, project_id: b.p_project ?? null,
          ficha_id: b.p_ficha ?? null,
          work_type: b.p_work_type ?? 'fabricacion', work_date: dia,
          work_done: hecho, hours: horas, needs_material: Boolean(b.p_needs_material),
          status: estado, submitted_at: b.p_submit ? new Date().toISOString() : null,
          validated_at: null, validated_by: null, rejected_at: null, reject_reason: null,
          assigned_at: null, assigned_by: null, is_demo: false,
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        };
        db.work_reports.unshift(parte);
      } else {
        Object.assign(parte, {
          project_id: b.p_ficha ? null : (b.p_project ?? parte.project_id),
          ficha_id: b.p_project ? null : (b.p_ficha ?? parte.ficha_id ?? null),
          work_type: b.p_work_type ?? parte.work_type, work_date: dia,
          work_done: hecho, hours: horas, needs_material: Boolean(b.p_needs_material),
          status: estado, submitted_at: b.p_submit ? new Date().toISOString() : null,
          rejected_at: b.p_submit ? null : parte.rejected_at,
          reject_reason: b.p_submit ? null : parte.reject_reason,
          updated_at: new Date().toISOString(),
        });
      }

      if (b.p_submit) {
        registrar(`${actorName()} envió el parte ${parte.code} (${horas} h) a validar`,
          parte.code, 'work_reports');
        people.filter((x) => x.role === 'admin')
          .forEach((a) => avisar(a.id, 'parte_enviado', 'Parte pendiente de validación',
            `${actorName()} ha enviado el parte ${parte.code}`, null));
      }
      return json(parte);
    }

    if (path === '/rest/v1/rpc/validate_work_report') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const parte = db.work_reports.find((r) => r.id === body()?.p_report);
      if (!parte) return fail('No se encuentra el parte de trabajo', 'P0002');
      if (parte.status !== 'enviado') {
        return fail('Solo se valida un parte que esté pendiente de validación');
      }
      Object.assign(parte, {
        status: 'validado', validated_at: new Date().toISOString(), validated_by: actor().id,
        rejected_at: null, reject_reason: null, updated_at: new Date().toISOString(),
      });
      registrar(`${actorName()} validó el parte ${parte.code} · ${parte.hours} h`,
        parte.code, 'work_reports');
      avisar(parte.worker_id, 'parte_validado', 'Parte validado', parte.code, null);
      return json(parte);
    }

    if (path === '/rest/v1/rpc/reject_work_report') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const motivo = (body()?.p_reason ?? '').trim();
      if (!motivo) return fail('Escribe el motivo del rechazo');
      const parte = db.work_reports.find((r) => r.id === body()?.p_report);
      if (!parte) return fail('No se encuentra el parte de trabajo', 'P0002');
      if (!['enviado', 'validado'].includes(parte.status)) {
        return fail('Solo se rechaza un parte que ya se haya enviado');
      }
      Object.assign(parte, {
        status: 'rechazado', rejected_at: new Date().toISOString(), reject_reason: motivo,
        validated_at: null, validated_by: null, updated_at: new Date().toISOString(),
      });
      db.comments.unshift({
        id: `c-${Math.random().toString(36).slice(2, 8)}`, report_id: parte.id,
        ficha_id: null, project_id: null, order_id: null,
        author_id: actor().id, target_worker_id: parte.worker_id,
        body: `Parte rechazado. Motivo: ${motivo}`,
        created_at: new Date().toISOString(),
        author: { full_name: actorName(), role: 'admin' },
      });
      registrar(`${actorName()} rechazó el parte ${parte.code}. Motivo: ${motivo}`,
        parte.code, 'work_reports');
      avisar(parte.worker_id, 'parte_rechazado', 'Parte rechazado', motivo, null);
      return json(parte);
    }

    if (path === '/rest/v1/rpc/assign_report_to_project') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const parte = db.work_reports.find((r) => r.id === body()?.p_report);
      if (!parte) return fail('No se encuentra el parte de trabajo', 'P0002');
      const proyecto = body()?.p_project ?? null;
      // Un parte de un AVISO ya tiene dueño: ponerle además un proyecto
      // lo dejaría colgando de dos sitios y sus horas se podrían contar
      // dos veces.
      if (proyecto && parte.ficha_id) {
        const av = db.fichas.find((x) => x.id === parte.ficha_id);
        return fail(`El parte ${parte.code} es del aviso ${av?.code ?? ''}, así que no se le `
          + 'puede poner un proyecto. Las horas de un aviso van al aviso.');
      }
      Object.assign(parte, {
        project_id: proyecto,
        assigned_at: proyecto ? new Date().toISOString() : null,
        assigned_by: proyecto ? actor().id : null,
        updated_at: new Date().toISOString(),
      });
      const pr = db.projects.find((x) => x.id === proyecto);
      registrar(`${actorName()} asignó el parte ${parte.code} al proyecto ${pr?.code ?? ''}`,
        parte.code, 'work_reports');
      return json(parte);
    }

    if (path === '/rest/v1/rpc/submit_material_request_report') {
      const parte = db.work_reports.find((r) => r.id === body()?.p_report);
      if (!parte) return fail('No se encuentra el parte de trabajo', 'P0002');
      const texto = (body()?.p_body ?? '').trim();
      if (!texto) return fail('Escribe qué material falta');
      /*
        PACK 4 · MEJORA 1 · AQUÍ ESTABA LA REGLA QUE SE LEVANTA.

        Decía «este parte todavía no tiene proyecto» y rechazaba la
        petición. La migración 73 la quitó: la petición entra con el
        proyecto del parte, que puede ser nulo, y administración decide
        a qué proyecto va al revisarla.
      */
      const peticion = {
        id: `mr-${Math.random().toString(36).slice(2, 8)}`,
        project_id: parte.project_id, order_id: null, worker_id: actor().id,
        body: texto, status: 'pendiente', reviewed_at: null, reviewed_by: null,
        review_note: null, material_id: null, is_demo: false,
        created_at: new Date().toISOString(),
      };
      db.material_requests.unshift(peticion);
      parte.needs_material = true;
      return json(peticion);
    }

    // ---- BLOQUE 2 · categorías de documentación y borrado ------------

    /**
     * PACK 4 · MEJORA 4 · «purge_trashed_documents».
     *
     * Lo que importa reproducir aquí es el CANDADO, no el borrado: solo
     * entra lo que tiene «deleted_at» puesto, aunque se le pase a mano
     * el identificador de un archivo vivo. Devuelve las rutas, que es
     * lo que el navegador usa para retirarlas del almacén.
     */
    if (path === '/rest/v1/rpc/purge_trashed_documents') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const ids = body()?.p_ids ?? null;
      const fuera = db.documents.filter(
        (d) => d.deleted_at && (!ids || ids.includes(d.id)),
      );
      const rutas = fuera.map((d) => d.storage_path);
      const sacar = new Set(fuera.map((d) => d.id));
      db.documents = db.documents.filter((d) => !sacar.has(d.id));
      if (rutas.length) {
        registrar(`${rutas.length} archivo(s) eliminados definitivamente de la papelera`,
          null, 'documento');
      }
      return json(rutas);
    }

    if (path === '/rest/v1/rpc/move_document_scope') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const doc = db.documents.find((d) => d.id === body()?.p_doc);
      if (!doc) return fail('No se encuentra el documento', 'P0002');
      const destino = body()?.p_scope;
      if (doc.scope === destino) return json(doc);
      const antes = doc.scope ?? 'tecnica';
      doc.scope = destino;
      const nombres = { tecnica: 'documentación técnica', administrativa: 'documentación administrativa' };
      const donde = db.projects.find((x) => x.id === doc.project_id)?.code
        ?? db.fichas.find((x) => x.id === doc.ficha_id)?.code ?? null;
      registrar(`${actorName()} movió «${doc.file_name}» de ${nombres[antes]} a ${nombres[destino]}`
        + (donde ? ` en ${donde}` : ''), donde, 'documents');
      return json(doc);
    }

    if (path === '/rest/v1/rpc/delete_worker') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const id = body()?.p_user;
      const persona = people.find((x) => x.id === id);
      if (!persona) return fail('No se encuentra esa persona', 'P0002');
      if (id === actor().id) return fail('No puedes eliminarte a ti mismo');
      const partes = db.work_reports.filter((r) => r.worker_id === id && r.status !== 'borrador').length;
      const ordenes = db.work_order_workers.filter((w) => w.worker_id === id).length;
      const material = db.material_requests.filter((m) => m.worker_id === id).length;
      if (partes || ordenes || material) {
        return fail(
          `No se puede eliminar a ${persona.full_name} porque tiene trabajo registrado: `
          + `${partes} partes, ${ordenes} órdenes y ${material} avisos de material. `
          + 'Desactívalo en lugar de eliminarlo: dejará de entrar y su trabajo se conserva.',
          '23503');
      }
      db.work_reports = db.work_reports.filter((r) => r.worker_id !== id);
      db.project_workers = db.project_workers.filter((pw) => pw.worker_id !== id);
      const i = people.findIndex((x) => x.id === id);
      if (i >= 0) people.splice(i, 1);
      registrar(`${actorName()} eliminó al trabajador ${persona.full_name} (${persona.username})`,
        null, 'profiles');
      return json({ ok: true, nombre: persona.full_name, borradores_eliminados: 0 });
    }

    if (path === '/rest/v1/rpc/delete_ficha') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const id = body()?.p_ficha;
      const f = db.fichas.find((x) => x.id === id);
      if (!f) return fail('No se encuentra la ficha', 'P0002');
      const origen = db.projects.find((x) => x.source_ficha_id === id);
      if (origen) {
        return fail(`No se puede eliminar ${f.code} porque de aquí salió el proyecto `
          + `${origen.code}. Archívala en lugar de eliminarla.`, '23503');
      }
      const docs = db.documents.filter((d) => d.ficha_id === id).length;
      const coment = db.comments.filter((c) => c.ficha_id === id).length;
      db.documents = db.documents.filter((d) => d.ficha_id !== id);
      db.comments = db.comments.filter((c) => c.ficha_id !== id);
      db.fichas = db.fichas.filter((x) => x.id !== id);
      registrar(`${actorName()} eliminó la ficha ${f.code}`, f.code, 'fichas');
      return json({ ok: true, code: f.code, documentos: docs, comentarios: coment });
    }

    // ELIMINAR UN PARTE DE TRABAJO · hace lo mismo que
    // «delete_work_report» en la base de datos: solo administración,
    // nunca uno validado, y se lleva SUS archivos, comentarios y avisos
    // (y nada más: el aviso de material cuelga del proyecto).
    if (path === '/rest/v1/rpc/delete_work_report') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const id = body()?.p_report;
      const r = db.work_reports.find((x) => x.id === id);
      if (!r) return fail('No se encuentra el parte de trabajo', 'P0002');

      if (r.status === 'validado') {
        // Mismo formato que «fmt_hours»: «7,5 h», «6 h».
        const horas = `${String(Number(r.hours ?? 0)).replace('.', ',')} h`;
        return fail(`No se puede eliminar ${r.code} porque está validado y sus `
          + `${horas} cuentan como trabajo realizado. Recházalo primero: `
          + 'así dejan de contar y después podrás eliminarlo.', '23503');
      }

      const deEste = (x) => x.report_id === id;
      const docs = db.documents.filter(deEste).length;
      const firmas = db.documents.filter((d) => deEste(d) && d.category === 'firma').length;
      const comentarios = db.comments.filter(deEste).length;
      const avisos = db.notifications.filter(deEste).length;
      const proyecto = db.projects.find((x) => x.id === r.project_id)?.code ?? null;
      const quien = people.find((x) => x.id === r.worker_id)?.full_name ?? null;

      db.documents = db.documents.filter((d) => !deEste(d));
      db.comments = db.comments.filter((c) => !deEste(c));
      db.notifications = db.notifications.filter((n) => !deEste(n));
      db.work_reports = db.work_reports.filter((x) => x.id !== id);

      registrar(`${actorName()} eliminó el parte ${r.code}`
        + (quien ? ` de ${quien}` : '')
        + (proyecto ? ` del proyecto ${proyecto}` : ' (sin proyecto)'),
        r.code, 'work_reports');

      return json({ ok: true, code: r.code, documentos: docs, firmas,
                    comentarios, avisos, proyecto });
    }

    if (path === '/rest/v1/rpc/delete_project') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const id = body()?.p_project;
      const pr = db.projects.find((x) => x.id === id);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      const cobros = db.payments.filter((x) => x.project_id === id && !x.voided_at).length;
      const horas = db.work_reports
        .filter((r) => r.project_id === id && r.status === 'validado')
        .reduce((n, r) => n + Number(r.hours ?? 0), 0)
        + db.work_orders.filter((o) => o.project_id === id && o.status === 'validada')
          .flatMap((o) => db.work_order_workers.filter((w) => w.order_id === o.id))
          .reduce((n, w) => n + Number(w.hours ?? 0), 0);
      if (cobros > 0 || horas > 0) {
        return fail(`No se puede eliminar ${pr.code} porque tiene ${cobros} cobro(s) y `
          + `${horas} h de trabajo ya validado. Archívalo en lugar de eliminarlo: `
          + 'desaparece de los listados y no se pierde nada.', '23503');
      }
      const docs = db.documents.filter((d) => d.project_id === id).length;
      const ordenes = db.work_orders.filter((o) => o.project_id === id).length;
      db.documents = db.documents.filter((d) => d.project_id !== id);
      db.comments = db.comments.filter((c) => c.project_id !== id);
      db.materials = db.materials.filter((m) => m.project_id !== id);
      db.material_requests = db.material_requests.filter((m) => m.project_id !== id);
      db.payments = db.payments.filter((x) => x.project_id !== id);
      db.work_orders = db.work_orders.filter((o) => o.project_id !== id);
      db.project_workers = db.project_workers.filter((pw) => pw.project_id !== id);
      db.work_reports.forEach((r) => { if (r.project_id === id) r.project_id = null; });
      db.projects = db.projects.filter((x) => x.id !== id);
      registrar(`${actorName()} eliminó el proyecto ${pr.code} · ${pr.name} `
        + `(${docs} archivos, ${ordenes} órdenes, 0 materiales)`, pr.code, 'projects');
      return json({ ok: true, code: pr.code, documentos: docs, ordenes, partes_desvinculados: 0 });
    }

    // ---- BLOQUE 3 · planificación y calendario -----------------------

    if (path === '/rest/v1/rpc/plan_project') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      const fase = body()?.p_phase ?? 'ambas';
      const desde = body()?.p_from ?? today();

      /** El primer hueco libre de esa agenda, esquivando lo ya colocado. */
      const buscarHueco = (agenda, dias, from) => {
        let inicio = siguienteLaborable(from);
        for (let i = 0; i < 500; i++) {
          const fin = finDeTramo(inicio, dias);
          const choque = db.projects
            .filter((x) => x.id !== pr.id && !x.archived_at)
            .map((x) => (agenda === 'fabricacion'
              ? { s: x.fab_start, e: x.fab_end } : { s: x.mont_start, e: x.mont_end }))
            .filter((x) => x.s && x.s <= fin && x.e >= inicio)
            .sort((a, b) => (a.e < b.e ? 1 : -1))[0];
          if (!choque) return inicio;
          inicio = sumarLaborables(sumarDias(choque.e, 1), margenLibre());
        }
        return inicio;
      };

      if ((fase === 'fabricacion' || fase === 'ambas') && !pr.fab_manual) {
        const dias = diasDeTrabajo(pr.budget_hours_fab, pr.fab_workers ?? 2);
        if (dias > 0) {
          pr.fab_start = buscarHueco('fabricacion', dias, desde);
          pr.fab_end = finDeTramo(pr.fab_start, dias);
        }
      }
      if ((fase === 'montaje' || fase === 'ambas') && !pr.mont_manual && !pr.no_assembly) {
        const dias = diasDeTrabajo(pr.budget_hours_mont, pr.mont_workers ?? 2);
        if (dias > 0) {
          const from = pr.fab_end
            ? sumarLaborables(sumarDias(pr.fab_end, 1), margenLibre()) : desde;
          pr.mont_start = buscarHueco('montaje', dias, from);
          pr.mont_end = finDeTramo(pr.mont_start, dias);
        }
      }
      // PACK 5 · lo que acaba de escribir en las columnas se convierte
      // en tramos automáticos, respetando los puestos a mano.
      tramoDesdeColumnas(pr.id, 'fabricacion', { soloAuto: true, sinEspejo: true });
      tramoDesdeColumnas(pr.id, 'montaje', { soloAuto: true, sinEspejo: true });
      espejoTramos(pr.id);
      registrar(`${actorName()} planificó ${pr.code}`, pr.code, 'projects');
      return json(pr);
    }

    if (path === '/rest/v1/rpc/move_project_phase') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      const fase = body()?.p_phase;
      const inicio = body()?.p_start;
      if (!inicio) return fail('Hace falta una fecha');
      const esFab = fase === 'fabricacion';
      const antes = esFab ? pr.fab_start : pr.mont_start;
      const antesFin = esFab ? pr.fab_end : pr.mont_end;
      /*
       * EL TRAMO CONSERVA SU DURACIÓN, igual que «moved_span_end» en la
       * base de datos: final nuevo = inicio nuevo + lo que duraba. Antes
       * se recalculaba con las horas, y por eso un tramo de seis días se
       * quedaba en dos al arrastrarlo.
       *
       * Solo se estima con las horas cuando la fase no tenía fechas: ahí
       * no hay duración que conservar.
       */
      const fin = (antes && antesFin && antesFin >= antes)
        ? sumarDias(inicio, Math.round(
            (Date.parse(`${antesFin}T00:00:00Z`) - Date.parse(`${antes}T00:00:00Z`)) / 86400000))
        : finDeTramo(inicio, Math.max(diasDeTrabajo(
            esFab ? pr.budget_hours_fab : pr.budget_hours_mont,
            esFab ? pr.fab_workers : pr.mont_workers), 1));
      if (esFab) { pr.fab_start = inicio; pr.fab_end = fin; pr.fab_manual = true; }
      else { pr.mont_start = inicio; pr.mont_end = fin; pr.mont_manual = true; }
      tramoDesdeColumnas(pr.id, fase);
      registrar(`${actorName()} movió a mano ${esFab ? 'la fabricación' : 'el montaje'} `
        + `de ${pr.code}: ${antes ?? 'sin fecha'} → ${inicio}`, pr.code, 'projects');
      return json(pr);
    }

    // FASE 1.1 · Las fechas de una fase, escritas a mano. Hace lo mismo
    // que «set_phase_dates» en la base de datos: guarda lo que le den,
    // SIN comprobar disponibilidad, y toca SOLO la fase que le dicen.
    if (path === '/rest/v1/rpc/set_phase_dates') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const fase = body()?.p_phase;
      if (fase !== 'fabricacion' && fase !== 'montaje') {
        return fail(`Fase desconocida: ${fase}`);
      }
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');

      const inicio = body()?.p_start ?? null;
      const fin = body()?.p_end ?? null;
      if (inicio && fin && fin < inicio) {
        return fail('El final no puede ser anterior al inicio');
      }
      const esFab = fase === 'fabricacion';
      const antes = esFab ? pr.fab_start : pr.mont_start;

      if (!inicio) {
        // Sin fecha: la fase vuelve al cálculo automático.
        // PACK 3 · quitar las fechas se lleva la nota del tramo.
        if (esFab) {
          pr.fab_start = null; pr.fab_end = null; pr.fab_manual = false; pr.fab_note = null;
        } else {
          pr.mont_start = null; pr.mont_end = null; pr.mont_manual = false; pr.mont_note = null;
        }
      } else {
        const dias = Math.max(diasDeTrabajo(
          esFab ? pr.budget_hours_fab : pr.budget_hours_mont,
          esFab ? pr.fab_workers : pr.mont_workers), 1);
        const hasta = fin ?? finDeTramo(inicio, dias);
        const nota = (body()?.p_note ?? '').trim() || null;
        if (esFab) {
          pr.fab_start = inicio; pr.fab_end = hasta; pr.fab_manual = true; pr.fab_note = nota;
        } else {
          pr.mont_start = inicio; pr.mont_end = hasta; pr.mont_manual = true; pr.mont_note = nota;
        }
      }
      pr.updated_at = new Date().toISOString();
      // PACK 5 · sigue siendo «un tramo por fase»: deja la fase con uno
      // solo, o sin ninguno si se han quitado las fechas.
      tramoDesdeColumnas(pr.id, fase);
      registrar(`${actorName()} cambió a mano las fechas de `
        + `${esFab ? 'la fabricación' : 'el montaje'} de ${pr.code}: `
        + `${antes ?? 'sin fecha'} ⟶ ${inicio ?? 'sin fecha'}`, pr.code, 'projects');
      return json(pr);
    }

    /*
     * PACK 3 · MOVER UN TRAMO DE UN PROYECTO A OTRO.
     * Igual que la migración 72: se apoya en «set_phase_dates» en vez
     * de repetir sus reglas, y lo hace de una sola vez.
     */
    if (path === '/rest/v1/rpc/move_phase_dates') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const fase = body()?.p_phase;
      if (fase !== 'fabricacion' && fase !== 'montaje') return fail(`Fase desconocida: ${fase}`);
      const destino = db.projects.find((x) => x.id === body()?.p_to);
      if (!destino) return fail('No se encuentra el proyecto', 'P0002');

      const origen = db.projects.find((x) => x.id === body()?.p_from);
      const esFab = fase === 'fabricacion';
      if (origen && origen.id !== destino.id) {
        if (esFab) {
          origen.fab_start = null; origen.fab_end = null;
          origen.fab_manual = false; origen.fab_note = null;
        } else {
          origen.mont_start = null; origen.mont_end = null;
          origen.mont_manual = false; origen.mont_note = null;
        }
      }
      const inicio = body()?.p_start;
      const fin = body()?.p_end ?? inicio;
      const nota = (body()?.p_note ?? '').trim() || null;
      if (esFab) {
        destino.fab_start = inicio; destino.fab_end = fin;
        destino.fab_manual = true; destino.fab_note = nota;
      } else {
        destino.mont_start = inicio; destino.mont_end = fin;
        destino.mont_manual = true; destino.mont_note = nota;
      }
      destino.updated_at = new Date().toISOString();
      // PACK 5 · los dos proyectos: el que pierde el tramo y el que lo gana.
      if (origen && origen.id !== destino.id) tramoDesdeColumnas(origen.id, fase);
      tramoDesdeColumnas(destino.id, fase);
      return json(destino);
    }

    /*
     * PACK 3 · EL BUSCADOR DE ADMINISTRACIÓN.
     *
     * Las MISMAS reglas que la función de la migración 72: solo
     * administración, dos letras mínimo, busca también por el nombre
     * del cliente, y una cosa que encaje por dos motivos sale UNA vez
     * con la puntuación más alta.
     */
    if (path === '/rest/v1/rpc/search_admin') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const v = (body()?.p_text ?? '').trim().toLowerCase();
      if (v.length < 2) return json([]);

      const nombreCliente = (id) => (db.clients.find((c) => c.id === id)?.name ?? '');
      const punto = (code, titulo, cliente, extra) => Math.max(
        code.toLowerCase() === v ? 100 : 0,
        code.toLowerCase().startsWith(v) ? 90 : 0,
        (titulo ?? '').toLowerCase().startsWith(v) ? 70 : 0,
        (titulo ?? '').toLowerCase().includes(v) ? 50 : 0,
        (cliente ?? '').toLowerCase().includes(v) ? 30 : 0,
        (extra ?? '').toLowerCase().includes(v) ? 30 : 0,
      );

      const filas = [];
      db.projects.filter((p) => !p.archived_at).forEach((p) => {
        const cliente = nombreCliente(p.client_id);
        const r = punto(p.code, p.name, cliente, `${p.address ?? ''} ${p.description ?? ''}`);
        if (r > 0) {
          filas.push({
            tipo: 'proyecto', id: p.id, code: p.code, titulo: p.name, cliente,
            estado: SUBSTATUS_ES[p.phase] ?? p.phase, extra: p.address ?? '',
            fecha: p.fab_start ?? p.mont_start ?? (p.created_at ?? '').slice(0, 10),
            relevancia: r,
          });
        }
      });
      db.fichas.filter((f) => !f.archived_at && (f.type === 'presupuesto' || f.type === 'aviso'))
        .forEach((f) => {
          const cliente = nombreCliente(f.client_id);
          const r = punto(f.code, f.title, cliente, `${f.address ?? ''} ${f.description ?? ''}`);
          if (r > 0) {
            filas.push({
              tipo: f.type, id: f.id, code: f.code, titulo: f.title, cliente,
              estado: f.status, extra: f.address ?? '',
              fecha: f.scheduled_date ?? (f.created_at ?? '').slice(0, 10),
              relevancia: r,
            });
          }
        });

      filas.sort((a, b) => b.relevancia - a.relevancia
        || String(b.fecha ?? '').localeCompare(String(a.fecha ?? ''))
        || a.code.localeCompare(b.code));
      return json(filas.slice(0, Math.min(body()?.p_limit ?? 20, 50)));
    }

    // FASE 1.3 · El periodo propio de la obra en el calendario.
    if (path === '/rest/v1/rpc/set_work_dates') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const obra = db.works.find((x) => x.id === body()?.p_work);
      if (!obra) return fail('No se encuentra la obra', 'P0002');

      const inicio = body()?.p_start ?? null;
      const fin = body()?.p_end ?? null;
      if (inicio && fin && fin < inicio) {
        return fail('El final no puede ser anterior al inicio');
      }
      if ((inicio === null) !== (fin === null)) {
        return fail('Escribe las dos fechas, o deja las dos en blanco para que la obra '
          + 'siga a sus proyectos');
      }
      obra.cal_start = inicio;
      obra.cal_end = fin;
      obra.updated_at = new Date().toISOString();
      registrar(inicio
        ? `${actorName()} puso el periodo de ${obra.code}: ${inicio} → ${fin}`
        : `${actorName()} quitó las fechas propias de ${obra.code}: vuelve a seguir a sus proyectos`,
        obra.code, 'works');
      return json(embed('works', obra));
    }

    if (path === '/rest/v1/rpc/release_project_phase') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      // PACK 5 · «manual» vive en cada tramo y la columna es su espejo.
      db.project_spans
        .filter((s) => s.project_id === pr.id && s.phase === body()?.p_phase)
        .forEach((s) => { s.manual = false; });
      espejoTramos(pr.id);
      return json(pr);
    }

    if (path === '/rest/v1/rpc/set_phase_workers') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      const n = Number(body()?.p_workers);
      if (!n || n < 1 || n > 20) return fail('El número de trabajadores tiene que estar entre 1 y 20');
      if (body()?.p_phase === 'fabricacion') {
        pr.fab_workers = n;
        if (pr.fab_start) {
          pr.fab_end = finDeTramo(pr.fab_start,
            Math.max(diasDeTrabajo(pr.budget_hours_fab, n), 1));
        }
      } else {
        pr.mont_workers = n;
        if (pr.mont_start) {
          pr.mont_end = finDeTramo(pr.mont_start,
            Math.max(diasDeTrabajo(pr.budget_hours_mont, n), 1));
        }
      }
      // PACK 5 · reajusta el tramo de esa fase con la duración nueva.
      // Igual que la de verdad: toca EL PRIMERO, que es el que marcaba
      // el inicio de la fase.
      tramoDesdeColumnas(pr.id, body()?.p_phase === 'fabricacion' ? 'fabricacion' : 'montaje');
      return json(pr);
    }

    if (path === '/rest/v1/rpc/set_non_working_day') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const day = body()?.p_day;
      if (!day) return fail('Hace falta una fecha');
      const ya = db.non_working_days.find((x) => x.day === day);
      if (ya) ya.reason = body()?.p_reason ?? '';
      else {
        db.non_working_days.push({
          day, reason: body()?.p_reason ?? '', created_by: actor().id,
          is_demo: false, created_at: new Date().toISOString(),
        });
      }
      return json(db.non_working_days.find((x) => x.day === day));
    }

    if (path === '/rest/v1/rpc/clear_non_working_day') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      db.non_working_days = db.non_working_days.filter((x) => x.day !== body()?.p_day);
      return json(null);
    }

    /* =================================================================
       PACK 5 · MEJORA 1 · LAS CUATRO OPERACIONES SOBRE UN TRAMO.

       Se comportan como las de la base de datos en lo que importa para
       las pruebas: solo administración, nada de solapes dentro de la
       misma fase, el final nunca antes del inicio, y el espejo al día
       después de cada cambio.
       ================================================================= */

    if (path === '/rest/v1/rpc/add_project_span') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      if (pr.archived_at) return fail('El proyecto está archivado');
      const fase = body()?.p_phase;
      if (!['fabricacion', 'montaje'].includes(fase)) return fail(`Fase desconocida: ${fase}`);
      const desde = body()?.p_starts;
      if (!desde) return fail('Hace falta una fecha de inicio');
      if (body()?.p_ends && body().p_ends < desde) {
        return fail('El final no puede ser anterior al inicio');
      }
      const dias = Math.max(diasDeTrabajo(
        fase === 'fabricacion' ? pr.budget_hours_fab : pr.budget_hours_mont,
        fase === 'fabricacion' ? pr.fab_workers : pr.mont_workers,
      ), 1);
      const hasta = body()?.p_ends ?? finDeTramo(desde, dias);
      if (solapa(pr.id, fase, desde, hasta, null)) {
        const ch = tramosDe(pr.id, fase).find((s) => s.starts <= hasta && s.ends >= desde);
        return fail(`Ese proyecto ya tiene ${fase === 'fabricacion' ? 'fabricación' : 'montaje'} `
          + `del ${ch.starts} al ${ch.ends}. Cambia las fechas o edita el tramo que ya existe.`,
          '23P01');
      }
      const s = {
        id: `span-${Math.random().toString(36).slice(2, 8)}`,
        project_id: pr.id, phase: fase, starts: desde, ends: hasta,
        note: (body()?.p_note ?? '').trim() || null,
        manual: true, created_by: actor().id, is_demo: Boolean(pr.is_demo),
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      db.project_spans.push(s);
      espejoTramos(pr.id);
      registrar(`${actorName()} añadió un tramo de `
        + `${fase === 'fabricacion' ? 'fabricación' : 'montaje'} a ${pr.code}: ${desde}`,
        pr.code, 'projects');
      return json(s);
    }

    if (path === '/rest/v1/rpc/update_project_span') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const s = db.project_spans.find((x) => x.id === body()?.p_span);
      if (!s) return fail('No se encuentra ese tramo', 'P0002');
      const desde = body()?.p_starts;
      const hasta = body()?.p_ends;
      if (!desde || !hasta) return fail('Hacen falta las dos fechas');
      if (hasta < desde) return fail('El final no puede ser anterior al inicio');
      const pr = db.projects.find((x) => x.id === (body()?.p_project ?? s.project_id));
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      if (solapa(pr.id, s.phase, desde, hasta, s.id)) {
        const ch = tramosDe(pr.id, s.phase)
          .find((o) => o.id !== s.id && o.starts <= hasta && o.ends >= desde);
        return fail(`Ese proyecto ya tiene ${s.phase === 'fabricacion' ? 'fabricación' : 'montaje'} `
          + `del ${ch.starts} al ${ch.ends}. Cambia las fechas o edita el tramo que ya existe.`,
          '23P01');
      }
      const antes = s.project_id;
      Object.assign(s, {
        project_id: pr.id, starts: desde, ends: hasta,
        note: (body()?.p_note ?? '').trim() || null,
        manual: true, updated_at: new Date().toISOString(),
      });
      espejoTramos(antes);
      if (antes !== pr.id) espejoTramos(pr.id);
      registrar(`${actorName()} cambió un tramo de ${pr.code}: ${desde} → ${hasta}`,
        pr.code, 'projects');
      return json(s);
    }

    if (path === '/rest/v1/rpc/delete_project_span') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const s = db.project_spans.find((x) => x.id === body()?.p_span);
      if (!s) return fail('No se encuentra ese tramo', 'P0002');
      const pr = db.projects.find((x) => x.id === s.project_id);
      db.project_spans = db.project_spans.filter((x) => x.id !== s.id);
      espejoTramos(s.project_id);
      registrar(`${actorName()} quitó un tramo de ${pr?.code ?? 'un proyecto'}: `
        + `${s.starts} → ${s.ends}`, pr?.code ?? null, 'projects');
      return json(null);
    }

    if (path === '/rest/v1/rpc/move_project_span') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      if (!body()?.p_start) return fail('Hace falta una fecha');
      const s = db.project_spans.find((x) => x.id === body()?.p_span);
      if (!s) return fail('No se encuentra ese tramo', 'P0002');
      const pr = db.projects.find((x) => x.id === s.project_id);
      // Conserva la duración, como «moved_span_end».
      const largo = Math.round(
        (Date.parse(`${s.ends}T00:00:00Z`) - Date.parse(`${s.starts}T00:00:00Z`)) / 86400000,
      );
      const fin = new Date(`${body().p_start}T00:00:00Z`);
      fin.setUTCDate(fin.getUTCDate() + Math.max(largo, 0));
      const antes = s.starts;
      Object.assign(s, {
        starts: body().p_start, ends: fin.toISOString().slice(0, 10),
        manual: true, updated_at: new Date().toISOString(),
      });
      espejoTramos(s.project_id);
      registrar(`${actorName()} movió a mano un tramo de ${pr?.code ?? 'un proyecto'}: `
        + `${antes} → ${s.starts}`, pr?.code ?? null, 'projects');
      return json(s);
    }

    if (path === '/rest/v1/rpc/save_calendar_note') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const titulo = (body()?.p_title ?? '').trim();
      if (!titulo) return fail('Escribe de qué se trata');
      if (!body()?.p_day) return fail('Hace falta una fecha');
      // PACK 5 · MEJORA 2 · el último día, si lo hay. Igual al primero
      // se guarda como nulo: un evento de un día no tiene final.
      const hasta = body()?.p_end_day ?? null;
      if (hasta && hasta < body().p_day) {
        return fail('El final no puede ser anterior al inicio');
      }
      const finReal = hasta && hasta !== body().p_day ? hasta : null;
      let nota = body()?.p_id ? db.calendar_notes.find((x) => x.id === body().p_id) : null;
      if (body()?.p_id && !nota) return fail('No se encuentra el evento', 'P0002');
      if (!nota) {
        nota = {
          id: `cn-${Math.random().toString(36).slice(2, 8)}`,
          day: body().p_day, end_day: finReal, title: titulo, detail: body()?.p_detail ?? null,
          project_id: body()?.p_project ?? null, created_by: actor().id, is_demo: false,
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        };
        db.calendar_notes.unshift(nota);
      } else {
        Object.assign(nota, {
          day: body().p_day, end_day: finReal, title: titulo, detail: body()?.p_detail ?? null,
          project_id: body()?.p_project ?? null, updated_at: new Date().toISOString(),
        });
      }
      return json(nota);
    }

    if (path === '/rest/v1/rpc/delete_calendar_note') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      db.calendar_notes = db.calendar_notes.filter((x) => x.id !== body()?.p_id);
      return json(null);
    }

    // ---- BLOQUE 4 · obras -------------------------------------------

    const eur = (n) => `${Number(n ?? 0).toLocaleString('es-ES', {
      minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

    if (path === '/rest/v1/rpc/save_work') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const nombre = (body()?.p_name ?? '').trim();
      if (!nombre) return fail('Escribe el nombre de la obra');
      const campos = {
        name: nombre,
        client_id: body()?.p_client ?? null,
        address: (body()?.p_address ?? '').trim() || null,
        description: (body()?.p_description ?? '').trim() || null,
        observations: (body()?.p_observations ?? '').trim() || null,
        updated_at: new Date().toISOString(),
      };
      let obra = body()?.p_id ? db.works.find((x) => x.id === body().p_id) : null;
      if (body()?.p_id && !obra) return fail('No se encuentra la obra', 'P0002');
      if (!obra) {
        db.counters.OBRA += 1;
        obra = {
          id: `works-${Math.random().toString(36).slice(2, 8)}`,
          code: `OBRA-${YEAR}-${String(db.counters.OBRA).padStart(3, '0')}`,
          // Igual que en la tabla: nacen sin periodo propio, así la obra
          // sigue a sus proyectos hasta que alguien escriba las fechas.
          cal_start: null, cal_end: null,
          archived_at: null, is_demo: false, created_by: actor().id,
          created_at: new Date().toISOString(), ...campos,
        };
        db.works.unshift(obra);
        registrar(`${actorName()} creó la obra ${obra.code} · ${obra.name}`, obra.code, 'works');
      } else {
        Object.assign(obra, campos);
        registrar(`${actorName()} cambió la obra ${obra.code}`, obra.code, 'works');
      }
      return json(embed('works', obra));
    }

    if (path === '/rest/v1/rpc/set_project_work') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      const destino = body()?.p_work ?? null;
      if (destino && !db.works.find((x) => x.id === destino)) {
        return fail('No se encuentra la obra', 'P0002');
      }
      if ((pr.work_id ?? null) === destino) return json(embed('projects', pr));
      const antes = db.works.find((x) => x.id === pr.work_id);
      const ahora = db.works.find((x) => x.id === destino);
      pr.work_id = destino;
      pr.updated_at = new Date().toISOString();
      // La anotación va al historial del proyecto Y al de la obra.
      registrar(destino
        ? `${actorName()} metió ${pr.code} en la obra ${ahora.code} · ${ahora.name}`
        : `${actorName()} sacó ${pr.code} de la obra ${antes?.code ?? 'anterior'}`,
        pr.code, 'projects');
      if (ahora) {
        registrar(`${actorName()} metió el proyecto ${pr.code} · ${pr.name} en la obra`,
          ahora.code, 'works');
      }
      if (antes) {
        registrar(`${actorName()} sacó el proyecto ${pr.code} de la obra`, antes.code, 'works');
      }
      return json(embed('projects', pr));
    }

    /**
     * CORREGIR EL CLIENTE de una ficha o de un proyecto.
     *
     * Reproduce las funciones de verdad, con lo que no es evidente: que
     * se quita la persona de contacto si era del cliente anterior, que
     * el cliente de antes NO se toca, y que no se cambia nada de lo
     * relacionado.
     */
    const cambiarCliente = (registro, clienteId, tipo) => {
      const esFicha = tipo === 'fichas';
      if (clienteId === null) {
        if (esFicha && registro.type !== 'visita') {
          return fail('Un presupuesto o un aviso necesita siempre un cliente.');
        }
        if (!esFicha) return fail('Un proyecto necesita siempre un cliente.');
      }
      let nombreAhora = null;
      if (clienteId !== null) {
        const destino = db.clients.find((c) => c.id === clienteId);
        if (!destino) return fail('No se encuentra el cliente', 'P0002');
        if (destino.archived_at) {
          return fail('Ese cliente está archivado. Recupéralo antes de usarlo.');
        }
        nombreAhora = destino.name;
      }
      if ((registro.client_id ?? null) === clienteId) return json(embed(tipo, registro));

      const nombreAntes = db.clients.find((c) => c.id === registro.client_id)?.name ?? null;
      const contacto = db.client_contacts.find((c) => c.id === registro.contact_id);
      const quitarContacto = Boolean(registro.contact_id)
        && (!contacto || contacto.client_id !== clienteId);

      registro.client_id = clienteId;
      if (quitarContacto) registro.contact_id = null;
      registro.updated_at = new Date().toISOString();

      registrar(
        `${actorName()} cambió el cliente de ${registro.code}: `
        + `${nombreAntes ?? 'sin cliente'} → ${nombreAhora ?? 'sin cliente'}`
        + (quitarContacto
          ? '. Se quitó la persona de contacto, que era del cliente anterior.' : ''),
        registro.code, tipo);
      return json(embed(tipo, registro));
    };

    if (path === '/rest/v1/rpc/set_ficha_client') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const f = db.fichas.find((x) => x.id === body()?.p_ficha);
      if (!f) return fail('No se encuentra la ficha', 'P0002');
      return cambiarCliente(f, body()?.p_client ?? null, 'fichas');
    }

    if (path === '/rest/v1/rpc/set_project_client') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      return cambiarCliente(pr, body()?.p_client ?? null, 'projects');
    }

    if (path === '/rest/v1/rpc/archive_work') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const obra = db.works.find((x) => x.id === body()?.p_work);
      if (!obra) return fail('No se encuentra la obra', 'P0002');
      const archivar = body()?.p_archive !== false;
      obra.archived_at = archivar ? new Date().toISOString() : null;
      obra.updated_at = new Date().toISOString();
      registrar(archivar
        ? `${actorName()} archivó la obra ${obra.code}`
        : `${actorName()} recuperó la obra archivada ${obra.code}`, obra.code, 'works');
      return json(embed('works', obra));
    }

    if (path === '/rest/v1/rpc/delete_work') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const obra = db.works.find((x) => x.id === body()?.p_work);
      if (!obra) return fail('No se encuentra la obra', 'P0002');
      const proyectos = db.projects.filter((x) => x.work_id === obra.id);
      const facturado = proyectos.reduce((t, x) => t + Number(x.invoiced_amount ?? 0), 0);
      const extras = (db.work_extras ?? []).filter((x) => x.work_id === obra.id);
      if (facturado > 0) {
        return fail(`No se puede eliminar ${obra.code}: tiene ${eur(facturado)} facturados. `
          + 'Archívala en lugar de eliminarla.', '23503');
      }
      // Los proyectos NO se borran: se quedan sueltos.
      proyectos.forEach((x) => { x.work_id = null; });
      db.work_extras = (db.work_extras ?? []).filter((x) => x.work_id !== obra.id);
      db.comments = db.comments.filter((x) => x.work_id !== obra.id);
      db.works = db.works.filter((x) => x.id !== obra.id);
      registrar(`${actorName()} eliminó la obra ${obra.code} · ${obra.name} `
        + `(${proyectos.length} proyectos quedan sueltos, ${extras.length} extras eliminados)`,
        null, 'works');
      return json({ ok: true, code: obra.code,
        proyectos_sueltos: proyectos.length, extras: extras.length });
    }

    if (path === '/rest/v1/rpc/save_work_extra') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const concepto = (body()?.p_concept ?? '').trim();
      if (!concepto) return fail('Escribe de qué es el coste extra');
      if (body()?.p_amount === null || body()?.p_amount === undefined) {
        return fail('Escribe el importe');
      }
      const importe = Math.round(Number(body().p_amount) * 100) / 100;
      let x = body()?.p_id ? (db.work_extras ?? []).find((e) => e.id === body().p_id) : null;
      if (body()?.p_id && !x) return fail('No se encuentra el coste extra', 'P0002');
      if (!x) {
        const obra = db.works.find((w) => w.id === body()?.p_work);
        if (!obra) return fail('No se encuentra la obra', 'P0002');
        x = {
          id: `work_extras-${Math.random().toString(36).slice(2, 8)}`,
          work_id: obra.id, concept: concepto, amount: importe,
          notes: (body()?.p_notes ?? '').trim() || null,
          // FASE 3.4 · nacen sin facturar: guardar NO factura.
          invoiced: false, invoiced_on: null,
          created_by: actor().id, is_demo: obra.is_demo ?? false,
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        };
        db.work_extras.push(x);
        registrar(`${actorName()} añadió el extra «${concepto}» de ${eur(importe)} `
          + `a la obra ${obra.code}`, obra.code, 'work_extras');
      } else {
        const antes = x.amount;
        const obra = db.works.find((w) => w.id === x.work_id);
        Object.assign(x, {
          concept: concepto, amount: importe,
          notes: (body()?.p_notes ?? '').trim() || null,
          updated_at: new Date().toISOString(),
        });
        registrar(`${actorName()} cambió el extra «${concepto}» de ${eur(antes)} `
          + `a ${eur(importe)} en la obra ${obra?.code ?? ''}`, obra?.code ?? null, 'work_extras');
      }
      return json(x);
    }

    // FASE 3.4 · marcar o desmarcar un coste extra como facturado.
    if (path === '/rest/v1/rpc/set_work_extra_invoiced') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const x = (db.work_extras ?? []).find((e) => e.id === body()?.p_extra);
      if (!x) return fail('No se encuentra el coste extra', 'P0002');
      const obra = db.works.find((w) => w.id === x.work_id);
      x.invoiced = Boolean(body()?.p_invoiced);
      x.invoiced_on = x.invoiced ? (body()?.p_on ?? today()) : null;
      x.updated_at = new Date().toISOString();
      registrar(x.invoiced
        ? `${actorName()} marcó como facturado el coste extra «${x.concept}» `
          + `(${eur(x.amount)}) de ${obra?.code ?? 'una obra'}`
        : `${actorName()} quitó la marca de facturado del coste extra «${x.concept}» `
          + `de ${obra?.code ?? 'una obra'}`,
        obra?.code ?? null, 'work_extras');
      return json(x);
    }

    if (path === '/rest/v1/rpc/delete_work_extra') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const x = (db.work_extras ?? []).find((e) => e.id === body()?.p_id);
      if (!x) return fail('No se encuentra el coste extra', 'P0002');
      const obra = db.works.find((w) => w.id === x.work_id);
      db.work_extras = db.work_extras.filter((e) => e.id !== x.id);
      registrar(`${actorName()} quitó el extra «${x.concept}» de ${eur(x.amount)} `
        + `de la obra ${obra?.code ?? ''}`, obra?.code ?? null, 'work_extras');
      return json(null);
    }

    if (path === '/rest/v1/rpc/set_project_invoiced') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const pr = db.projects.find((x) => x.id === body()?.p_project);
      if (!pr) return fail('No se encuentra el proyecto', 'P0002');
      const facturar = Boolean(body()?.p_invoiced);
      let importe = null;
      if (facturar) {
        importe = Math.round(Number(body()?.p_amount ?? pr.budget_amount ?? 0) * 100) / 100;
        if (importe < 0) return fail('El importe facturado no puede ser negativo');
        pr.invoiced_amount = importe;
        pr.invoiced_on = body()?.p_on ?? today();
        // El estado de cobro que ya existía: no se crea otro sistema.
        if (pr.billing_status === 'por_facturar') pr.billing_status = 'pendiente_cobro';
      } else {
        pr.invoiced_amount = null;
        pr.invoiced_on = null;
      }
      pr.updated_at = new Date().toISOString();
      registrar(facturar
        ? `${actorName()} marcó ${pr.code} como facturado por ${eur(importe)}`
        : `${actorName()} quitó la marca de facturado de ${pr.code}`, pr.code, 'projects');
      const obra = db.works.find((w) => w.id === pr.work_id);
      if (obra) {
        registrar(facturar
          ? `${actorName()} facturó ${pr.code} por ${eur(importe)}`
          : `${actorName()} quitó la facturación de ${pr.code}`, obra.code, 'works');
      }
      return json(embed('projects', pr));
    }

    if (path === '/rest/v1/rpc/set_gap_days') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const n = Number(body()?.p_days);
      if (Number.isNaN(n) || n < 0 || n > 30) {
        return fail('El margen entre proyectos tiene que estar entre 0 y 30 días');
      }
      db.settings.gap_days = n;
      return json(db.settings);
    }

    if (path === '/rest/v1/non_working_days') {
      return json(applyFilters(db.non_working_days, url));
    }

    if (path === '/rest/v1/rpc/trash_document') {
      if (soloAdmin()) return fail('No se encuentra el documento', 'P0002');
      const doc = db.documents.find((d) => d.id === body()?.p_doc);
      if (doc) doc.deleted_at = new Date().toISOString();
      registrar(`${actorName()} envió a la papelera «${doc?.file_name}»`, null, 'documents');
      return json(null);
    }

    if (path === '/rest/v1/rpc/restore_document') {
      if (soloAdmin()) return fail('No se encuentra el documento', 'P0002');
      const doc = db.documents.find((d) => d.id === body()?.p_doc);
      if (doc) doc.deleted_at = null;
      registrar(`${actorName()} restauró de la papelera «${doc?.file_name}»`, null, 'documents');
      return json(null);
    }

    // Los contactos se archivan: si se borrasen, los presupuestos antiguos
    // perderían con quién se habló.
    if (path === '/rest/v1/rpc/archive_contact') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const c = db.client_contacts.find((k) => k.id === body()?.p_contact);
      if (!c) return fail('No se encuentra ese contacto.', '22023');
      c.archived_at = body()?.p_archive === false ? null : new Date().toISOString();
      registrar(`${actorName()} archivó el contacto ${c.name}`, null, 'client_contacts');
      return json(null);
    }

    // ---------------- Datos de ejemplo ----------------
    //
    // Las funciones se dejan aquí a propósito: en la base de datos siguen
    // existiendo hasta que se ejecute «50_retirar_demo.sql», que está
    // pendiente de aprobación. Lo que se ha retirado es el botón.
    //
    // El contador permite comprobar que NINGUNA pantalla las llama ya.
    if (path.startsWith('/rest/v1/rpc/demo_status')
        || path.startsWith('/rest/v1/rpc/seed_demo')
        || path.startsWith('/rest/v1/rpc/clear_demo')) {
      db.demo_llamadas = (db.demo_llamadas ?? 0) + 1;
    }

    if (path === '/rest/v1/rpc/demo_status') {
      if (soloAdmin()) return json(null);
      return json(demoResumen(db, people));
    }

    if (path === '/rest/v1/rpc/seed_demo') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      if (db.clients.some((c) => c.is_demo)) {
        return fail('Los datos de ejemplo ya están puestos. Si quieres volver a '
          + 'empezar, usa antes «Limpiar datos demo».', '22023');
      }
      sembrarDemo(db, people);
      registrar(`${actorName()} puso los datos de ejemplo`, null, 'app_settings');
      const { hay_datos: _, ...resumen } = demoResumen(db, people);
      return json(resumen);
    }

    if (path === '/rest/v1/rpc/clear_demo') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      let total = 0;
      const borradas = {};
      for (const tabla of DEMO_TABLES) {
        if (!Array.isArray(db[tabla])) continue;
        const antes = db[tabla].length;
        db[tabla] = db[tabla].filter((r) => !r.is_demo);
        const n = antes - db[tabla].length;
        if (n > 0) { borradas[tabla] = n; total += n; }
      }
      const fuera = people.filter((p) => p.is_demo).length;
      for (let i = people.length - 1; i >= 0; i--) if (people[i].is_demo) people.splice(i, 1);
      if (fuera) { borradas.profiles = fuera; total += fuera; }
      registrar(`${actorName()} limpió los datos de ejemplo (${total} registros)`, null, 'app_settings');
      return json({ total, borradas });
    }

    if (path === '/rest/v1/rpc/convert_budget_to_project') {
      const ficha = db.fichas.find((f) => f.id === body()?.p_ficha);
      if (!ficha || ficha.status !== 'aceptado') {
        return fail('Solo los presupuestos aceptados pueden convertirse en proyecto');
      }
      if (db.projects.some((p) => p.source_ficha_id === ficha.id)) {
        return fail('Este presupuesto ya se convirtió en un proyecto', '23505');
      }
      db.counters.PROY += 1;
      const project = {
        id: `proj-${Math.random().toString(36).slice(2, 8)}`,
        code: `PROY-${YEAR}-${String(db.counters.PROY).padStart(3, '0')}`,
        client_id: ficha.client_id, contact_id: null, source_ficha_id: ficha.id,
        name: body()?.p_name ?? ficha.title ?? `Proyecto de ${ficha.code}`,
        description: ficha.description, measures: null, finish: null, location: null,
        address: ficha.address, observations: null,
        budget_amount: ficha.amount, advance_amount: null,
        budget_hours_fab: 0, budget_hours_mont: 0,
        phase: 'preparacion', no_assembly: false, billing_status: 'por_facturar',
        finished_at: null, archived_at: null, is_demo: false,
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      db.projects.push(project);
      registrar(`Salvi Plaza creó el proyecto ${project.code} · ${project.name} (desde el presupuesto ${ficha.code})`, project.code, 'projects');
      return json(project.id);
    }

    /**
     * MEJORA 2 · «link_visit»: vincula una visita técnica a un
     * presupuesto, a un aviso o a un proyecto. Con los dos destinos
     * vacíos, la desvincula.
     *
     * Las mismas comprobaciones que la función de la base de datos, con
     * los mismos códigos de error: si la pantalla depende de uno, la
     * prueba del navegador se entera.
     */
    if (path === '/rest/v1/rpc/link_visit') {
      const user = getUser();
      if (!user || user.role !== 'admin') {
        return fail('No tienes permisos para realizar esta acción', '42501');
      }
      const visita = db.fichas.find((f) => f.id === body()?.p_visit);
      const destinoFicha = body()?.p_ficha ?? null;
      const destinoProyecto = body()?.p_project ?? null;

      if (!visita) return fail('No se encuentra la visita', 'P0002');
      if (visita.type !== 'visita') {
        return fail('Solo las visitas técnicas se pueden vincular a un presupuesto o a un proyecto');
      }
      if (destinoFicha && destinoProyecto) {
        return fail('Una visita se vincula a un presupuesto o a un proyecto, no a los dos');
      }

      let codigo = null;
      if (destinoFicha) {
        const o = db.fichas.find((f) => f.id === destinoFicha);
        if (!o) return fail('No se encuentra el presupuesto o el aviso al que vincular la visita', 'P0002');
        if (o.type === 'visita') return fail('Una visita técnica no se vincula a otra visita');
        codigo = o.code;
      } else if (destinoProyecto) {
        const p = db.projects.find((x) => x.id === destinoProyecto);
        if (!p) return fail('No se encuentra el proyecto al que vincular la visita', 'P0002');
        codigo = p.code;
      }

      // Ya está vinculada ahí: no se toca nada y no se repite el apunte.
      if ((visita.linked_ficha_id ?? null) === destinoFicha
          && (visita.linked_project_id ?? null) === destinoProyecto) {
        return json(visita);
      }

      visita.linked_ficha_id = destinoFicha;
      visita.linked_project_id = destinoProyecto;
      visita.updated_at = new Date().toISOString();
      registrar(codigo
        ? `Salvi Plaza vinculó la visita técnica ${visita.code} a ${codigo}`
        : `Salvi Plaza desvinculó la visita técnica ${visita.code}`, visita.code, 'fichas');
      return json(visita);
    }

    /**
     * MEJORA 6 · LAS FUNCIONES DE LA BANDEJA.
     *
     * Las de RECEPCIÓN no están: en la base de datos solo las puede
     * llamar el servidor con la clave «service_role», y el navegador
     * recibe un 42501. Aquí se responde lo mismo, para que ninguna
     * pantalla pueda depender de ellas sin que la prueba se entere.
     */
    if (path === '/rest/v1/rpc/receive_mail_request'
        || path === '/rest/v1/rpc/attach_mail_document'
        || path === '/rest/v1/rpc/mark_mail_request_error') {
      return fail('No tienes permisos para realizar esta acción', '42501');
    }

    if (path === '/rest/v1/rpc/review_mail_request') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const m = db.mail_requests.find((x) => x.id === body()?.p_request);
      if (!m) return fail('No se encuentra la solicitud', 'P0002');
      if (m.status === 'descartada') {
        return fail('Esta solicitud está descartada. Recupérala antes de revisarla.');
      }
      const cliente = body()?.p_client ?? null;
      if (cliente && !db.clients.some((c) => c.id === cliente && !c.archived_at)) {
        return fail('No se encuentra el cliente, o está archivado', 'P0002');
      }
      const correo = (body()?.p_original_sender_email ?? '').trim();
      m.client_id = cliente;
      m.notes = (body()?.p_notes ?? '').trim() || null;
      if (correo) {
        m.original_sender_email = correo.toLowerCase();
        m.sender_needs_review = false;
      }
      const nombre = (body()?.p_original_sender_name ?? '').trim();
      if (nombre) m.original_sender_name = nombre;
      m.reviewed_by = actor().id;
      m.reviewed_at = new Date().toISOString();
      if (m.status !== 'vinculada') m.status = 'revisada';
      if (m.status === 'revisada') m.error_detail = null;
      m.updated_at = new Date().toISOString();
      registrar(`${actorName()} revisó la solicitud ${m.code}`, m.code, 'mail_requests');
      return json(m);
    }

    if (path === '/rest/v1/rpc/link_mail_request') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const m = db.mail_requests.find((x) => x.id === body()?.p_request);
      if (!m) return fail('No se encuentra la solicitud', 'P0002');
      const ficha = body()?.p_ficha ?? null;
      const proyecto = body()?.p_project ?? null;
      if (ficha && proyecto) {
        return fail('Una solicitud se vincula a una ficha o a un proyecto, no a los dos');
      }
      let codigo = null;
      if (ficha) {
        const f = db.fichas.find((x) => x.id === ficha);
        if (!f) return fail('No se encuentra la ficha a la que vincular la solicitud', 'P0002');
        codigo = f.code;
      } else if (proyecto) {
        const p = db.projects.find((x) => x.id === proyecto);
        if (!p) return fail('No se encuentra el proyecto al que vincular la solicitud', 'P0002');
        codigo = p.code;
      } else {
        return fail('Di a qué se vincula la solicitud');
      }
      if ((m.target_ficha_id ?? null) === ficha && (m.target_project_id ?? null) === proyecto) {
        return json(m);
      }
      m.target_ficha_id = ficha;
      m.target_project_id = proyecto;
      m.status = 'vinculada';
      m.reviewed_by = m.reviewed_by ?? actor().id;
      m.reviewed_at = m.reviewed_at ?? new Date().toISOString();
      m.updated_at = new Date().toISOString();
      registrar(`${actorName()} vinculó la solicitud ${m.code} a ${codigo}`, m.code, 'mail_requests');
      return json(m);
    }

    if (path === '/rest/v1/rpc/discard_mail_request') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const m = db.mail_requests.find((x) => x.id === body()?.p_request);
      if (!m) return fail('No se encuentra la solicitud', 'P0002');
      if (m.status === 'vinculada') {
        return fail('Esta solicitud ya está vinculada. Desvincúlala antes de descartarla.');
      }
      m.status = 'descartada';
      const nota = (body()?.p_note ?? '').trim();
      if (nota) m.notes = nota;
      m.reviewed_by = actor().id;
      m.reviewed_at = new Date().toISOString();
      registrar(`${actorName()} descartó la solicitud ${m.code}`, m.code, 'mail_requests');
      return json(m);
    }

    if (path === '/rest/v1/rpc/restore_mail_request') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const m = db.mail_requests.find((x) => x.id === body()?.p_request);
      if (!m || m.status !== 'descartada') {
        return fail('Solo se recuperan las solicitudes descartadas');
      }
      m.status = 'pendiente';
      m.updated_at = new Date().toISOString();
      registrar(`${actorName()} recuperó la solicitud ${m.code}`, m.code, 'mail_requests');
      return json(m);
    }

    /* ---------------- GESTIONES INTERNAS · las funciones ----------------
     *
     * Las mismas reglas que la migración 70, porque si aquí fueran más
     * blandas las pruebas dirían que todo va bien mientras la base de
     * datos de verdad rechaza la operación.
     */
    if (path === '/rest/v1/rpc/delete_internal_list') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const lista = db.internal_lists.find((l) => l.id === body()?.p_list);
      if (!lista) return fail('No se encuentra la lista', 'P0002');
      // Las ARCHIVADAS cuentan igual que las activas: son el histórico.
      const dentro = db.internal_tasks.filter((x) => x.list_id === lista.id);
      if (dentro.length) {
        return fail(`La lista «${lista.name}» todavía tiene ${dentro.length} tarjeta(s). `
          + 'Muévelas a otra lista antes de borrarla.');
      }
      db.internal_lists = db.internal_lists.filter((l) => l.id !== lista.id);
      return json(null);
    }

    if (path === '/rest/v1/rpc/move_internal_task') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const tarea = db.internal_tasks.find((x) => x.id === body()?.p_task);
      if (!tarea) return fail('No se encuentra la tarea', 'P0002');
      if (tarea.archived_at) return fail('La tarea está archivada. Recupérala antes de moverla.');
      const destino = body()?.p_list ?? tarea.list_id;
      if (!db.internal_lists.some((l) => l.id === destino)) {
        return fail('No se encuentra la lista de destino', 'P0002');
      }
      tarea.list_id = destino;
      if (body()?.p_position != null) tarea.position = body().p_position * 10;
      tarea.updated_at = new Date().toISOString();
      return json(tarea);
    }

    if (path === '/rest/v1/rpc/archive_internal_task') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const tarea = db.internal_tasks.find((x) => x.id === body()?.p_task);
      if (!tarea) return fail('No se encuentra la tarea', 'P0002');
      tarea.archived_at = tarea.archived_at ?? new Date().toISOString();
      tarea.updated_at = new Date().toISOString();
      return json(tarea);
    }

    if (path === '/rest/v1/rpc/restore_internal_task') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const tarea = db.internal_tasks.find((x) => x.id === body()?.p_task);
      if (!tarea) return fail('No se encuentra la tarea', 'P0002');
      const destino = body()?.p_list ?? tarea.list_id;
      if (!db.internal_lists.some((l) => l.id === destino)) {
        return fail('No se encuentra la lista a la que devolver la tarea', 'P0002');
      }
      tarea.archived_at = null;
      tarea.list_id = destino;
      tarea.position = Math.max(0, ...db.internal_tasks
        .filter((x) => x.list_id === destino && !x.archived_at)
        .map((x) => x.position)) + 10;
      tarea.updated_at = new Date().toISOString();
      return json(tarea);
    }

    /*
     * PACK 2 · MEJORA 6 · eliminar una tarjeta.
     *
     * Las MISMAS reglas que la migración 71: se lleva el checklist y
     * los adjuntos, devuelve SOLO las rutas de esta tarjeta, y NO toca
     * el evento del calendario.
     */
    if (path === '/rest/v1/rpc/delete_internal_task') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const tarea = db.internal_tasks.find((x) => x.id === body()?.p_task);
      if (!tarea) return fail('No se encuentra la tarea', 'P0002');

      const mios = (db.documents ?? []).filter((d) => d.internal_task_id === tarea.id);
      const rutas = mios.map((d) => d.storage_path);
      db.documents = (db.documents ?? []).filter((d) => d.internal_task_id !== tarea.id);
      db.internal_task_items = db.internal_task_items.filter((i) => i.task_id !== tarea.id);
      db.internal_tasks = db.internal_tasks.filter((x) => x.id !== tarea.id);
      // El evento se queda en «calendar_notes», a propósito.
      return json(rutas);
    }

    if (path === '/rest/v1/rpc/delete_internal_task_file') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const doc = (db.documents ?? []).find((d) => d.id === body()?.p_document);
      if (!doc) return fail('No se encuentra el archivo', 'P0002');
      // Solo vale para adjuntos de tarjeta: si no, serviría para
      // saltarse la papelera de cualquier documento.
      if (!doc.internal_task_id) {
        return fail('Este archivo no es de una tarjeta de Gestiones internas');
      }
      db.documents = db.documents.filter((d) => d.id !== doc.id);
      return json(doc.storage_path);
    }

    if (path === '/rest/v1/rpc/delete_internal_task_item') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const antes = db.internal_task_items.length;
      db.internal_task_items = db.internal_task_items.filter((i) => i.id !== body()?.p_item);
      if (db.internal_task_items.length === antes) {
        return fail('No se encuentra el elemento del checklist', 'P0002');
      }
      return json(null);
    }

    /*
     * EL EVENTO · lo mismo que hace la función de verdad: NO escribe un
     * tipo de evento nuevo, crea o actualiza una nota normal de
     * «calendar_notes». Si la tarjeta ya tenía una, se ACTUALIZA; por
     * eso editar no duplica.
     */
    if (path === '/rest/v1/rpc/set_internal_task_event') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const tarea = db.internal_tasks.find((x) => x.id === body()?.p_task);
      if (!tarea) return fail('No se encuentra la tarea', 'P0002');

      const dia = body()?.p_day ?? null;
      if (!dia) {
        tarea.calendar_note_id = null;
        tarea.updated_at = new Date().toISOString();
        return json(tarea);
      }

      const titulo = (body()?.p_title ?? '').trim() || tarea.title;
      const existente = db.calendar_notes.find((n) => n.id === tarea.calendar_note_id);
      if (existente) {
        existente.day = dia;
        existente.title = titulo;
        existente.detail = body()?.p_detail ?? null;
        existente.updated_at = new Date().toISOString();
      } else {
        const nota = {
          id: `note-${Math.random().toString(36).slice(2, 8)}`,
          day: dia, title: titulo, detail: body()?.p_detail ?? null,
          project_id: null, created_by: getUser()?.id ?? null, is_demo: false,
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        };
        db.calendar_notes.push(nota);
        tarea.calendar_note_id = nota.id;
      }
      tarea.updated_at = new Date().toISOString();
      return json(tarea);
    }

    if (path === '/rest/v1/rpc/change_project_phase') {
      const project = db.projects.find((p) => p.id === body()?.p_project);
      const next = body()?.p_phase;
      if (!project) return fail('No se encuentra el proyecto', 'P0002');
      if (project.archived_at) return fail('El proyecto está archivado');
      if (next === 'finalizado') return fail('Para cerrar el proyecto usa el botón «Finalizar proyecto»');
      if (next === 'montaje' && project.no_assembly) {
        return fail('El proyecto está marcado como «Sin montaje». Quita esa marca para pasar a Montaje');
      }
      if (project.phase === 'fabricacion' && next === 'facturacion' && !project.no_assembly) {
        return fail('De Fabricación se pasa a Montaje. Si este proyecto no lleva montaje, márcalo como «Sin montaje»');
      }
      registrar(`Salvi Plaza cambió el proyecto ${project.code} de ${PHASE_LABEL[project.phase]} → ${PHASE_LABEL[next]}`, project.code, 'projects');
      project.phase = next;
      project.finished_at = null;
      project.updated_at = new Date().toISOString();
      db.project_substatuses = db.project_substatuses.filter(
        (s) => s.project_id !== project.id || s.phase === next,
      );

      // BLOQUE 3: al ENTRAR en fabricación, el proyecto busca hueco solo,
      // igual que hace el disparador de la base de datos.
      if (next === 'fabricacion' && project.autoplan !== false
          && !project.fab_start && !project.fab_manual) {
        const dias = diasDeTrabajo(project.budget_hours_fab, project.fab_workers ?? 2);
        if (dias > 0) {
          project.fab_start = siguienteLaborable(today());
          project.fab_end = finDeTramo(project.fab_start, dias);
        }
        const diasM = diasDeTrabajo(project.budget_hours_mont, project.mont_workers ?? 2);
        if (diasM > 0 && !project.no_assembly && !project.mont_manual) {
          project.mont_start = project.fab_end
            ? sumarLaborables(sumarDias(project.fab_end, 1), margenLibre())
            : siguienteLaborable(today());
          project.mont_end = finDeTramo(project.mont_start, diasM);
        }
        registrar(`${actorName()} planificó ${project.code}`, project.code, 'projects');
      }

      return json(project);
    }

    if (path === '/rest/v1/rpc/set_project_substatuses') {
      const project = db.projects.find((p) => p.id === body()?.p_project);
      const list = body()?.p_substatuses ?? [];
      if (!project) return fail('No se encuentra el proyecto', 'P0002');
      // Como la función de verdad: solo se quitan los que ya no están (y
      // los de otra fase), y los que YA estaban no se vuelven a apuntar
      // en el historial. Antes se borraba todo y se reinsertaba, así que
      // el historial se llenaba de «añadió» falsos.
      const antes = db.project_substatuses.filter((s) => s.project_id === project.id);
      const sobran = antes.filter((s) => s.phase !== project.phase || !list.includes(s.substatus));
      db.project_substatuses = db.project_substatuses.filter((s) => !sobran.includes(s));
      const etiqueta = (s) => SUBSTATUS_ES[s] ?? s;

      sobran.forEach((s) => registrar(
        `${actorName()} quitó el subestado «${etiqueta(s.substatus)}» en ${project.code}`,
        project.code, 'project_substatuses'));

      list.forEach((substatus) => {
        if (antes.some((s) => s.phase === project.phase && s.substatus === substatus)) return;
        db.project_substatuses.push({
          project_id: project.id, phase: project.phase, substatus,
          is_demo: false, created_at: new Date().toISOString(),
        });
        registrar(
          `${actorName()} añadió el subestado «${etiqueta(substatus)}» en ${project.code}`,
          project.code, 'project_substatuses');
      });
      return json(null);
    }

    if (path === '/rest/v1/rpc/set_billing_status') {
      const project = db.projects.find((p) => p.id === body()?.p_project);
      if (!project) return fail('No se encuentra el proyecto', 'P0002');
      project.billing_status = body()?.p_status;
      project.updated_at = new Date().toISOString();
      registrar(`Salvi Plaza cambió la facturación de ${project.code}`, project.code, 'projects');
      return json(null);
    }

    if (path === '/rest/v1/rpc/finalize_project') {
      const project = db.projects.find((p) => p.id === body()?.p_project);
      if (!project) return fail('No se encuentra el proyecto', 'P0002');
      if (project.phase !== 'facturacion' || project.billing_status !== 'cobrado') {
        return fail('Solo se puede finalizar un proyecto que esté en Facturación y cobrado');
      }
      project.phase = 'finalizado';
      project.finished_at = new Date().toISOString();
      project.updated_at = project.finished_at;
      db.project_substatuses = db.project_substatuses.filter((s) => s.project_id !== project.id);
      registrar(`Salvi Plaza finalizó el proyecto ${project.code}`, project.code, 'projects');
      return json(project);
    }

    if (path === '/rest/v1/rpc/reopen_project') {
      const project = db.projects.find((p) => p.id === body()?.p_project);
      if (!project || project.phase !== 'finalizado') return fail('El proyecto no está finalizado');
      project.phase = 'facturacion';
      project.finished_at = null;
      registrar(`Salvi Plaza reabrió el proyecto ${project.code}`, project.code, 'projects');
      return json(null);
    }

    // ---------------- Órdenes de trabajo (fase 4) ----------------
    if (path === '/rest/v1/rpc/assign_order_workers') {
      const order = db.work_orders.find((o) => o.id === body()?.p_order);
      const list = body()?.p_workers ?? [];
      if (!order) return fail('No se encuentra la orden de trabajo', 'P0002');

      const bloqueado = db.work_order_workers.find((w) => w.order_id === order.id
        && !list.includes(w.worker_id)
        && (w.submitted_at || Number(w.hours ?? 0) > 0 || (w.work_done ?? '').trim()));
      if (bloqueado) {
        const quien = people.find((p) => p.id === bloqueado.worker_id)?.full_name ?? 'Esa persona';
        return fail(`${quien} ya ha registrado trabajo en esta orden: no se le puede quitar`);
      }

      db.work_order_workers = db.work_order_workers.filter(
        (w) => w.order_id !== order.id || list.includes(w.worker_id),
      );
      list.forEach((workerId) => {
        if (db.work_order_workers.some((w) => w.order_id === order.id && w.worker_id === workerId)) return;
        db.work_order_workers.push({
          order_id: order.id, worker_id: workerId, work_done: null, hours: null,
          submitted_at: null, assigned_at: new Date().toISOString(),
          updated_at: new Date().toISOString(), is_demo: false,
        });
        avisar(workerId, 'orden_asignada', 'Nueva orden asignada', orderCaption(order), order.id);
        registrar(
          `${actorName()} asignó la orden ${order.code} a ${people.find((p) => p.id === workerId)?.full_name ?? ''}`,
          order.code, 'work_order_workers',
        );
      });
      recompute(order);
      return json(null);
    }

    if (path === '/rest/v1/rpc/save_order_part') {
      const order = db.work_orders.find((o) => o.id === body()?.p_order);
      if (!order) return fail('No se encuentra la orden de trabajo', 'P0002');
      const part = db.work_order_workers.find(
        (w) => w.order_id === order.id && w.worker_id === actor().id,
      );
      if (!part) return fail('Esta orden no está asignada a ti', '42501');
      if (order.archived_at) return fail('La orden está archivada');
      if (order.scheduled_date > today()) {
        return fail(`Esta orden es del ${order.scheduled_date.split('-').reverse().join('/')} : todavía no se puede rellenar`);
      }
      if (order.status === 'validada') return fail('La orden ya está validada: no se puede modificar');
      if (order.status === 'realizada') return fail('La orden ya está enviada y pendiente de revisión');

      const hours = Number(body()?.p_hours ?? 0);
      const done = (body()?.p_work_done ?? '').trim();
      const submit = Boolean(body()?.p_submit);
      if (hours < 0 || hours > 24) return fail('Las horas deben estar entre 0 y 24');
      if (submit && !done) return fail('Escribe el trabajo realizado antes de enviar la orden');
      if (submit && hours <= 0) return fail('Indica las horas trabajadas antes de enviar la orden');

      part.work_done = done || null;
      part.hours = hours || null;
      part.submitted_at = submit ? new Date().toISOString() : null;
      part.updated_at = new Date().toISOString();

      registrar(
        submit
          ? `${actorName()} envió su parte de la orden ${order.code}`
          : `${actorName()} guardó su parte de la orden ${order.code}`,
        order.code, 'work_order_workers',
      );

      recompute(order);
      if (submit && order.status === 'realizada') {
        people.filter((p) => p.role === 'admin').forEach((adm) => avisar(
          adm.id, 'orden_enviada', 'Orden pendiente de revisión',
          `${actorName()} ha enviado ${orderCaption(order)}`, order.id,
        ));
        registrar(`${actorName()} envió la orden ${order.code} a revisión`, order.code, 'work_orders');
      }
      return json(order);
    }

    if (path === '/rest/v1/rpc/validate_order') {
      const order = db.work_orders.find((o) => o.id === body()?.p_order);
      if (!order) return fail('No se encuentra la orden de trabajo', 'P0002');
      if (order.status !== 'realizada') return fail('Solo se valida una orden que esté pendiente de revisión');
      order.status = 'validada';
      order.validated_at = new Date().toISOString();
      order.validated_by = actor().id;
      order.updated_at = order.validated_at;
      db.work_order_workers.filter((w) => w.order_id === order.id).forEach(
        (w) => avisar(w.worker_id, 'validacion', 'Orden validada', orderCaption(order), order.id),
      );
      registrar(`${actorName()} validó la orden ${order.code}`, order.code, 'work_orders');
      return json(order);
    }

    if (path === '/rest/v1/rpc/return_order') {
      const order = db.work_orders.find((o) => o.id === body()?.p_order);
      const reason = (body()?.p_reason ?? '').trim();
      if (!order) return fail('No se encuentra la orden de trabajo', 'P0002');
      if (!reason) return fail('Escribe el motivo de la devolución');
      if (!['realizada', 'validada'].includes(order.status)) {
        return fail('Solo se devuelve una orden que ya se haya enviado');
      }
      order.status = 'devuelta';
      order.returned_at = new Date().toISOString();
      order.return_reason = reason;
      order.submitted_at = null;
      order.validated_at = null;
      order.validated_by = null;
      order.updated_at = order.returned_at;
      db.work_order_workers.filter((w) => w.order_id === order.id).forEach((w) => {
        w.submitted_at = null;
        avisar(w.worker_id, 'devolucion', 'Orden devuelta', reason, order.id);
      });
      db.comments.push({
        id: `comment-${Math.random().toString(36).slice(2, 8)}`,
        ficha_id: null, project_id: null, order_id: order.id, author_id: actor().id,
        body: `Orden devuelta. Motivo: ${reason}`, created_at: new Date().toISOString(),
      });
      registrar(`${actorName()} devolvió la orden ${order.code}. Motivo: ${reason}`, order.code, 'work_orders');
      return json(order);
    }

    if (path === '/rest/v1/rpc/mark_notifications_read') {
      let changed = 0;
      db.notifications.filter((n) => n.user_id === actor().id && !n.read_at).forEach((n) => {
        n.read_at = new Date().toISOString();
        changed++;
      });
      return json(changed);
    }

    // ---------------------------------------------------------------
    // MENCIONAR A ALGUIEN EN UN COMENTARIO CON @
    // ---------------------------------------------------------------

    /**
     * «comment_mention_candidates»: a quién se puede mencionar.
     *
     * La administración y quien está asignado a ese sitio. A quien no
     * tiene nada que ver con él, la lista vacía, igual que la función de
     * verdad: así la prueba comprueba el permiso y no que la pantalla
     * esconda nombres.
     */
    if (path === '/rest/v1/rpc/comment_mention_candidates') {
      const user = getUser() ?? ADMIN;
      const b2 = body() ?? {};
      if (!puedeComentar(user, b2)) return json([]);
      const puede = (p) => {
        if (p.role === 'admin') return true;
        if (b2.p_project) {
          return db.project_workers.some(
            (pw) => pw.project_id === b2.p_project && pw.worker_id === p.id);
        }
        if (b2.p_ficha) {
          return db.ficha_workers.some(
            (fw) => fw.ficha_id === b2.p_ficha && fw.worker_id === p.id)
            || db.fichas.some((f) => f.id === b2.p_ficha && f.assigned_to === p.id);
        }
        if (b2.p_order) {
          return db.work_order_workers.some(
            (ow) => ow.order_id === b2.p_order && ow.worker_id === p.id);
        }
        if (b2.p_report) {
          return db.work_reports.some((r) => r.id === b2.p_report && r.worker_id === p.id)
            || db.work_report_workers.some(
              (rw) => rw.report_id === b2.p_report && rw.worker_id === p.id);
        }
        return false;
      };
      return json(people
        .filter((p) => p.active !== false && p.id !== user.id && puede(p))
        .map((p) => ({ id: p.id, full_name: p.full_name, role: p.role }))
        .sort((a2, b3) => (b3.role === 'admin') - (a2.role === 'admin')
          || a2.full_name.localeCompare(b3.full_name)));
    }

    /**
     * «post_comment»: guarda el comentario y sus menciones de una vez.
     *
     * Un comentario CON menciones avisa SOLO a los mencionados: si
     * avisara además a todo el mundo, el aviso de la mención se perdería
     * entre el ruido. Es la misma idea que ya había para los
     * comentarios dirigidos a una persona.
     */
    if (path === '/rest/v1/rpc/post_comment') {
      const user = getUser() ?? ADMIN;
      const b2 = body() ?? {};
      const texto = String(b2.p_body ?? '').trim();
      if (!texto) return fail('Escribe un comentario antes de enviarlo', '22023');
      if (texto.length > 4000) {
        return fail('El comentario es demasiado largo (máximo 4.000 caracteres)', '22023');
      }
      const cuantos = ['p_ficha', 'p_project', 'p_order', 'p_report', 'p_work']
        .filter((k) => b2[k]).length;
      if (cuantos !== 1) return fail('Un comentario cuelga de una sola cosa', '22023');
      if (!puedeComentar(user, b2)) {
        return fail('No tienes permisos para comentar aquí', '42501');
      }

      const ids = [...new Set((b2.p_mentions ?? []).filter((x) => x && x !== user.id))];
      if (ids.length) {
        // Se vuelve a calcular quién es candidato, igual que la función
        // de verdad: la lista de la pantalla no decide nada.
        const permitidos = new Set(people
          .filter((p) => p.active !== false && p.id !== user.id)
          .filter((p) => {
            if (p.role === 'admin') return true;
            if (b2.p_project) {
              return db.project_workers.some(
                (pw) => pw.project_id === b2.p_project && pw.worker_id === p.id);
            }
            if (b2.p_ficha) {
              return db.ficha_workers.some(
                (fw) => fw.ficha_id === b2.p_ficha && fw.worker_id === p.id)
                || db.fichas.some((f) => f.id === b2.p_ficha && f.assigned_to === p.id);
            }
            if (b2.p_order) {
              return db.work_order_workers.some(
                (ow) => ow.order_id === b2.p_order && ow.worker_id === p.id);
            }
            if (b2.p_report) {
              return db.work_reports.some((r) => r.id === b2.p_report && r.worker_id === p.id)
                || db.work_report_workers.some(
                  (rw) => rw.report_id === b2.p_report && rw.worker_id === p.id);
            }
            return false;
          })
          .map((p) => p.id));
        if (ids.some((id) => !permitidos.has(id))) {
          return fail('Solo puedes mencionar a quien puede ver este comentario', '42501');
        }
      }

      const fila = {
        id: `c-${Math.random().toString(36).slice(2, 8)}`,
        ficha_id: b2.p_ficha ?? null, project_id: b2.p_project ?? null,
        order_id: b2.p_order ?? null, report_id: b2.p_report ?? null,
        work_id: b2.p_work ?? null, target_worker_id: b2.p_target_worker ?? null,
        author_id: user.id, body: texto, is_demo: false,
        created_at: new Date().toISOString(),
      };
      db.comments.push(fila);

      const donde = db.projects.find((x) => x.id === b2.p_project)?.code
        ?? db.work_reports.find((x) => x.id === b2.p_report)?.code
        ?? db.work_orders.find((x) => x.id === b2.p_order)?.code
        ?? db.fichas.find((x) => x.id === b2.p_ficha)?.code
        ?? db.works.find((x) => x.id === b2.p_work)?.code ?? null;

      if (ids.length) {
        ids.forEach((id) => {
          db.comment_mentions.push({
            comment_id: fila.id, user_id: id, created_at: new Date().toISOString(),
          });
          /*
            PACK 5 · MEJORA 4 · EL AVISO LLEVA EL COMENTARIO.

            Antes esto llamaba a «avisar», que solo sabe poner
            «order_id». En un comentario de proyecto, presupuesto, aviso
            u obra eso vale nulo, así que el aviso llegaba SIN DESTINO y
            en pantalla no se podía ni pulsar. Ahora se escribe la fila
            con todo lo que hace falta para volver, igual que
            «notify_mention» en la base de datos.
          */
          if (id && id !== actor().id
              && db.profiles?.find?.((x) => x.id === id)?.active !== false) {
            db.notifications.unshift({
              id: `noti-${Math.random().toString(36).slice(2, 8)}`,
              user_id: id, kind: 'comentario',
              title: `${actorName()} te ha mencionado${donde ? ` en ${donde}` : ''}`,
              body: texto.slice(0, 160),
              comment_id: fila.id,
              order_id: b2.p_order ?? null,
              report_id: b2.p_report ?? null,
              ficha_id: b2.p_ficha ?? null,
              project_id: b2.p_project ?? null,
              work_id: b2.p_work ?? null,
              read_at: null, is_demo: false, created_at: new Date().toISOString(),
            });
          }
        });
      }
      // UN COMENTARIO SIN MENCIONES avisa a los asignados, y eso aquí NO
      // se imita: este falso Supabase nunca ha modelado ese aviso, y
      // añadirlo ahora cambiaría lo que esperan pruebas que ya pasan.
      //
      // Ese camino está probado contra PostgreSQL de verdad en
      // tests/sql/97_tests_menciones.sql, que comprueba las dos cosas:
      // que un comentario sin menciones sigue avisando a los asignados y
      // que uno CON menciones avisa solo a los mencionados.
      return json(fila);
    }

    // ---------------------------------------------------------------
    // PROVEEDORES
    //
    // Son de ADMINISTRACIÓN: llevan teléfonos y condiciones de compra.
    // Todas estas funciones empiezan comprobando quién llama, igual que
    // las de verdad, para que la prueba compruebe el permiso y no que la
    // pantalla esconda el botón.
    // ---------------------------------------------------------------

    /** «save_supplier»: crea o corrige. No duplica por la forma de escribirlo. */
    if (path === '/rest/v1/rpc/save_supplier') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const b2 = body() ?? {};
      const nombre = String(b2.p_name ?? '').trim();
      if (!nombre) return fail('El proveedor necesita un nombre', '22023');

      const limpio = (v) => {
        const s = String(v ?? '').trim();
        return s === '' ? null : s;
      };
      const clave = normProveedor(nombre);
      const choca = db.suppliers.find((s) => s.name_norm === clave && s.id !== b2.p_id);

      // Si ya está y se estaba CREANDO, se devuelve el que hay: no se
      // duplica y no se le pisan los datos.
      if (choca && !b2.p_id) return json(choca);
      if (choca && b2.p_id) {
        return fail(`Ya existe otro proveedor que se llama igual: ${choca.name}`, '23505');
      }

      const campos = {
        name: nombre, name_norm: clave,
        phone: limpio(b2.p_phone),
        email: limpio(String(b2.p_email ?? '').toLowerCase()),
        notes: limpio(b2.p_notes),
        updated_at: new Date().toISOString(),
      };

      if (b2.p_id) {
        const s = db.suppliers.find((x) => x.id === b2.p_id);
        if (!s) return fail('No se encuentra el proveedor', 'P0002');
        Object.assign(s, campos);
        return json(s);
      }
      const nuevo = {
        id: `pv-${Math.random().toString(36).slice(2, 10)}`,
        ...campos, active: true, is_demo: false, created_by: actor().id,
        created_at: new Date().toISOString(),
      };
      db.suppliers.push(nuevo);
      return json(nuevo);
    }

    /** «set_supplier_active»: de baja o reactivar. NUNCA borra. */
    if (path === '/rest/v1/rpc/set_supplier_active') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const { p_supplier: id, p_active: activo } = body() ?? {};
      const s = db.suppliers.find((x) => x.id === id);
      if (!s) return fail('No se encuentra el proveedor', 'P0002');
      s.active = activo !== false;
      s.updated_at = new Date().toISOString();
      return json(s);
    }

    /**
     * «save_material_suppliers»: los habituales de un material. Se manda
     * la lista completa. Un proveedor que YA era habitual y luego se dio
     * de baja se sigue admitiendo, para no bloquear la lista.
     */
    if (path === '/rest/v1/rpc/save_material_suppliers') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const { p_material_name: nombre, p_suppliers: ids = [] } = body() ?? {};
      const clave = normProveedor(nombre ?? '');
      if (!clave) return fail('Hace falta el nombre del material', '22023');

      const malo = (ids ?? []).some((id) => {
        const s = db.suppliers.find((x) => x.id === id);
        if (!s) return true;
        if (s.active) return false;
        return !db.material_suppliers.some(
          (ms) => ms.supplier_id === id && ms.material_norm === clave);
      });
      if (malo) {
        return fail('Alguno de los proveedores no existe o está desactivado', '22023');
      }

      db.material_suppliers = db.material_suppliers.filter(
        (ms) => ms.material_norm !== clave || ids.includes(ms.supplier_id));
      (ids ?? []).forEach((id) => {
        if (db.material_suppliers.some(
          (ms) => ms.material_norm === clave && ms.supplier_id === id)) return;
        db.material_suppliers.push({
          material_norm: clave, material_name: String(nombre ?? '').trim(),
          supplier_id: id, added_at: new Date().toISOString(), added_by: actor().id,
        });
      });
      return json(db.material_suppliers
        .filter((ms) => ms.material_norm === clave)
        .map((ms) => db.suppliers.find((s) => s.id === ms.supplier_id))
        .filter(Boolean));
    }

    /**
     * «suppliers_for_material»: primero los habituales de ESE material;
     * si no tiene ninguno, los activos más usados. A un trabajador le
     * devuelve la lista vacía, igual que la función de verdad.
     */
    if (path === '/rest/v1/rpc/suppliers_for_material') {
      if (soloAdmin()) return json([]);
      const clave = normProveedor(body()?.p_material_name ?? '');
      const veces = (id) => db.materials.filter((m) => m.supplier_id === id).length;
      const suyos = db.material_suppliers
        .filter((ms) => ms.material_norm === clave)
        .map((ms) => db.suppliers.find((s) => s.id === ms.supplier_id))
        .filter((s) => s && s.active)
        .map((s) => ({ id: s.id, name: s.name, phone: s.phone ?? null,
                       habitual: true, veces: veces(s.id) }));
      if (suyos.length) {
        return json(suyos.sort((a, b) => b.veces - a.veces || a.name.localeCompare(b.name)));
      }
      return json(db.suppliers
        .filter((s) => s.active)
        .map((s) => ({ id: s.id, name: s.name, phone: s.phone ?? null,
                       habitual: false, veces: veces(s.id) }))
        .sort((a, b) => b.veces - a.veces || a.name.localeCompare(b.name)));
    }

    // ---------------- Material, cobros y calendario (fase 5) ----------------
    if (path === '/rest/v1/rpc/suggest_suppliers') {
      const query = norm(body()?.p_query ?? '');
      const cuenta = new Map();
      db.materials.forEach((m) => {
        if (!m.supplier) return;
        if (query && !norm(m.supplier).includes(query)) return;
        cuenta.set(m.supplier, (cuenta.get(m.supplier) ?? 0) + 1);
      });
      return json([...cuenta.entries()]
        .map(([supplier, veces]) => ({ supplier, veces }))
        .sort((a, b) => b.veces - a.veces || a.supplier.localeCompare(b.supplier))
        .slice(0, 8));
    }

    if (path === '/rest/v1/rpc/submit_material_request') {
      const order = db.work_orders.find((o) => o.id === body()?.p_order);
      const texto = (body()?.p_body ?? '').trim();
      if (!texto) return fail('Escribe qué material falta');
      if (!order) return fail('No se encuentra la orden de trabajo', 'P0002');
      const mine = db.work_order_workers.some(
        (w) => w.order_id === order.id && w.worker_id === actor().id,
      );
      if (!mine && actor().role !== 'admin') return fail('Esta orden no está asignada a ti', '42501');

      const request = {
        id: `req-${Math.random().toString(36).slice(2, 8)}`,
        project_id: order.project_id, order_id: order.id, worker_id: actor().id,
        body: texto, status: 'pendiente', reviewed_at: null, reviewed_by: null,
        review_note: null, material_id: null, is_demo: false,
        created_at: new Date().toISOString(),
      };
      db.material_requests.unshift(request);
      people.filter((p) => p.role === 'admin').forEach((adm) => avisar(
        adm.id, 'material_solicitado', 'Falta material',
        `${actorName()} · ${order.code}: ${texto}`, order.id,
      ));
      registrar(`${actorName()} comunicó falta de material en ${order.code}: ${texto}`,
        order.code, 'material_requests');
      return json(request);
    }

    // BLOQUE 5 · pedir material sin esperar a una orden ni a un parte.
    // Entra en la MISMA lista y pasa por la MISMA revisión.
    if (path === '/rest/v1/rpc/submit_material_need') {
      if (!getUser()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const texto = (body()?.p_body ?? '').trim();
      if (!texto) return fail('Escribe qué material falta');
      const proyecto = body()?.p_project ?? null;
      if (proyecto) {
        const pr = db.projects.find((x) => x.id === proyecto);
        if (!pr) return fail('No se encuentra el proyecto', 'P0002');
        if (actor().role !== 'admin' && !assignedProjects(actor()).has(proyecto)) {
          return fail('Este proyecto no está asignado a ti', '42501');
        }
      }
      const peticion = {
        id: `mr-${Math.random().toString(36).slice(2, 8)}`,
        project_id: proyecto, order_id: null, worker_id: actor().id,
        body: texto, status: 'pendiente', reviewed_at: null, reviewed_by: null,
        review_note: null, material_id: null, is_demo: false,
        created_at: new Date().toISOString(),
      };
      db.material_requests.unshift(peticion);
      return json(peticion);
    }

    if (path === '/rest/v1/rpc/accept_material_request') {
      const request = db.material_requests.find((r) => r.id === body()?.p_request);
      const nombre = (body()?.p_name ?? '').trim();
      if (!request) return fail('No se encuentra la comunicación', 'P0002');
      if (request.status !== 'pendiente') return fail('Esta comunicación ya está revisada');
      if (!nombre) return fail('Escribe el nombre del material');

      // La petición puede venir sin proyecto, y ahora puede ACEPTARSE
      // sin proyecto: entonces es material de taller. Si la petición sí
      // trae proyecto, manda el de la petición.
      const destino = request.project_id ?? body()?.p_project ?? null;
      if (destino && !db.projects.some((p) => p.id === destino)) {
        return fail('No se encuentra el proyecto', 'P0002');
      }

      const material = {
        id: `mat-${Math.random().toString(36).slice(2, 8)}`,
        project_id: destino, order_id: request.order_id,
        name: nombre, units: body()?.p_units ?? null, supplier: body()?.p_supplier ?? null,
        ordered_on: body()?.p_ordered_on ?? null, expected_on: body()?.p_expected_on ?? null,
        received: false, notes: body()?.p_notes ?? null, late_notified_on: null,
        origin: 'pedido',
        archived_at: null, is_demo: false,
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      db.materials.push(material);
      request.status = 'aceptada';
      request.reviewed_at = new Date().toISOString();
      request.reviewed_by = actor().id;
      request.material_id = material.id;
      request.project_id = destino;
      avisar(request.worker_id, 'material_solicitado', 'Material anotado',
        `Se ha añadido «${nombre}» al material pendiente.`, request.order_id);
      registrar(`${actorName()} anotó material pendiente: ${nombre}`, null, 'materials');
      return json(material);
    }

    if (path === '/rest/v1/rpc/discard_material_request') {
      const request = db.material_requests.find((r) => r.id === body()?.p_request);
      if (!request) return fail('No se encuentra la comunicación', 'P0002');
      if (request.status !== 'pendiente') return fail('Esta comunicación ya está revisada');
      request.status = 'descartada';
      request.reviewed_at = new Date().toISOString();
      request.reviewed_by = actor().id;
      request.review_note = (body()?.p_note ?? '') || null;
      avisar(request.worker_id, 'material_solicitado', 'Material revisado',
        request.review_note ?? 'Administración ha revisado tu aviso de material.', request.order_id);
      return json(null);
    }

    if (path === '/rest/v1/rpc/notify_late_materials') {
      if (actor().role !== 'admin') return json(0);
      let n = 0;
      db.materials
        .filter((m) => !m.archived_at && !m.received && m.expected_on
          && m.expected_on < today() && m.late_notified_on !== today())
        .forEach((m) => {
          const project = db.projects.find((p) => p.id === m.project_id);
          people.filter((p) => p.role === 'admin').forEach((adm) => {
            db.notifications.unshift({
              id: `noti-${Math.random().toString(36).slice(2, 8)}`,
              user_id: adm.id, kind: 'material_retrasado', title: 'Material retrasado',
              body: `${m.name} · ${project?.code ?? ''} · estaba previsto para el `
                + `${m.expected_on.split('-').reverse().join('/')}`,
              order_id: null, read_at: null, is_demo: false,
              created_at: new Date().toISOString(),
            });
          });
          m.late_notified_on = today();
          n++;
        });
      return json(n);
    }

    if (path === '/rest/v1/rpc/register_payment') {
      const project = db.projects.find((p) => p.id === body()?.p_project);
      const amount = Number(body()?.p_amount ?? 0);
      if (!project) return fail('No se encuentra el proyecto', 'P0002');
      if (!(amount > 0)) return fail('El importe del cobro debe ser mayor que cero');
      const pay = {
        id: `pay-${Math.random().toString(36).slice(2, 8)}`,
        project_id: project.id, amount, paid_on: body()?.p_paid_on ?? today(),
        notes: body()?.p_notes ?? null, is_demo: false, created_at: new Date().toISOString(),
        voided_at: null, voided_by: null, is_advance: false,
      };
      db.payments.push(pay);
      recomputeBilling(project);
      registrar(`${actorName()} apuntó un cobro en ${project.code}`, project.code, 'payments');
      return json(pay);
    }

    /**
     * El anticipo apuntado como el cobro que es.
     *
     * Reproduce la función de verdad, incluidas las dos cosas que no
     * puede hacer: registrarlo dos veces y registrarlo a ciegas cuando
     * nadie ha anotado el importe.
     */
    if (path === '/rest/v1/rpc/register_advance_payment') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const project = db.projects.find((p) => p.id === body()?.p_project);
      if (!project) return fail('No se encuentra el proyecto', 'P0002');

      const pedido = body()?.p_amount;
      let amount;
      if (pedido !== null && pedido !== undefined) {
        amount = Math.round(Number(pedido) * 100) / 100;
        if (!(amount > 0)) return fail('El importe del anticipo tiene que ser mayor que cero.');
      } else {
        amount = Math.round(Number(project.advance_amount ?? 0) * 100) / 100;
        if (!(amount > 0)) {
          return fail('Este proyecto no tiene anticipo anotado. Escribe el importe en el '
                      + 'proyecto, o indícalo al registrar el cobro.');
        }
      }

      if (db.payments.some((p) => p.project_id === project.id && p.is_advance && !p.voided_at)) {
        return fail('El anticipo de este proyecto ya está registrado como cobro.');
      }

      const pay = {
        id: `pay-${Math.random().toString(36).slice(2, 8)}`,
        project_id: project.id, amount, paid_on: body()?.p_paid_on ?? today(),
        notes: body()?.p_notes ?? 'Anticipo / paga y señal',
        is_demo: false, created_at: new Date().toISOString(),
        voided_at: null, voided_by: null, is_advance: true,
      };
      db.payments.push(pay);
      recomputeBilling(project);
      registrar(`${actorName()} apuntó un cobro en ${project.code}`, project.code, 'payments');
      return json(pay);
    }

    if (path === '/rest/v1/rpc/delete_payment') {
      // Anular, no borrar: el cobro se queda a la vista y deja de contar.
      const pay = db.payments.find((p) => p.id === body()?.p_payment && !p.voided_at);
      if (!pay) return fail('Ese cobro no existe o ya estaba anulado.', '22023');
      pay.voided_at = new Date().toISOString();
      pay.voided_by = actor().id;
      const project = db.projects.find((p) => p.id === pay.project_id);
      if (project) recomputeBilling(project);
      registrar(`${actorName()} anuló un cobro de ${pay.amount} €`, null, 'payments');
      return json(null);
    }

    if (path === '/rest/v1/project_billing') {
      // Lee «projects», que es de administración desde el BLOQUE 1: a un
      // trabajador no le llega ni una fila.
      if (soloAdmin()) return json([]);
      const rows = db.projects.map((p) => {
        const cobrado = db.payments.filter((x) => x.project_id === p.id && !x.voided_at)
          .reduce((t, x) => t + Number(x.amount), 0);
        const total = Number(p.budget_amount ?? 0);
        return {
          project_id: p.id, total, cobrado,
          pendiente: Math.max(total - cobrado, 0),
          // Los anulados no cuentan, igual que en la vista de verdad.
          cobros: db.payments.filter((x) => x.project_id === p.id && !x.voided_at).length,
          // Lo cobrado como anticipo sale de los MISMOS cobros, con un
          // filtro más: es una parte de «cobrado», nunca un añadido.
          anticipo: Number(p.advance_amount ?? 0),
          anticipo_cobrado: db.payments
            .filter((x) => x.project_id === p.id && !x.voided_at && x.is_advance)
            .reduce((t, x) => t + Number(x.amount), 0),
        };
      });
      return json(applyFilters(rows, url));
    }

    if (path === '/rest/v1/project_materials') {
      const rows = db.projects.map((p) => {
        const list = db.materials.filter((m) => m.project_id === p.id && !m.archived_at);
        return {
          project_id: p.id, total: list.length,
          pendientes: list.filter((m) => !m.received).length,
          retrasados: list.filter((m) => !m.received && m.expected_on && m.expected_on < today()).length,
          // MEJORA 3 · Lo cargado y lo que ya se puede cargar.
          preparados: list.filter((m) => m.prepared).length,
          por_preparar: list.filter((m) => !m.prepared && sePuedePreparar(m)).length,
        };
      });
      return json(applyFilters(rows, url));
    }


    /**
     * BLOQUE 4 · las cuentas de una obra, igual que la vista
     * «work_summary»: proyectos + extras = total estimado.
     */
    const cuentasDeObra = (w) => {
      const proyectos = db.projects.filter((x) => x.work_id === w.id);
      const suma = (f) => proyectos.reduce((t, x) => t + Number(f(x) ?? 0), 0);
      const totalProyectos = suma((x) => x.budget_amount);
      const extrasDeLaObra = (db.work_extras ?? []).filter((x) => x.work_id === w.id);
      const extras = extrasDeLaObra.reduce((t, x) => t + Number(x.amount ?? 0), 0);
      // FASE 3.4 · solo los extras MARCADOS como facturados cuentan.
      const extrasFacturados = extrasDeLaObra
        .filter((x) => x.invoiced)
        .reduce((t, x) => t + Number(x.amount ?? 0), 0);
      const facturado = suma((x) => x.invoiced_amount) + extrasFacturados;
      const cobrado = db.payments
        .filter((pg) => !pg.voided_at && proyectos.some((x) => x.id === pg.project_id))
        .reduce((t, pg) => t + Number(pg.amount ?? 0), 0);
      const fechas = (campos) => proyectos
        .flatMap((x) => campos.map((c) => x[c])).filter(Boolean).sort();
      const desde = fechas(['fab_start', 'mont_start'])[0] ?? null;
      const hastaLista = fechas(['fab_end', 'mont_end']);
      return {
        work_id: w.id, code: w.code, name: w.name,
        proyectos: proyectos.length,
        proyectos_activos: proyectos.filter((x) => x.phase !== 'finalizado' && !x.archived_at).length,
        proyectos_finalizados: proyectos.filter((x) => x.phase === 'finalizado').length,
        total_proyectos: totalProyectos,
        extras,
        total_estimado: totalProyectos + extras,
        facturado,
        pendiente_facturar: totalProyectos + extras - facturado,
        cobrado,
        material_pendiente: db.materials.filter((m) => !m.received && !m.archived_at
          && proyectos.some((x) => x.id === m.project_id)).length,
        extras_facturados: extrasFacturados,
        extras_pendientes: extras - extrasFacturados,
        // FASE 1.3 · Lo que la obra tenga escrito manda; si no, sus
        // proyectos. Es el mismo «coalesce» que hace la vista de verdad.
        desde: w.cal_start ?? desde,
        hasta: w.cal_end ?? (hastaLista[hastaLista.length - 1] ?? null),
      };
    };

    // FASE 3.2 · «client_overview»: el cliente con su actividad y sus
    // cuatro magnitudes. Mismas definiciones que la vista de verdad.
    if (path === '/rest/v1/client_overview') {
      const user = getUser();
      // Solo administración: la vista filtra ella misma.
      if (user && user.role !== 'admin') return json(applyFilters([], url));

      const rows = (db.clients ?? []).map((c) => {
        const fichas = db.fichas.filter((f) => f.client_id === c.id);
        const viva = (f) => !f.archived_at;
        const proyectos = db.projects.filter((p) => p.client_id === c.id && !p.archived_at);
        const sum = (lista, f) => lista.reduce((t, x) => t + Number(f(x) ?? 0), 0);

        const obras = (db.works ?? []).filter((w) => w.client_id === c.id && !w.archived_at);
        const extras = (db.work_extras ?? []).filter((x) => obras.some((w) => w.id === x.work_id));

        const presupuestado = sum(proyectos, (p) => p.budget_amount) + sum(extras, (x) => x.amount);
        const facturado = sum(proyectos, (p) => p.invoiced_amount)
          + sum(extras.filter((x) => x.invoiced), (x) => x.amount);
        const cobrado = db.payments
          .filter((pg) => !pg.voided_at && proyectos.some((p) => p.id === pg.project_id))
          .reduce((t, pg) => t + Number(pg.amount ?? 0), 0);

        return {
          ...c,
          budgets: fichas.filter((f) => f.type === 'presupuesto' && viva(f)).length,
          visits: fichas.filter((f) => f.type === 'visita' && viva(f)).length,
          notices: fichas.filter((f) => f.type === 'aviso' && viva(f)).length,
          open_notices: fichas.filter((f) => f.type === 'aviso' && viva(f)
            && !['realizado', 'cerrado'].includes(f.status)).length,
          last_activity: fichas.map((f) => f.created_at).sort().pop() ?? null,
          presupuestado,
          facturado,
          cobrado,
          pendiente_facturar: presupuestado - facturado,
          pendiente_cobrar: facturado - cobrado,
          proyectos: proyectos.length,
          proyectos_activos: proyectos.filter((p) => p.phase !== 'finalizado').length,
        };
      });
      return json(applyFilters(rows, url));
    }

    // FASE 3.5 · «work_documents»: los archivos de la obra Y los de sus
    // proyectos, sin duplicar ninguno, con el proyecto de origen.
    if (path === '/rest/v1/work_documents') {
      const user = getUser();
      if (user && user.role !== 'admin') return json(applyFilters([], url));

      const rows = [];
      (db.works ?? []).forEach((w) => {
        const suyos = db.documents.filter((d) => d.work_id === w.id);
        const deProyectos = db.documents.filter((d) => d.project_id
          && db.projects.some((p) => p.id === d.project_id && p.work_id === w.id));
        [...suyos, ...deProyectos].forEach((d) => {
          const pr = db.projects.find((p) => p.id === d.project_id) ?? null;
          const quien = people.find((x) => x.id === d.uploaded_by) ?? null;
          rows.push({
            id: d.id, work_id: w.id, project_id: d.project_id ?? null,
            origen_code: pr?.code ?? null, origen_name: pr?.name ?? null,
            bucket: d.bucket, storage_path: d.storage_path, file_name: d.file_name,
            mime_type: d.mime_type, size_bytes: d.size_bytes, category: d.category,
            scope: d.scope, uploaded_by: d.uploaded_by ?? null,
            uploader_name: quien?.full_name ?? null,
            deleted_at: d.deleted_at ?? null, created_at: d.created_at,
          });
        });
      });
      return json(applyFilters(rows, url));
    }

    if (path === '/rest/v1/work_summary') {
      const rows = visible('works', db.works ?? []).map(cuentasDeObra);
      return json(applyFilters(rows, url));
    }

    /**
     * MEJORA 1 y 2 · «related_documents»: los archivos que un proyecto o
     * una ficha VE sin ser suyos.
     *
     * Las cuatro maneras de entrar, igual que en la vista de la base de
     * datos (archivos 57 y 58):
     *
     *   · el proyecto ve los del presupuesto del que nació;
     *   · el proyecto ve los de las visitas vinculadas a él;
     *   · el proyecto ve los de las visitas vinculadas a su presupuesto;
     *   · el presupuesto o el aviso ven los de sus visitas vinculadas.
     *
     * Solo administración, porque en la base de datos las políticas de
     * «fichas» y «projects» son «is_admin()» y la vista se ejecuta con
     * los permisos de quien pregunta: a un trabajador le sale vacía.
     */
    /*
     * GESTIONES INTERNAS · el tablero.
     *
     * «internal_board» es una vista: la tarjeta con el nombre de su
     * lista, el progreso de su checklist y los datos de su evento. Aquí
     * se calcula a mano, igual que hace la vista de verdad.
     *
     * Y lo primero, lo que de verdad importa: si quien pregunta no es
     * administración, no hay nada que enseñar. Es lo que hacen las
     * políticas de las tres tablas en la base de datos.
     */
    if (path === '/rest/v1/internal_board') {
      const user = getUser();
      if (user && user.role !== 'admin') return json(applyFilters([], url));

      const filas = db.internal_tasks.map((t) => {
        const lista = db.internal_lists.find((l) => l.id === t.list_id);
        const nota = db.calendar_notes.find((n) => n.id === t.calendar_note_id) ?? null;
        const items = db.internal_task_items.filter((i) => i.task_id === t.id);
        return {
          ...t,
          list_name: lista?.name ?? '',
          list_position: lista?.position ?? 0,
          event_day: nota?.day ?? null,
          event_title: nota?.title ?? null,
          checklist_total: items.length,
          checklist_hechos: items.filter((i) => i.done).length,
          // PACK 2 · MEJORA 5 · cuántos archivos lleva adjuntos.
          adjuntos: (db.documents ?? []).filter(
            (d) => d.internal_task_id === t.id && !d.deleted_at).length,
        };
      });

      let out = applyFilters(filas, url);
      const order = url.searchParams.get('order');
      if (order) {
        const keys = order.split(',').map((p) => {
          const [col, dir] = p.split('.');
          return { col, sign: dir === 'desc' ? -1 : 1 };
        });
        out = [...out].sort((a, b) => {
          for (const { col, sign } of keys) {
            const x = a[col] ?? '';
            const y = b[col] ?? '';
            const diff = (typeof x === 'number' && typeof y === 'number'
              ? x - y : String(x).localeCompare(String(y))) * sign;
            if (diff) return diff;
          }
          return 0;
        });
      }
      return json(out);
    }

    if (path === '/rest/v1/related_documents') {
      const user = getUser();
      if (user && user.role !== 'admin') return json(applyFilters([], url));

      const vivos = (fichaId) => db.documents.filter(
        (d) => d.ficha_id === fichaId && !d.deleted_at,
      );
      const fecha = (f) => f.scheduled_date ?? (f.created_at ?? '').slice(0, 10) ?? null;
      const fila = (paraTipo, paraId, origen, origenTipo, d) => {
        const quien = people.find((x) => x.id === d.uploaded_by) ?? null;
        return {
          para_tipo: paraTipo, para_id: paraId,
          origen_tipo: origenTipo, origen_id: origen.id, origen_code: origen.code,
          origen_fecha: fecha(origen),
          id: d.id, bucket: d.bucket, storage_path: d.storage_path,
          file_name: d.file_name, mime_type: d.mime_type, size_bytes: d.size_bytes,
          category: d.category, scope: d.scope, uploaded_by: d.uploaded_by ?? null,
          uploader_name: quien?.full_name ?? null, created_at: d.created_at,
        };
      };
      const visitas = db.fichas.filter((f) => f.type === 'visita');
      const rows = [];

      db.projects.forEach((p) => {
        const pres = db.fichas.find((f) => f.id === p.source_ficha_id);
        if (pres) {
          vivos(pres.id).forEach((d) => rows.push(fila('proyecto', p.id, pres, 'presupuesto', d)));
        }
        visitas.filter((v) => v.linked_project_id === p.id).forEach((v) => {
          vivos(v.id).forEach((d) => rows.push(fila('proyecto', p.id, v, 'visita', d)));
        });
        if (p.source_ficha_id) {
          visitas.filter((v) => v.linked_ficha_id === p.source_ficha_id).forEach((v) => {
            vivos(v.id).forEach((d) => rows.push(fila('proyecto', p.id, v, 'visita', d)));
          });
        }
      });

      db.fichas.filter((f) => f.type !== 'visita').forEach((o) => {
        const tipo = o.type === 'aviso' ? 'aviso' : 'presupuesto';
        visitas.filter((v) => v.linked_ficha_id === o.id).forEach((v) => {
          vivos(v.id).forEach((d) => rows.push(fila(tipo, o.id, v, 'visita', d)));
        });
      });

      // MEJORA 6 · Lo que mandó el cliente por correo, visto desde la
      // ficha que salió de la solicitud y desde el proyecto que sale de
      // esa ficha. Igual que las ramas 5 y 6 de la vista.
      const delCorreo = (solicitud) => db.documents.filter(
        (d) => d.mail_request_id === solicitud.id && !d.deleted_at,
      );
      const filaCorreo = (paraTipo, paraId, solicitud, d) => {
        const quien = people.find((x) => x.id === d.uploaded_by) ?? null;
        return {
          para_tipo: paraTipo, para_id: paraId,
          origen_tipo: 'correo', origen_id: solicitud.id, origen_code: solicitud.code,
          origen_fecha: (solicitud.received_at ?? '').slice(0, 10) || null,
          id: d.id, bucket: d.bucket, storage_path: d.storage_path,
          file_name: d.file_name, mime_type: d.mime_type, size_bytes: d.size_bytes,
          category: d.category, scope: d.scope, uploaded_by: d.uploaded_by ?? null,
          uploader_name: quien?.full_name ?? null, created_at: d.created_at,
        };
      };
      (db.mail_requests ?? []).forEach((sol) => {
        if (sol.target_ficha_id) {
          const o = db.fichas.find((f) => f.id === sol.target_ficha_id);
          if (o) {
            const tipo = o.type === 'aviso' ? 'aviso' : 'presupuesto';
            delCorreo(sol).forEach((d) => rows.push(filaCorreo(tipo, o.id, sol, d)));
          }
        }
        db.projects.forEach((pr) => {
          const directa = sol.target_project_id === pr.id;
          const porFicha = Boolean(sol.target_ficha_id)
            && sol.target_ficha_id === pr.source_ficha_id;
          if (directa || porFicha) {
            delCorreo(sol).forEach((d) => rows.push(filaCorreo('proyecto', pr.id, sol, d)));
          }
        });
      });

      /*
       * PACK 2 · MEJORA 3 · las fotos de un PARTE, vistas desde el
       * proyecto o el aviso sobre el que se hizo. Las ramas 7 y 8 de la
       * vista.
       *
       * Un parte sin proyecto ni aviso no entra por ningún lado: no hay
       * con qué emparejarlo, y eso es lo correcto.
       */
      const delParte = (parte) => db.documents.filter(
        (d) => d.report_id === parte.id && !d.deleted_at,
      );
      const filaParte = (paraTipo, paraId, parte, d) => {
        const quien = people.find((x) => x.id === d.uploaded_by) ?? null;
        return {
          para_tipo: paraTipo, para_id: paraId,
          origen_tipo: 'parte', origen_id: parte.id, origen_code: parte.code,
          origen_fecha: parte.work_date ?? null,
          id: d.id, bucket: d.bucket, storage_path: d.storage_path,
          file_name: d.file_name, mime_type: d.mime_type, size_bytes: d.size_bytes,
          category: d.category, scope: d.scope, uploaded_by: d.uploaded_by ?? null,
          uploader_name: quien?.full_name ?? null, created_at: d.created_at,
        };
      };
      (db.work_reports ?? []).forEach((parte) => {
        if (parte.project_id && db.projects.some((p) => p.id === parte.project_id)) {
          delParte(parte).forEach((d) => rows.push(
            filaParte('proyecto', parte.project_id, parte, d)));
        }
        if (parte.ficha_id) {
          const o = db.fichas.find((f) => f.id === parte.ficha_id);
          if (o) {
            const tipo = o.type === 'aviso' ? 'aviso' : 'presupuesto';
            delParte(parte).forEach((d) => rows.push(filaParte(tipo, o.id, parte, d)));
          }
        }
      });

      return json(applyFilters(rows, url));
    }

    /**
     * MEJORA 2 · «linked_visits»: las visitas técnicas que se ven desde
     * un presupuesto, un aviso o un proyecto. «heredada» marca las que
     * cuelgan del presupuesto del que nació el proyecto.
     */
    if (path === '/rest/v1/linked_visits') {
      const user = getUser();
      if (user && user.role !== 'admin') return json(applyFilters([], url));

      const fila = (paraTipo, paraId, heredada, v) => {
        const quien = people.find((x) => x.id === v.assigned_to) ?? null;
        return {
          para_tipo: paraTipo, para_id: paraId, heredada,
          id: v.id, code: v.code, status: v.status, title: v.title ?? null,
          scheduled_date: v.scheduled_date ?? null, scheduled_time: v.scheduled_time ?? null,
          assigned_to: v.assigned_to ?? null, assigned_name: quien?.full_name ?? null,
          created_at: v.created_at,
          archivos: db.documents.filter((d) => d.ficha_id === v.id && !d.deleted_at).length,
        };
      };
      const rows = [];
      db.fichas.filter((f) => f.type === 'visita').forEach((v) => {
        if (v.linked_ficha_id) {
          // El tipo sale de la ficha de destino: una visita se vincula a
          // un presupuesto o a un aviso.
          const o = db.fichas.find((f) => f.id === v.linked_ficha_id);
          if (o) rows.push(fila(o.type === 'aviso' ? 'aviso' : 'presupuesto', o.id, false, v));
        }
        if (v.linked_project_id) rows.push(fila('proyecto', v.linked_project_id, false, v));
        if (v.linked_ficha_id) {
          db.projects.filter((p) => p.source_ficha_id === v.linked_ficha_id)
            .forEach((p) => rows.push(fila('proyecto', p.id, true, v)));
        }
      });
      return json(applyFilters(rows, url));
    }

    /**
     * «v_calendar_spans»: lo mismo que «v_calendar», pero una fila por
     * TRAMO, con «starts» y «ends», en lugar de una por día.
     *
     * Se construye de lo mismo y con los mismos permisos, para que la
     * prueba del navegador compruebe lo que hace la base de datos y no
     * lo que la pantalla quiera pintar.
     */
    if (path === '/rest/v1/v_calendar_spans') {
      adoptarTodo();
      const user = getUser();
      const esAdmin = !user || user.role === 'admin';
      const rows = [];

      const proyectosVisibles = esAdmin
        ? db.projects.filter((x) => !x.archived_at)
        : db.projects.filter((x) => !x.archived_at && assignedProjects(user).has(x.id));

      proyectosVisibles.forEach((p) => {
        const c = db.clients.find((x) => x.id === p.client_id);
        /*
          PACK 5 · MEJORA 1 · UNA FILA POR TRAMO, no una por fase, y con
          EL IDENTIFICADOR DEL TRAMO en «id».
          Antes salía «id: p.id» —el proyecto—, porque una fase tenía un
          solo periodo. Con varios, la pantalla necesita poder arrastrar,
          abrir y borrar uno sin tocar los otros, y para eso tiene que
          poder distinguirlos.
        */
        db.project_spans
          .filter((s) => s.project_id === p.id)
          .sort((a2, b2) => a2.starts.localeCompare(b2.starts))
          .forEach((s) => {
          const fase = s.phase;
          const desde = s.starts;
          const hasta = s.ends;
          const aMano = s.manual;
          rows.push({
            kind: fase, id: s.id, code: p.code, title: p.name, detail: s.note ?? null,
            starts: desde, ends: hasta ?? desde,
            status: aMano ? 'Colocado a mano' : 'Planificado',
            project_id: p.id, project_code: p.code, client_name: c?.name ?? null,
            assigned: [
              ...new Set([
                ...db.project_workers.filter((pw) => pw.project_id === p.id).map((pw) => pw.worker_id),
                ...db.work_orders.filter((o) => o.project_id === p.id && !o.archived_at
                    && o.type === fase)
                  .flatMap((o) => db.work_order_workers.filter((w) => w.order_id === o.id)
                    .map((w) => w.worker_id)),
              ]),
            ],
            movable: true,
          });
        });
      });

      visible('materials', db.materials)
        .filter((m) => !m.archived_at && m.expected_on).forEach((m) => {
          const p = db.projects.find((x) => x.id === m.project_id);
          const c = p ? db.clients.find((x) => x.id === p.client_id) : null;
          rows.push({
            kind: 'material', id: m.id, code: null, title: m.name, detail: m.notes,
            starts: m.expected_on, ends: m.expected_on,
            status: m.received ? 'Recibido' : 'Pendiente',
            project_id: m.project_id, project_code: p?.code ?? null,
            client_name: c?.name ?? null, assigned: [], movable: false,
          });
        });

      const fichasVisibles = esAdmin
        ? db.fichas
        : db.fichas.filter((f) => assignedFichas(user).has(f.id));
      fichasVisibles
        .filter((f) => !f.archived_at && f.scheduled_date && ['visita', 'aviso'].includes(f.type))
        .forEach((f) => {
          const c = db.clients.find((x) => x.id === f.client_id);
          rows.push({
            kind: f.type, id: f.id, code: f.code,
            title: f.title ?? (f.description ?? '').slice(0, 60), detail: f.address,
            starts: f.scheduled_date, ends: f.scheduled_date,
            status: FICHA_STATUS_ES[f.status] ?? f.status,
            project_id: null, project_code: null, client_name: c?.name ?? null,
            assigned: f.assigned_to ? [f.assigned_to] : [], movable: false,
          });
        });

      (db.calendar_notes ?? []).forEach((n) => {
        const p = db.projects.find((x) => x.id === n.project_id);
        rows.push({
          kind: 'otro', id: n.id, code: null, title: n.title, detail: n.detail,
          // PACK 5 · MEJORA 2 · UNA fila del primer día al último. Sin
          // «end_day» coinciden, igual que antes.
          starts: n.day, ends: n.end_day ?? n.day,
          status: 'Evento', project_id: n.project_id ?? null,
          project_code: p?.code ?? null, client_name: null, assigned: [], movable: true,
        });
      });

      visible('works', (db.works ?? []).filter((w) => !w.archived_at)).forEach((w) => {
        const c = cuentasDeObra(w);
        if (!c.desde || !c.hasta) return;
        const cliente = db.clients.find((x) => x.id === w.client_id);
        rows.push({
          kind: 'obra', id: w.id, code: w.code, title: w.name,
          detail: `${c.proyectos} proyecto(s)`, starts: c.desde, ends: c.hasta, status: 'Obra',
          project_id: null, project_code: w.code,
          client_name: cliente?.name ?? null, assigned: [], movable: false,
        });
      });

      return json(applyFilters(rows, url));
    }

    if (path === '/rest/v1/v_calendar') {
      const user = getUser();
      const esAdmin = !user || user.role === 'admin';
      const mine = user && !esAdmin ? myOrderIds(user) : null;
      const rows = [];

      // BLOQUE 3: «fabricación» y «montaje» son ya la PLANIFICACIÓN del
      // proyecto, con duración. Cada tramo se despliega en una fila por
      // día laborable, igual que hace la vista de verdad.
      visible('projects', db.projects.filter((x) => !x.archived_at)).forEach(() => {});
      const proyectosVisibles = esAdmin
        ? db.projects.filter((x) => !x.archived_at)
        : db.projects.filter((x) => !x.archived_at && assignedProjects(user).has(x.id));

      proyectosVisibles.forEach((p) => {
        const c = db.clients.find((x) => x.id === p.client_id);
        [['fabricacion', p.fab_start, p.fab_end, p.fab_manual],
         ['montaje', p.mont_start, p.mont_end, p.mont_manual]].forEach(([fase, desde, hasta, aMano]) => {
          if (!desde) return;
          const dias = diasDelTramo(desde, hasta ?? desde, Boolean(aMano));
          dias.forEach((day, i) => {
            rows.push({
              kind: fase, id: p.id, code: p.code, title: p.name,
              detail: dias.length > 1 ? `Día ${i + 1} de ${dias.length}` : null,
              date: day, status: aMano ? 'Colocado a mano' : 'Planificado',
              project_id: p.id, project_code: p.code, client_name: c?.name ?? null,
              assigned: [
                ...new Set([
                  ...db.project_workers.filter((pw) => pw.project_id === p.id).map((pw) => pw.worker_id),
                  ...db.work_orders.filter((o) => o.project_id === p.id && !o.archived_at
                      && o.type === fase)
                    .flatMap((o) => db.work_order_workers.filter((w) => w.order_id === o.id)
                      .map((w) => w.worker_id)),
                ]),
              ],
              movable: true,
            });
          });
        });
      });

      visible('materials', db.materials)
        .filter((m) => !m.archived_at && m.expected_on).forEach((m) => {
          const p = db.projects.find((x) => x.id === m.project_id);
          const c = p ? db.clients.find((x) => x.id === p.client_id) : null;
          rows.push({
            kind: 'material', id: m.id, code: null, title: m.name, detail: m.notes,
            date: m.expected_on, status: m.received ? 'Recibido' : 'Pendiente',
            project_id: m.project_id, project_code: p?.code ?? null, client_name: c?.name ?? null,
            assigned: [], movable: false,
          });
        });

      // BLOQUE 5: por «worker_fichas», no por la tabla: así el trabajador
      // sigue viendo sus visitas y sus avisos, pero no el importe.
      const fichasVisibles = esAdmin
        ? db.fichas
        : db.fichas.filter((f) => assignedFichas(user).has(f.id));
      fichasVisibles
        .filter((f) => !f.archived_at && f.scheduled_date && ['visita', 'aviso'].includes(f.type))
        .forEach((f) => {
          const c = db.clients.find((x) => x.id === f.client_id);
          rows.push({
            kind: f.type, id: f.id, code: f.code,
            title: f.title ?? (f.description ?? '').slice(0, 60), detail: f.address,
            date: f.scheduled_date, status: FICHA_STATUS_ES[f.status] ?? f.status,
            project_id: null, project_code: null, client_name: c?.name ?? null,
            assigned: f.assigned_to ? [f.assigned_to] : [], movable: false,
          });
        });

      (db.calendar_notes ?? []).forEach((n) => {
        const p = db.projects.find((x) => x.id === n.project_id);
        rows.push({
          kind: 'otro', id: n.id, code: null, title: n.title, detail: n.detail,
          date: n.day, status: 'Evento', project_id: n.project_id ?? null,
          project_code: p?.code ?? null, client_name: null, assigned: [], movable: true,
        });
      });

      // BLOQUE 4: la obra es un elemento más del calendario. No tiene
      // fechas propias: van de la primera a la última de sus proyectos.
      // Solo administración: «works» no se le devuelve al trabajador.
      visible('works', (db.works ?? []).filter((w) => !w.archived_at)).forEach((w) => {
        const c = cuentasDeObra(w);
        if (!c.desde || !c.hasta) return;
        const cliente = db.clients.find((x) => x.id === w.client_id);
        let d = c.desde;
        for (let i = 0; i < 400 && d <= c.hasta; i++) {
          if (esLaborable(d)) {
            rows.push({
              kind: 'obra', id: w.id, code: w.code, title: w.name,
              detail: `${c.proyectos} proyecto(s)`, date: d, status: 'Obra',
              project_id: null, project_code: w.code,
              client_name: cliente?.name ?? null, assigned: [], movable: false,
            });
          }
          d = sumarDias(d, 1);
        }
      });

      if (mine) { /* ya filtrado por visible() */ }
      return json(applyFilters(rows, url));
    }

    // ------------- BLOQUE 1 · proyectos, equipo y partes -------------

    /**
     * «worker_projects»: el proyecto tal como lo ve el trabajador.
     * Se construye a propósito SIN las columnas de dinero, igual que la
     * vista de verdad: así la prueba comprueba lo mismo que la base de
     * datos, y no que la pantalla lo esconda.
     */
    /**
     * «worker_fichas»: la visita o el aviso tal como los ve un
     * trabajador. Se construye a propósito SIN «amount», igual que la
     * vista de verdad.
     */
    if (path === '/rest/v1/worker_fichas') {
      const user = getUser() ?? ADMIN;
      // Los DOS caminos: responsable o equipo del aviso.
      const suyas = user.role === 'admin'
        ? db.fichas
        : db.fichas.filter((f) => assignedFichas(user).has(f.id));
      const rows = suyas.map((f) => ({
        id: f.id, code: f.code, type: f.type, status: f.status,
        title: f.title ?? null, description: f.description ?? null,
        address: f.address ?? null, phone: f.phone ?? null,
        email: f.email ?? null, hours: f.hours ?? null,
        scheduled_date: f.scheduled_date ?? null, scheduled_time: f.scheduled_time ?? null,
        assigned_to: f.assigned_to ?? null, client_id: f.client_id ?? null,
        client_name: db.clients.find((c) => c.id === f.client_id)?.name ?? null,
        archived_at: f.archived_at ?? null,
        created_at: f.created_at ?? null, updated_at: f.updated_at ?? null,
      }));
      return json(applyOrder(applyFilters(rows, url), url));
    }

    /**
     * «project_product_list»: las piezas de un proyecto CON RESPALDO.
     *
     * Si el proyecto no tiene ninguna guardada devuelve una construida
     * con sus columnas de siempre y marcada «heredado», exactamente como
     * la vista de verdad. Es lo que hace que un proyecto antiguo no
     * aparezca en blanco.
     */
    if (path === '/rest/v1/project_product_list'
        || path === '/rest/v1/worker_project_products') {
      const user = getUser() ?? ADMIN;
      const visibles = user.role === 'admin'
        ? new Set(db.projects.map((x) => x.id))
        : assignedProjects(user);
      const rows = [];
      for (const pr of db.projects) {
        if (!visibles.has(pr.id)) continue;
        const propios = db.project_products
          .filter((x) => x.project_id === pr.id)
          .sort((a, b) => a.posicion - b.posicion);
        if (propios.length) {
          propios.forEach((x) => rows.push({
            id: x.id, project_id: x.project_id, posicion: x.posicion,
            name: x.name ?? null, description: x.description ?? null,
            measures: x.measures ?? null, finish: x.finish ?? null,
            heredado: false,
          }));
        } else {
          rows.push({
            id: null, project_id: pr.id, posicion: 1,
            name: pr.name ?? null, description: pr.description ?? null,
            measures: pr.measures ?? null, finish: pr.finish ?? null,
            heredado: true,
          });
        }
      }
      return json(applyOrder(applyFilters(rows, url), url));
    }

    if (path === '/rest/v1/worker_projects') {
      const user = getUser() ?? ADMIN;
      const ids = user.role === 'admin'
        ? new Set(db.projects.map((x) => x.id))
        : assignedProjects(user);
      const rows = db.projects.filter((x) => ids.has(x.id)).map((x) => ({
        id: x.id, code: x.code, name: x.name, description: x.description ?? null,
        measures: x.measures ?? null, finish: x.finish ?? null, location: x.location ?? null,
        address: x.address ?? null, observations: x.observations ?? null,
        phase: x.phase, no_assembly: Boolean(x.no_assembly),
        budget_hours_fab: Number(x.budget_hours_fab ?? 0),
        budget_hours_mont: Number(x.budget_hours_mont ?? 0),
        client_id: x.client_id ?? null,
        client_name: db.clients.find((c) => c.id === x.client_id)?.name ?? null,
        archived_at: x.archived_at ?? null, finished_at: x.finished_at ?? null,
        created_at: x.created_at ?? null, updated_at: x.updated_at ?? null,
        // BLOQUE 5: las fechas planificadas. Son fechas, no dinero.
        fab_start: x.fab_start ?? null, fab_end: x.fab_end ?? null,
        mont_start: x.mont_start ?? null, mont_end: x.mont_end ?? null,
        fab_workers: x.fab_workers ?? 2, mont_workers: x.mont_workers ?? 2,
        proximo: [x.fab_start, x.mont_start].filter(Boolean).sort()[0] ?? null,
        // PACK 5 · cuántos periodos tiene cada fase: más de uno quiere
        // decir que entre la primera fecha y la última hay un hueco.
        fab_spans: db.project_spans.filter(
          (s) => s.project_id === x.id && s.phase === 'fabricacion').length,
        mont_spans: db.project_spans.filter(
          (s) => s.project_id === x.id && s.phase === 'montaje').length,
      }));
      return json(applyOrder(applyFilters(rows, url), url));
    }

    /**
     * «report_team»: quién estuvo en el trabajo de un parte y cuántas
     * horas puso cada uno. El AUTOR va marcado y sus horas son las del
     * parte: no están en la tabla de acompañantes.
     */
    if (path === '/rest/v1/report_team') {
      const user = getUser() ?? ADMIN;
      const puede = (rid) => user.role === 'admin' || canReadReport(user, rid);
      const autores = db.work_reports.filter((r) => puede(r.id)).map((r) => ({
        report_id: r.id, worker_id: r.worker_id,
        full_name: people.find((x) => x.id === r.worker_id)?.full_name ?? '',
        hours: r.hours, es_autor: true, added_at: r.created_at,
      }));
      const demas = (db.work_report_workers ?? [])
        .filter((w) => puede(w.report_id)).map((w) => ({
          report_id: w.report_id, worker_id: w.worker_id,
          full_name: people.find((x) => x.id === w.worker_id)?.full_name ?? '',
          hours: w.hours, es_autor: false, added_at: w.added_at,
        }));
      return json(applyOrder(applyFilters([...autores, ...demas], url), url));
    }

    /**
     * «worker_avisos»: el AVISO DE CLIENTE tal como lo ve su trabajador.
     * Se construye a propósito SIN «amount», igual que la vista de
     * verdad: el dinero del aviso es de administración.
     */
    if (path === '/rest/v1/worker_avisos') {
      const user = getUser() ?? ADMIN;
      const suyos = db.fichas.filter((f) => f.type === 'aviso' && !f.archived_at
        && (user.role === 'admin' || assignedFichas(user).has(f.id)));
      const rows = suyos.map((f) => ({
        id: f.id, code: f.code, status: f.status,
        title: f.title ?? null, description: f.description ?? null,
        address: f.address ?? null, phone: f.phone ?? null,
        scheduled_date: f.scheduled_date ?? null, scheduled_time: f.scheduled_time ?? null,
        client_id: f.client_id ?? null,
        client_name: db.clients.find((c) => c.id === f.client_id)?.name ?? null,
        assigned_to: f.assigned_to ?? null,
        mis_partes: db.work_reports
          .filter((r) => r.ficha_id === f.id && r.worker_id === user.id).length,
        created_at: f.created_at ?? null, updated_at: f.updated_at ?? null,
      }));
      return json(applyOrder(applyFilters(rows, url), url));
    }

    /** «ficha_team»: el responsable del aviso y su equipo. Sin teléfono. */
    if (path === '/rest/v1/ficha_team') {
      const user = getUser() ?? ADMIN;
      const puede = (fichaId) => user.role === 'admin' || assignedFichas(user).has(fichaId);
      const equipo = (db.ficha_workers ?? [])
        .filter((fw) => puede(fw.ficha_id))
        .map((fw) => {
          const persona = people.find((x) => x.id === fw.worker_id);
          return {
            ficha_id: fw.ficha_id, worker_id: fw.worker_id,
            full_name: persona?.full_name ?? '', role: persona?.role ?? 'worker',
            assigned_at: fw.assigned_at, es_responsable: false,
          };
        });
      const jefes = db.fichas
        .filter((f) => f.assigned_to && puede(f.id))
        .map((f) => {
          const persona = people.find((x) => x.id === f.assigned_to);
          return {
            ficha_id: f.id, worker_id: f.assigned_to,
            full_name: persona?.full_name ?? '', role: persona?.role ?? 'worker',
            assigned_at: f.updated_at ?? null, es_responsable: true,
          };
        });
      return json(applyOrder(applyFilters([...equipo, ...jefes], url), url));
    }

    if (path === '/rest/v1/project_team') {
      const user = getUser() ?? ADMIN;
      const ids = user.role === 'admin'
        ? new Set(db.projects.map((x) => x.id))
        : assignedProjects(user);
      const rows = db.project_workers
        .filter((pw) => ids.has(pw.project_id))
        .map((pw) => {
          const persona = people.find((x) => x.id === pw.worker_id);
          return {
            project_id: pw.project_id, worker_id: pw.worker_id,
            full_name: persona?.full_name ?? '', role: persona?.role ?? 'worker',
          };
        });
      return json(applyFilters(rows, url));
    }

    /**
     * Horas PREVISTAS contra REALIZADAS.
     *
     * Las previstas las pone administración y no las toca nadie más.
     * Las realizadas salen de «horasTrabajadas», que es la misma fuente
     * del panel e incluye a los acompañantes de un parte compartido.
     */
    if (path === '/rest/v1/project_hours') {
      const reales = horasTrabajadas();
      const rows = db.projects.map((x) => {
        const suma = (tipo) => reales
          .filter((h) => h.project_id === x.id && h.work_type === tipo)
          .reduce((n, h) => n + h.hours, 0);
        const fab = suma('fabricacion');
        const mont = suma('montaje');
        return {
          project_id: x.id,
          previstas_fab: Number(x.budget_hours_fab ?? 0),
          previstas_mont: Number(x.budget_hours_mont ?? 0),
          previstas_total: Number(x.budget_hours_fab ?? 0) + Number(x.budget_hours_mont ?? 0),
          realizadas_fab: fab, realizadas_mont: mont, realizadas_total: fab + mont,
        };
      });
      return json(applyFilters(rows, url));
    }

    if (path === '/rest/v1/project_reports') {
      const rows = db.projects.map((x) => {
        const list = db.work_reports.filter((r) => r.project_id === x.id);
        return {
          project_id: x.id, total: list.length,
          por_validar: list.filter((r) => r.status === 'enviado').length,
          validados: list.filter((r) => r.status === 'validado').length,
          rechazados: list.filter((r) => r.status === 'rechazado').length,
          // Las horas de TODOS los que estuvieron, no solo del autor.
          horas_validadas: list.filter((r) => r.status === 'validado')
            .reduce((n, r) => n + Number(r.hours ?? 0)
              + (db.work_report_workers ?? [])
                .filter((w) => w.report_id === r.id)
                .reduce((m, w) => m + Number(w.hours ?? 0), 0), 0),
        };
      });
      return json(applyFilters(rows, url));
    }

    // ---------------- Vistas ----------------
    if (path === '/rest/v1/order_team') {
      const rows = visible('work_orders', db.work_orders).map((o) => o.id);
      const team = db.work_order_workers
        .filter((w) => rows.includes(w.order_id))
        .map((w) => ({
          order_id: w.order_id, worker_id: w.worker_id,
          full_name: people.find((p) => p.id === w.worker_id)?.full_name ?? '',
          submitted: Boolean(w.submitted_at),
        }));
      return json(applyFilters(team, url));
    }

    if (path === '/rest/v1/order_hours') {
      const rows = db.work_orders.map((o) => {
        const parts = db.work_order_workers.filter((w) => w.order_id === o.id);
        return {
          order_id: o.id,
          horas_reales: parts.reduce((t, w) => t + Number(w.hours ?? 0), 0),
          trabajadores: parts.length,
          partes_enviados: parts.filter((w) => w.submitted_at).length,
        };
      });
      return json(applyFilters(rows, url));
    }

    if (path === '/rest/v1/project_orders') {
      const rows = db.projects.map((p) => {
        const list = db.work_orders.filter((o) => o.project_id === p.id && !o.archived_at);
        return {
          project_id: p.id, total: list.length,
          por_revisar: list.filter((o) => o.status === 'realizada').length,
          validadas: list.filter((o) => o.status === 'validada').length,
          horas_previstas: list.reduce((t, o) => t + Number(o.planned_hours ?? 0), 0),
        };
      });
      return json(applyFilters(rows, url));
    }

    if (path === '/rest/v1/v_phase_suggestions') {
      const rows = [];
      db.projects.filter((p) => !p.archived_at).forEach((p) => {
        if (p.phase === 'facturacion' && p.billing_status === 'cobrado') {
          rows.push({
            project_id: p.id, code: p.code, name: p.name, phase: p.phase,
            suggested_phase: 'finalizado',
            message: 'El proyecto está cobrado. Ya puedes finalizarlo.',
          });
          return;
        }
        const tipo = p.phase === 'fabricacion' ? 'fabricacion' : p.phase === 'montaje' ? 'montaje' : null;
        if (!tipo) return;
        const list = db.work_orders.filter(
          (o) => o.project_id === p.id && o.type === tipo && !o.archived_at,
        );
        if (!list.length || list.some((o) => o.status !== 'validada')) return;
        const next = tipo === 'montaje' ? 'facturacion' : p.no_assembly ? 'facturacion' : 'montaje';
        rows.push({
          project_id: p.id, code: p.code, name: p.name, phase: p.phase,
          suggested_phase: next,
          message: `Todas las órdenes de ${tipo === 'montaje' ? 'montaje' : 'fabricación'} están validadas. `
            + `Ya puedes pasar a ${next === 'montaje' ? 'Montaje' : 'Facturación'}.`,
        });
      });
      return json(applyFilters(rows, url));
    }

    // ================= FASE 6 · PANEL, INFORMES Y COPIAS =================
    // Los números los calcula la base de datos; aquí se repite el mismo
    // cálculo para que las pantallas enseñen algo coherente. Las fórmulas
    // de verdad se comprueban en tests/sql/60_tests_fase6.sql.

    const rango = () => {
      const b = body() ?? {};
      return { desde: b.p_from ?? today(), hasta: b.p_to ?? today() };
    };

    const nombreProyecto = (id) => db.projects.find((p) => p.id === id)?.name ?? '';
    const codigoProyecto = (id) => db.projects.find((p) => p.id === id)?.code ?? '';
    const clienteDe = (proyecto) =>
      db.clients.find((c) => c.id === proyecto?.client_id)?.name ?? '';

    const horasDe = (filtro) => db.work_order_workers
      .filter((w) => { const o = db.work_orders.find((x) => x.id === w.order_id); return o && filtro(o, w); })
      .reduce((t, w) => t + Number(w.hours ?? 0), 0);

    const cobradoDe = (projectId) => db.payments
      .filter((p) => p.project_id === projectId && !p.voided_at)
      .reduce((t, p) => t + Number(p.amount), 0);

    const retrasoDe = (m) => {
      if (m.received || !m.expected_on || m.expected_on >= today()) return 0;
      return Math.round((Date.parse(today()) - Date.parse(m.expected_on)) / 86400000);
    };

    if (path === '/rest/v1/rpc/dashboard_summary') {
      if (soloAdmin()) return fail('No tienes permisos para ver esto.', '42501');
      const { desde, hasta } = rango();
      const enPeriodo = (o) => o.scheduled_date >= desde && o.scheduled_date <= hasta;
      const validadas = db.work_orders.filter((o) => !o.archived_at && o.status === 'validada' && enPeriodo(o));
      const activos = db.projects.filter((p) => !p.archived_at && p.phase !== 'finalizado');
      const finalizados = db.projects.filter(
        (p) => p.finished_at && p.finished_at.slice(0, 10) >= desde && p.finished_at.slice(0, 10) <= hasta);

      const dias = finalizados.map((p) => Math.round(
        (Date.parse(p.finished_at) - Date.parse(p.created_at)) / 86400000));

      const porFase = {};
      for (const fase of PHASES) porFase[fase] = activos.filter((p) => p.phase === fase).length;

      // Migración 39 · de «hours_worked»: partes Y órdenes. Antes esto
      // sumaba solo órdenes y se quedaba corto.
      const reales = horasTrabajadas()
        .filter((h) => h.work_date >= desde && h.work_date <= hasta);
      const suma = (f) => reales.filter(f).reduce((n, h) => n + h.hours, 0);
      const hFab = suma((h) => h.work_type === 'fabricacion');
      const hMont = suma((h) => h.work_type === 'montaje');
      const trabajos = new Set(reales.map((h) => `${h.origen}|${h.source_id}`));
      const personas = new Set(reales.map((h) => h.worker_id));

      const vivas = db.work_orders.filter((o) => !o.archived_at);
      const presupuestado = activos.reduce((t, p) => t + Number(p.budget_amount ?? 0), 0);
      const cobrado = activos.reduce((t, p) => t + cobradoDe(p.id), 0);

      return json({
        periodo: { desde, hasta },
        produccion: {
          horas_fabricacion: hFab, horas_montaje: hMont, horas_totales: hFab + hMont,
          trabajos_validados: trabajos.size, trabajadores: personas.size,
        },
        proyectos: {
          activos: activos.length,
          creados: db.projects.filter((p) => p.created_at.slice(0, 10) >= desde
            && p.created_at.slice(0, 10) <= hasta).length,
          finalizados: finalizados.length,
          dias_medio: dias.length ? Math.round(dias.reduce((a, b) => a + b, 0) / dias.length) : 0,
          por_fase: porFase,
        },
        ordenes: {
          hoy: vivas.filter((o) => o.scheduled_date === today()).length,
          pendientes: vivas.filter((o) => o.status === 'pendiente').length,
          en_curso: vivas.filter((o) => o.status === 'en_curso').length,
          por_revisar: vivas.filter((o) => o.status === 'realizada').length,
          devueltas: vivas.filter((o) => o.status === 'devuelta').length,
        },
        material: {
          pendientes: db.materials.filter((m) => !m.archived_at && !m.received).length,
          retrasados: db.materials.filter((m) => !m.archived_at && retrasoDe(m) > 0).length,
          recibidos: db.materials.filter((m) => !m.archived_at && m.received).length,
        },
        // A propósito NO hay alerta de exceso de horas.
        alertas: {
          ordenes_atrasadas: vivas.filter((o) => o.scheduled_date < today()
            && ['pendiente', 'en_curso'].includes(o.status)).length,
          ordenes_por_revisar: vivas.filter((o) => o.status === 'realizada').length,
          material_retrasado: db.materials.filter((m) => !m.archived_at && retrasoDe(m) > 0).length,
          avisos_taller: db.material_requests.filter((r) => r.status === 'pendiente').length,
          // M2: cuenta SOLO las visitas. Los presupuestos y los avisos ya
          // no nacen «Por asignar», así que contar las tres clases
          // dejaría el aviso encendido para siempre por fichas antiguas
          // que nadie va a asignar.
          fichas_por_asignar: db.fichas.filter(
            (f) => !f.archived_at && f.type === 'visita' && f.status === 'por_asignar').length,
          // MEJORA 4 · «presupuestos_enviados» se ha retirado del panel: un
          // presupuesto enviado espera al cliente, no a nosotros. En su
          // sitio entran las tres categorías que sí piden una acción.
          presupuestos_por_revisar: db.fichas.filter(
            (f) => !f.archived_at && f.type === 'presupuesto' && f.status === 'por_revisar').length,
          presupuestos_pendientes: db.fichas.filter(
            (f) => !f.archived_at && f.type === 'presupuesto' && f.status === 'pendiente').length,
          // MEJORA 7 · Avisos terminados que esperan factura.
          avisos_por_facturar: db.fichas.filter(
            (f) => !f.archived_at && f.type === 'aviso' && f.billing_state === 'pendiente').length,
          // M1: aceptado por el cliente y sin cobrar la señal. No sale en
          // «esperando respuesta» y todavía no es un proyecto, así que sin
          // este aviso no saldría por ningún lado.
          presupuestos_pendientes_senal: db.fichas.filter(
            (f) => !f.archived_at && f.type === 'presupuesto'
              && f.status === 'pendiente_senal').length,
        },
        economico: {
          presupuestado, cobrado, pendiente: Math.max(0, presupuestado - cobrado),
          por_facturar: activos.filter((p) => p.billing_status === 'por_facturar').length,
        },
        cobrado_periodo: db.payments
          .filter((p) => !p.voided_at && p.paid_on >= desde && p.paid_on <= hasta)
          .reduce((t, p) => t + Number(p.amount), 0),
      });
    }

    if (path === '/rest/v1/rpc/report_projects') {
      if (soloAdmin()) return fail('No tienes permisos para ver esto.', '42501');
      const { desde, hasta } = rango();
      const dentroDelPeriodo = (p) => {
        const creado = p.created_at.slice(0, 10);
        const fin = p.finished_at ? p.finished_at.slice(0, 10) : null;
        return (creado >= desde && creado <= hasta)
          || (fin && fin >= desde && fin <= hasta)
          || (!fin && creado <= hasta);
      };
      return json(db.projects.filter((p) => !p.archived_at && dentroDelPeriodo(p)).map((p) => {
        const cobrado = cobradoDe(p.id);
        const reales = horasDe((o, w) => o.project_id === p.id && w.submitted_at);
        return {
          code: p.code, name: p.name, cliente: clienteDe(p),
          fase: PHASE_LABEL[p.phase] ?? p.phase,
          estado_cobro: BILLING_LABEL[p.billing_status] ?? p.billing_status,
          creado: p.created_at.slice(0, 10),
          finalizado: p.finished_at ? p.finished_at.slice(0, 10) : null,
          dias: p.finished_at
            ? Math.round((Date.parse(p.finished_at) - Date.parse(p.created_at)) / 86400000) : null,
          presupuesto: Number(p.budget_amount ?? 0), cobrado,
          pendiente: Math.max(0, Number(p.budget_amount ?? 0) - cobrado),
          horas_previstas: Number(p.budget_hours_fab ?? 0) + Number(p.budget_hours_mont ?? 0),
          horas_reales: reales,
        };
      }));
    }

    if (path === '/rest/v1/rpc/report_projects_by_phase') {
      if (soloAdmin()) return fail('No tienes permisos para ver esto.', '42501');
      return json(PHASES.map((fase) => {
        const grupo = db.projects.filter((p) => !p.archived_at && p.phase === fase);
        return {
          fase: PHASE_LABEL[fase] ?? fase, proyectos: grupo.length,
          presupuesto: grupo.reduce((t, p) => t + Number(p.budget_amount ?? 0), 0),
          horas_reales: grupo.reduce(
            (t, p) => t + horasDe((o, w) => o.project_id === p.id && w.submitted_at), 0),
        };
      }));  // salen las cinco fases, aunque alguna esté a cero
    }

    if (path === '/rest/v1/rpc/report_hours_by_worker') {
      if (soloAdmin()) return fail('No tienes permisos para ver esto.', '42501');
      const { desde, hasta } = rango();
      const dentro = (o) => o.scheduled_date >= desde && o.scheduled_date <= hasta;
      return json(people.map((persona) => {
        const partes = db.work_order_workers.filter((w) => w.worker_id === persona.id && w.submitted_at);
        const suma = (tipo) => partes.reduce((t, w) => {
          const o = db.work_orders.find((x) => x.id === w.order_id);
          return o && o.type === tipo && dentro(o) ? t + Number(w.hours ?? 0) : t;
        }, 0);
        const fab = suma('fabricacion');
        const mont = suma('montaje');
        return {
          trabajador: persona.full_name, fabricacion: fab, montaje: mont, total: fab + mont,
          ordenes: partes.filter((w) => {
            const o = db.work_orders.find((x) => x.id === w.order_id);
            return o && dentro(o);
          }).length,
        };
      }).filter((r) => r.total > 0 || r.ordenes > 0));
    }

    if (path === '/rest/v1/rpc/report_hours_by_project') {
      if (soloAdmin()) return fail('No tienes permisos para ver esto.', '42501');
      return json(db.projects.filter((p) => !p.archived_at).map((p) => {
        const fab = horasDe((o, w) => o.project_id === p.id && o.type === 'fabricacion' && w.submitted_at);
        const mont = horasDe((o, w) => o.project_id === p.id && o.type === 'montaje' && w.submitted_at);
        const previstas = Number(p.budget_hours_fab ?? 0) + Number(p.budget_hours_mont ?? 0);
        return {
          code: p.code, name: p.name, cliente: clienteDe(p),
          previstas, fabricacion: fab, montaje: mont, total: fab + mont,
          desvio: Number((fab + mont - previstas).toFixed(2)),
        };
      }).filter((r) => r.total > 0 || r.previstas > 0));
    }

    if (path === '/rest/v1/rpc/report_materials') {
      if (soloAdmin()) return fail('No tienes permisos para ver esto.', '42501');
      return json(db.materials.filter((m) => !m.archived_at).map((m) => ({
        material: m.name, unidades: m.units ?? null, proveedor: m.supplier ?? '',
        proyecto: codigoProyecto(m.project_id) || nombreProyecto(m.project_id),
        pedido: m.ordered_on ?? null, previsto: m.expected_on ?? null,
        recibido: Boolean(m.received), dias_retraso: retrasoDe(m),
        // De dónde sale: lo que se compró y lo que ya teníamos, que en
        // un informe de compras no son lo mismo.
        origen: m.origin === 'almacen' ? 'De almacén' : 'Pedido',
      })));
    }

    if (path === '/rest/v1/rpc/report_suppliers') {
      if (soloAdmin()) return fail('No tienes permisos para ver esto.', '42501');
      const porProveedor = new Map();
      for (const m of db.materials.filter(
        (x) => !x.archived_at && x.supplier && x.origin !== 'almacen')) {
        const fila = porProveedor.get(m.supplier)
          ?? { proveedor: m.supplier, pedidos: 0, pendientes: 0, retrasados: 0, dias: [] };
        fila.pedidos += 1;
        if (!m.received) fila.pendientes += 1;
        const retraso = retrasoDe(m);
        if (retraso > 0) { fila.retrasados += 1; fila.dias.push(retraso); }
        porProveedor.set(m.supplier, fila);
      }
      return json([...porProveedor.values()]
        .map(({ dias, ...f }) => ({
          ...f,
          retraso_medio: dias.length
            ? Number((dias.reduce((a, b) => a + b, 0) / dias.length).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.pedidos - a.pedidos));
    }

    // ---------------- Copias de seguridad ----------------
    if (path === '/rest/v1/rpc/start_backup') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const fila = {
        id: `bk-${Math.random().toString(36).slice(2, 8)}`,
        kind: body()?.p_kind ?? 'manual', status: 'en_curso',
        destination: body()?.p_destination ?? 'descarga',
        file_name: null, drive_file_id: null, drive_link: null, size_bytes: null,
        tables: {}, documents_count: 0, error: null,
        started_at: new Date().toISOString(), finished_at: null, created_by: actor().id,
      };
      db.backups.unshift(fila);
      return json(fila);
    }

    if (path === '/rest/v1/rpc/finish_backup') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const b = body() ?? {};
      const fila = db.backups.find((x) => x.id === b.p_backup);
      if (!fila) return fail('No se encuentra esa copia.');
      Object.assign(fila, {
        status: b.p_error ? 'error' : 'completado',
        file_name: b.p_file_name ?? null, size_bytes: b.p_size ?? null,
        tables: b.p_tables ?? {}, documents_count: b.p_documents ?? 0,
        drive_file_id: b.p_drive_file_id ?? null, drive_link: b.p_drive_link ?? null,
        error: b.p_error ?? null, finished_at: new Date().toISOString(),
      });
      registrar(`${actorName()} generó una copia de seguridad`, null, 'backups');
      return json(fila);
    }

    if (path === '/rest/v1/rpc/restore_data') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const { p_payload: payload = {}, p_scope: scope = [] } = body() ?? {};
      if (!scope.length) return fail('Elige al menos un apartado para restaurar.');

      const permitidas = new Set();
      for (const key of scope) {
        for (const t of (RESTORE_SCOPES[key] ?? [])) permitidas.add(t);
      }

      const filas = {};
      let total = 0;
      // Se recorren en el orden de dependencia, como hace la base de datos.
      for (const tabla of BACKUP_ORDER) {
        if (!permitidas.has(tabla)) continue;
        const entrantes = payload[tabla] ?? [];
        if (!entrantes.length) continue;

        if (tabla === 'profiles') {
          // Solo se actualiza lo que ya existe: nunca se crean accesos.
          let tocadas = 0;
          for (const fila of entrantes) {
            const actual = people.find((p) => p.id === fila.id);
            if (actual) { Object.assign(actual, fila); tocadas += 1; }
          }
          if (tocadas) { filas[tabla] = tocadas; total += tocadas; }
          continue;
        }

        if (!Array.isArray(db[tabla])) continue;
        for (const fila of entrantes) {
          const clave = fila.id ?? `${fila.order_id}|${fila.worker_id}`;
          const existente = db[tabla].find(
            (r) => (r.id ?? `${r.order_id}|${r.worker_id}`) === clave);
          // Al leer un CSV todo vuelve como texto. La base de datos lo
          // convierte al tipo de cada columna; aquí se hace lo mismo
          // mirando cómo es ese dato en la fila que ya hay.
          const limpia = convertirFila(fila, existente ?? db[tabla][0]);
          if (existente) Object.assign(existente, limpia);  // se actualiza
          else db[tabla].push({ ...limpia });               // se añade, nunca se borra
        }
        filas[tabla] = entrantes.length;
        total += entrantes.length;
      }

      registrar(
        `${actorName()} restauró una copia de seguridad (${total} registros)`, null, 'backups');
      return json({ filas, total, apartados: scope });
    }

    // ---------------- Ajustes ----------------
    if (path === '/rest/v1/rpc/set_company') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      db.settings.company = { ...db.settings.company, ...(body()?.p_company ?? {}) };
      db.settings.updated_at = new Date().toISOString();
      registrar(`${actorName()} cambió los datos de la empresa`, null, 'app_settings');
      return json(db.settings);
    }

    if (path === '/rest/v1/rpc/set_backup_settings') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const b = body() ?? {};
      db.settings.backup = { ...db.settings.backup, ...(b.p_backup ?? {}) };
      if (b.p_retention_days != null) {
        const dias = Number(b.p_retention_days);
        if (!Number.isFinite(dias) || dias < 1 || dias > 365) {
          return fail('Los días que se guardan las copias deben estar entre 1 y 365.');
        }
        db.settings.backup_retention_days = dias;
      }
      registrar(`${actorName()} cambió los ajustes de las copias`, null, 'app_settings');
      return json(db.settings);
    }

    if (path === '/rest/v1/rpc/set_max_file_mb') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const mb = Number(body()?.p_mb);
      if (!Number.isFinite(mb) || mb < 1 || mb > 500) {
        return fail('El tamaño máximo debe estar entre 1 y 500 MB.');
      }
      db.settings.max_file_mb = mb;
      return json(db.settings);
    }

    if (path === '/rest/v1/rpc/set_counter') {
      if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
      const b = body() ?? {};
      const valor = Number(b.p_value);
      if (!Number.isFinite(valor) || valor < 0) return fail('El número debe ser cero o mayor.');
      const fila = db.code_counters.find((c) => c.prefix === b.p_prefix && c.year === b.p_year);
      if (fila) fila.last_value = valor;
      else db.code_counters.push({ prefix: b.p_prefix, year: b.p_year, last_value: valor });
      registrar(`${actorName()} ajustó la numeración de ${b.p_prefix}`, null, 'code_counters');
      return json(null);
    }

    // Las preferencias son de cada persona: no hacen falta permisos.
    if (path === '/rest/v1/rpc/set_preferences') {
      const quien = actor();
      quien.preferences = { ...(quien.preferences ?? {}), ...(body()?.p_prefs ?? {}) };
      return json(quien.preferences);
    }

    if (path === '/rest/v1/storage_usage') {
      if (soloAdmin()) return json([]);
      const NOMBRE = { foto: 'Fotografías', video: 'Vídeos', firma: 'Firmas' };
      const porTipo = new Map();
      for (const d of db.documents) {
        const tipo = NOMBRE[d.category] ?? 'Documentos';
        const fila = porTipo.get(tipo)
          ?? { tipo, archivos: 0, bytes: 0, en_papelera: 0, bytes_papelera: 0 };
        if (d.deleted_at) {
          fila.en_papelera += 1; fila.bytes_papelera += Number(d.size_bytes ?? 0);
        } else {
          fila.archivos += 1; fila.bytes += Number(d.size_bytes ?? 0);
        }
        porTipo.set(tipo, fila);
      }
      return json([...porTipo.values()].sort((a, b) => a.tipo.localeCompare(b.tipo)));
    }

    // ---------------- Conexión con Google Drive ----------------
    if (path === '/rest/v1/rpc/drive_status') {
      if (soloAdmin()) return fail('No tienes permisos para ver esto.', '42501');
      const d = db.drive;
      return json({
        estado: d.last_error ? 'error' : d.connected ? 'conectado' : 'sin_conectar',
        conectado: d.connected,
        cuenta: d.account_email,
        carpeta: d.folder_name,
        carpeta_id: d.folder_id,
        conectado_el: d.connected_at,
        ultima_copia: d.last_ok_at,
        error: d.last_error,
      });
    }

    // El permiso de Google NO se puede alcanzar desde el navegador: estas
    // funciones solo las puede ejecutar el servidor.
    if (['drive_get_token', 'drive_put_token', 'drive_forget_token',
         'drive_mark_connected', 'drive_disconnect'].some((f) => path.endsWith(`/rpc/${f}`))) {
      return fail('No tienes permisos para realizar esta acción.', '42501');
    }

    // ---------------- Funciones del servidor ----------------
    // Aquí no hay ninguna credencial: se imita lo que responde Supabase.
    if (path.startsWith('/functions/v1/')) {
      const fn = path.replace('/functions/v1/', '');
      if (soloAdmin()) {
        return route.fulfill({
          status: 403, headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ok: false, message: 'No tienes permisos para realizar esta acción.' }),
        });
      }

      if (fn === 'backup-drive') {
        if (!db.drive.connected) {
          return route.fulfill({
            status: 400, headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              ok: false,
              message: 'Google Drive todavía no está conectado. Entra en Configuración → '
                + 'Copias de seguridad y pulsa «Conectar Google Drive».',
            }),
          });
        }
        if (!driveConfigured) {
          return route.fulfill({
            status: 400, headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ok: false, message: 'Falta configurar Google Drive.' }),
          });
        }
        const nombre = `metalplafer360-${new Date().toISOString().slice(0, 10)}.zip`;
        db.backups.unshift({
          id: `bk-${Math.random().toString(36).slice(2, 8)}`,
          kind: 'manual', status: 'completado', destination: 'drive',
          file_name: nombre, drive_file_id: 'drive-1',
          drive_link: 'https://drive.google.com/file/d/drive-1/view',
          size_bytes: 24_576, tables: { clients: db.clients.length, projects: db.projects.length },
          documents_count: db.documents.length, error: null,
          started_at: new Date().toISOString(), finished_at: new Date().toISOString(),
          created_by: actor().id,
        });
        db.drive.last_ok_at = new Date().toISOString();
        db.drive.last_error = null;
        registrar(`${actorName()} subió una copia a Google Drive`, null, 'backups');
        return json({
          ok: true, file_name: nombre,
          link: 'https://drive.google.com/file/d/drive-1/view', size: 24_576, removed: 0,
        });
      }

      if (fn === 'google-oauth') {
        const b = body() ?? {};
        if (b.action === 'disconnect') {
          Object.assign(db.drive, {
            connected: false, account_email: null, folder_id: null, folder_name: null,
            connected_at: null, last_error: null,
          });
          registrar(`${actorName()} desconectó Google Drive`, null, 'backups');
          return json({ ok: true });
        }
        if (!driveConfigured) {
          return route.fulfill({
            status: 400, headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ok: false, message: 'Falta configurar la conexión con Google.' }),
          });
        }
        // La autorización ocurre en Google; aquí solo se devuelve a dónde ir.
        return json({
          ok: true,
          url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=prueba'
             + '&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fdrive.file'
             + '&access_type=offline&prompt=consent&state=prueba',
        });
      }

      if (fn === 'admin-users') {
        const b = body() ?? {};
        if (b.action === 'create') {
          if (people.some((p) => p.username === b.username)) {
            return route.fulfill({
              status: 400, headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ ok: false, message: `Ya existe un usuario llamado «${b.username}».` }),
            });
          }
          const nuevo = {
            id: `u-${Math.random().toString(36).slice(2, 8)}`,
            full_name: b.full_name, username: b.username,
            email: `${b.username}@metalplafer.com`, role: 'worker', phone: b.phone ?? null,
            active: true, preferences: {}, is_demo: false,
            created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
          };
          people.push(nuevo);
          registrar(`${actorName()} dio de alta al trabajador ${b.full_name}`, null, 'profiles');
          return json({ ok: true, id: nuevo.id, username: b.username });
        }
        if (b.action === 'password') {
          registrar(`${actorName()} cambió una contraseña`, null, 'profiles');
          return json({ ok: true });
        }
        return route.fulfill({
          status: 400, headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ok: false, message: 'Acción desconocida.' }),
        });
      }
      return json({ ok: true });
    }

    // ---------------- Personas y ajustes ----------------
    if (path === '/rest/v1/profiles') {
      // La ficha de quien ha iniciado sesión refleja lo que devuelva
      // getUser (por ejemplo, un usuario desactivado).
      const actual = getUser();
      const rows = people.map((p) => (actual && p.id === actual.id ? actual : p));

      if (method === 'PATCH') {
        // Cambiar el papel o desactivar a alguien es cosa de administración.
        if (soloAdmin()) return fail('No tienes permisos para realizar esta acción.', '42501');
        const afectadas = applyFilters(people, url);
        const patch = body() ?? {};
        afectadas.forEach((persona) => {
          Object.assign(persona, patch, { updated_at: new Date().toISOString() });
          if ('role' in patch) {
            registrar(
              `${actorName()} puso a ${persona.full_name} como `
              + `${patch.role === 'admin' ? 'administración' : 'trabajador'}`, null, 'profiles');
          }
          if ('active' in patch) {
            registrar(
              `${actorName()} ${patch.active ? 'reactivó' : 'desactivó'} a ${persona.full_name}`,
              null, 'profiles');
          }
        });
        return json(wantsObject ? afectadas[0] ?? null : afectadas);
      }

      if (url.searchParams.get('select') === 'id') return count(applyFilters(rows, url).length);
      // REVISIÓN: el teléfono, el correo, el usuario de acceso y las
      // preferencias NO se conceden sobre esta tabla (son permisos por
      // columna). La tabla devuelve el resto; esos cuatro se leen por
      // «profiles_full», y aquí se quitan igual que allí.
      const filtered = applyFilters(rows, url).map((p) => {
        const { email, phone, preferences, username, ...resto } = p;
        return resto;
      });
      return json(wantsObject ? filtered[0] ?? null : filtered);
    }

    /**
     * «user_last_sign_in»: la última vez que entró cada persona.
     *
     * En Supabase sale de «auth.users», que la mantiene el propio
     * sistema de acceso. Aquí se reproduce desde «last_sign_in_at» de
     * cada perfil del juego de pruebas: vacío significa que esa cuenta
     * no ha entrado nunca, igual que allí.
     *
     * Y el mismo reparto que la vista de verdad: administración ve a
     * todo el mundo, cada cual se ve a sí mismo.
     */
    if (path === '/rest/v1/user_last_sign_in') {
      const actual = getUser();
      const todas = people.map((p) => ({
        user_id: p.id,
        last_sign_in_at: p.last_sign_in_at ?? null,
        account_created_at: p.created_at ?? null,
        // La última ACTIVIDAD, que es lo que enseñaba la pantalla desde
        // la migración 62. Sale de «db.actividad», que es donde la deja
        // «touch_activity». Vacío = esa persona no ha navegado.
        last_activity_at: db.actividad?.[p.id] ?? null,
        /*
          PACK 4 · MEJORA 3 · lo más reciente entre navegar y HACER
          algo, y qué fue si fue una acción. Igual que la vista de
          verdad: las filas del sistema —«actor_id» vacío— no son de
          nadie, y de las de una persona vale la última.
        */
        ...(() => {
          const navego = db.actividad?.[p.id] ?? null;
          const suyas = (db.audit_log ?? [])
            .filter((l) => l.actor_id === p.id)
            .sort((x, y) => String(y.occurred_at).localeCompare(String(x.occurred_at)));
          const accion = suyas[0] ?? null;
          const cuando = [navego, accion?.occurred_at ?? null]
            .filter(Boolean)
            .sort()
            .pop() ?? null;
          return {
            last_action_at: cuando,
            last_action_label: accion && (!navego || accion.occurred_at >= navego)
              ? accion.summary : null,
          };
        })(),
      }));
      const rows = soloAdmin()
        ? todas.filter((r) => actual && r.user_id === actual.id)
        : todas;
      return json(applyFilters(rows, url));
    }

    /**
     * PACK 4 · MEJORA 4 · «trashed_documents»: qué hay en la papelera.
     *
     * Igual que la vista de verdad: solo lo que tiene «deleted_at»
     * puesto, con de dónde venía cada archivo en palabras, y solo para
     * administración —la vista de verdad aplica las políticas de quien
     * pregunta, y la rama de la papelera de «documents_select» es
     * «is_admin()»—.
     */
    if (path === '/rest/v1/trashed_documents') {
      if (soloAdmin()) return json([]);
      const deDonde = (d) => {
        if (d.ficha_id) {
          const f = db.fichas.find((x) => x.id === d.ficha_id);
          return `Presupuesto o aviso ${f?.code ?? '—'}`;
        }
        if (d.project_id) {
          const x = db.projects.find((y) => y.id === d.project_id);
          return `Proyecto ${x?.code ?? '—'}`;
        }
        if (d.order_id) {
          const o = db.work_orders.find((x) => x.id === d.order_id);
          return `Orden ${o?.code ?? '—'}`;
        }
        if (d.report_id) {
          const r = db.work_reports.find((x) => x.id === d.report_id);
          return `Parte ${r?.code ?? '—'}`;
        }
        if (d.work_id) {
          const w = (db.works ?? []).find((x) => x.id === d.work_id);
          return `Obra ${w?.name ?? '—'}`;
        }
        if (d.mail_request_id) return 'Correo';
        if (d.internal_task_id) {
          const it = (db.internal_tasks ?? []).find((x) => x.id === d.internal_task_id);
          return `Tarea interna ${it?.title ?? '—'}`;
        }
        if (d.material_request_id) return 'Petición de material';
        return 'Sin origen';
      };
      const rows = db.documents
        .filter((d) => d.deleted_at)
        .map((d) => ({
          id: d.id,
          file_name: d.file_name,
          storage_path: d.storage_path,
          size_bytes: d.size_bytes ?? 0,
          category: d.category,
          scope: d.scope,
          deleted_at: d.deleted_at,
          deleted_by: d.deleted_by ?? null,
          deleted_by_name:
            people.find((x) => x.id === d.deleted_by)?.full_name ?? 'Alguien',
          de: deDonde(d),
        }));
      return json(applyFilters(rows, url));
    }

    /**
     * «profiles_full»: la ficha completa, con los datos personales.
     * Cada persona la suya; administración, todas.
     */
    if (path === '/rest/v1/profiles_full') {
      const actual = getUser();
      const todas = people.map((p) => (actual && p.id === actual.id ? actual : p));
      const rows = soloAdmin()
        ? todas.filter((p) => actual && p.id === actual.id)
        : todas;
      const filtered = applyOrder(applyFilters(rows, url), url);
      return json(wantsObject ? filtered[0] ?? null : filtered);
    }

    if (path === '/rest/v1/app_settings') {
      // Todo el mundo necesita saber el tamaño máximo de archivo; el resto
      // de los ajustes solo los ve administración.
      const row = soloAdmin()
        ? { id: 1, max_file_mb: db.settings.max_file_mb }
        : db.settings;
      return json(wantsObject ? row : [row]);
    }

    // ---------------- Tablas ----------------
    const table = path.replace('/rest/v1/', '');
    if (!(table in db)) return json([]);

    // PACK 5 · lo mismo antes de servir los tramos de un proyecto.
    if (table === 'project_spans' && (method === 'GET' || method === 'HEAD')) adoptarTodo();

    if (method === 'GET' || method === 'HEAD') {
      let rows = applyFilters(visible(table, db[table]), url);

      if (url.searchParams.get('select') === 'id') return count(rows.length);

      const order = url.searchParams.get('order');
      if (order) {
        const keys = order.split(',').map((part) => {
          const [col, dir] = part.split('.');
          return { col, sign: dir === 'desc' ? -1 : 1 };
        });
        rows = [...rows].sort((a, b) => {
          for (const { col, sign } of keys) {
            const diff = String(a[col] ?? '').localeCompare(String(b[col] ?? '')) * sign;
            if (diff) return diff;
          }
          return 0;
        });
      }

      const limit = Number(url.searchParams.get('limit'));
      if (limit > 0) rows = rows.slice(0, limit);

      const total = rows.length;
      const range = request.headers()['range'];
      if (range) {
        const [from, to] = range.split('-').map(Number);
        rows = rows.slice(from, to + 1);
      }

      const payload = rows.map((r) => embed(table, r));
      const headers = wantsCount
        ? { 'content-range': `0-${Math.max(0, payload.length - 1)}/${total}` }
        : {};

      if (method === 'HEAD') {
        return route.fulfill({
          status: 206,
          headers: { 'content-type': 'application/json', 'access-control-expose-headers': 'content-range', ...headers },
          body: '',
        });
      }
      return json(wantsObject ? payload[0] ?? null : payload, headers);
    }

    if (method === 'POST') {
      // MEJORA 6 · Las solicitudes las crea el servidor, no el
      // navegador: el archivo 61 revoca el «insert» a «authenticated».
      if (table === 'mail_requests') {
        return fail('No tienes permisos para realizar esta acción', '42501');
      }
      // GESTIONES INTERNAS · escribir en el tablero es de administración.
      if (table.startsWith('internal_') && soloAdmin()) {
        return fail('No tienes permisos para realizar esta acción.', '42501');
      }
      const payload = Array.isArray(body()) ? body() : [body()];
      const created = payload.map((item) => {
        const row = {
          id: `${table}-${Math.random().toString(36).slice(2, 8)}`,
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
          archived_at: null, active: true, ...item,
        };

        if (table === 'fichas') {
          // UNA VISITA ES DE ADMINISTRACIÓN. Igual que el disparador de
          // la base de datos: se rechaza nacer asignada a un trabajador.
          if (row.type === 'visita' && row.assigned_to
              && people.find((x) => x.id === row.assigned_to)?.role !== 'admin') {
            return fail('Una visita solo se puede asignar a administración. Si el trabajo '
              + 'lo tiene que hacer un trabajador, créalo como aviso.');
          }
          const prefix = PREFIX[row.type];
          db.counters[prefix] += 1;
          row.code = `${prefix}-${YEAR}-${String(db.counters[prefix]).padStart(3, '0')}`;
          // Igual que «trg_fichas_before» tras la migración 43: solo las
          // VISITAS nacen «Por asignar», porque son las únicas que
          // llevan responsable administrativo. Un presupuesto o un aviso
          // nacen «Pendiente», donde empieza su trabajo de verdad.
          row.status = row.type === 'visita' ? 'por_asignar' : 'pendiente';
          if (row.status === 'por_asignar' && row.assigned_to) {
            row.status = NEXT_WHEN_ASSIGNED[row.type];
          }
          // MEJORA 2 · Las columnas nuevas nacen vacías, como en la base
          // de datos: una ficha recién creada no está vinculada a nada.
          // Se vincula en un segundo paso, con «link_visit».
          row.linked_ficha_id = row.linked_ficha_id ?? null;
          row.linked_project_id = row.linked_project_id ?? null;
          registrar(`Salvi Plaza creó la ficha de ${row.type} ${row.code}`, row.code, 'fichas');
        }

        if (table === 'projects') {
          db.counters.PROY += 1;
          row.code = `PROY-${YEAR}-${String(db.counters.PROY).padStart(3, '0')}`;
          row.phase = 'preparacion';
          row.billing_status = 'por_facturar';
          row.no_assembly = row.no_assembly ?? false;
          row.finished_at = null;
          row.budget_hours_fab = row.budget_hours_fab ?? 0;
          row.budget_hours_mont = row.budget_hours_mont ?? 0;
          // Los valores por defecto de la tabla de verdad («not null
          // default 2» y demás). Sin esto, la pantalla recibía undefined
          // y pintaba «NaN día(s)», que en producción no puede pasar.
          row.fab_workers = row.fab_workers ?? 2;
          row.mont_workers = row.mont_workers ?? 2;
          row.fab_manual = row.fab_manual ?? false;
          row.mont_manual = row.mont_manual ?? false;
          row.autoplan = row.autoplan ?? true;
          row.fab_start = row.fab_start ?? null;
          row.fab_end = row.fab_end ?? null;
          row.mont_start = row.mont_start ?? null;
          row.mont_end = row.mont_end ?? null;
          row.work_id = row.work_id ?? null;
          row.invoiced_amount = row.invoiced_amount ?? null;
          row.invoiced_on = row.invoiced_on ?? null;
          registrar(`Salvi Plaza creó el proyecto ${row.code} · ${row.name}`, row.code, 'projects');
        }

        if (table === 'work_orders') {
          db.counters.OT += 1;
          row.code = `OT-${YEAR}-${String(db.counters.OT).padStart(3, '0')}`;
          row.status = 'pendiente';
          row.submitted_at = null; row.validated_at = null; row.validated_by = null;
          row.returned_at = null; row.return_reason = null;
          row.planned_hours = row.planned_hours ?? 0;
          registrar(
            `${actorName()} creó la orden de ${row.type === 'montaje' ? 'montaje' : 'fabricación'} ${row.code}`,
            row.code, 'work_orders',
          );
        }

        if (table === 'materials') {
          row.received = row.received ?? false;
          row.origin = row.origin ?? 'pedido';
          // MEJORA 3 · Nada nace preparado, y nacer marcado sin estar
          // disponible lo rechaza la restricción.
          row.prepared = row.prepared ?? false;
          if (row.prepared && !sePuedePreparar(row)) {
            return fail('El material todavía no ha llegado: no se puede marcar como preparado.',
              '23514');
          }
          row.late_notified_on = null;
          registrar(`${actorName()} anotó material pendiente: ${row.name}`, null, 'materials');
        }

        if (table === 'clients') registrar(`Salvi Plaza creó el cliente ${row.name}`, row.name, 'clients');

        db[table].push(row);
        return embed(table, row);
      });
      return json(wantsObject ? created[0] : created);
    }

    if (method === 'PATCH') {
      // GESTIONES INTERNAS · cambiar el tablero es de administración.
      if (table.startsWith('internal_') && soloAdmin()) {
        return fail('No tienes permisos para realizar esta acción.', '42501');
      }
      const rows = applyFilters(db[table], url);
      const patch = body() ?? {};
      // UNA VISITA ES DE ADMINISTRACIÓN. La regla mira SOLO la
      // asignación: una visita ya asignada se sigue pudiendo guardar.
      if (table === 'fichas' && 'assigned_to' in patch && patch.assigned_to) {
        const destino = people.find((x) => x.id === patch.assigned_to);
        const choca = rows.some((row) => row.type === 'visita'
          && row.assigned_to !== patch.assigned_to && destino?.role !== 'admin');
        if (choca) {
          return fail('Una visita solo se puede asignar a administración. Si el trabajo '
            + 'lo tiene que hacer un trabajador, créalo como aviso.');
        }
      }
      /**
       * MEJORA 3 · SOLO SE PREPARA LO QUE ESTÁ EN EL TALLER.
       *
       * La restricción «materials_preparado_valido» de la base de datos,
       * con su mismo código de error: marcar como preparado algo que
       * está pedido y sin recibir se RECHAZA, no se ignora. La pantalla
       * apaga la casilla, pero la prueba tiene que poder comprobar que
       * la negativa existe aunque la pantalla no estuviera.
       */
      if (table === 'materials' && patch.prepared === true) {
        const imposible = rows.find((row) => !sePuedePreparar({ ...row, ...patch }));
        if (imposible) {
          return fail('El material todavía no ha llegado: no se puede marcar como preparado.',
            '23514');
        }
      }

      rows.forEach((row) => {
        const before = { ...row };
        Object.assign(row, patch, { updated_at: new Date().toISOString() });

        // Y el disparador: si deja de estar recibido, deja de estar
        // preparado. Solo cuando ESTABA preparado, igual que en la base
        // de datos: si no, un intento prohibido se arreglaría solo.
        if (table === 'materials' && before.prepared && row.prepared
            && !sePuedePreparar(row)) {
          row.prepared = false;
        }

        if (table === 'fichas' && patch.assigned_to && before.status === 'por_asignar') {
          row.status = NEXT_WHEN_ASSIGNED[row.type];
        }

        /*
          EL DISPARADOR «fichas_before», en lo que toca a las dos columnas
          nuevas. Está aquí y no en la pantalla porque en la base de datos
          también está en el disparador: la pantalla no tiene que acordarse
          de nada, y las pruebas tienen que poder comprobarlo.

          MEJORA 3 · La subfase de revisión se pone al entrar en «por
          revisar» y se borra al salir, para que no quede un presupuesto
          «enviado» marcado como «denegado».

          MEJORA 7 · La situación de facturación es de los avisos
          TERMINADOS: reabrir uno lo saca de la lista de pendientes de
          facturar sin que nadie tenga que acordarse.
        */
        if (table === 'fichas') {
          if (row.type === 'presupuesto' && row.status === 'por_revisar') {
            if (!row.review_status) row.review_status = 'por_revisar';
          } else {
            row.review_status = null;
          }
          if (row.type !== 'aviso' || !['realizado', 'cerrado'].includes(row.status)) {
            row.billing_state = null;
          }
        }
        if (table === 'fichas' && patch.status) {
          registrar(`Salvi Plaza cambió la ficha ${row.code}`, row.code, 'fichas');
        }
        if (table === 'projects' && 'no_assembly' in patch) {
          registrar(
            patch.no_assembly
              ? `Salvi Plaza marcó «Sin montaje» en ${row.code}`
              : `Salvi Plaza quitó «Sin montaje» de ${row.code}`,
            row.code, 'projects',
          );
        }
        if (table === 'materials' && 'received' in patch) {
          if (patch.received) row.late_notified_on = null;
          registrar(
            patch.received
              ? `${actorName()} marcó como recibido «${row.name}»`
              : `${actorName()} volvió a marcar como pendiente «${row.name}»`,
            null, 'materials',
          );
        }
        if (table === 'materials' && 'expected_on' in patch) row.late_notified_on = null;

        if (table === 'projects' && 'budget_amount' in patch) recomputeBilling(row);

        if ('archived_at' in patch) {
          const label = table === 'projects' ? 'el proyecto' : table === 'fichas' ? 'la ficha' : 'el cliente';
          const name = row.code ?? row.name;
          registrar(
            patch.archived_at
              ? `Salvi Plaza archivó ${label} ${name}`
              : `Salvi Plaza recuperó ${label} archivado ${name}`,
            name, table,
          );
        }
      });
      const updated = rows.map((r) => embed(table, r));
      return json(wantsObject ? updated[0] ?? null : updated);
    }

    if (method === 'DELETE') {
      const rows = applyFilters(db[table], url);
      db[table] = db[table].filter((r) => !rows.includes(r));
      return json([]);
    }

    return json([]);
  });
}

/** Entra en la aplicación con un usuario. */
export async function signIn(page, port, username, password = 'contrasena-de-prueba') {
  await page.goto(`http://localhost:${port}/#/login`, { waitUntil: 'networkidle' });
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('button:has-text("Entrar")').click();
  await page.waitForTimeout(700);
}

export { PHASES, PHASE_LABEL };
