/**
 * METALPLAFER360 · PACK 4 · PETICIONES, FILTROS, ACTIVIDAD Y PAPELERA
 *
 * Comprueba, pulsando lo que pulsa una persona:
 *
 *   · MEJORA 1 · que una petición de material enseña sus archivos, que
 *     se le puede adjuntar algo, y que pedir material desde un parte
 *     SIN PROYECTO ya no da error;
 *   · MEJORA 2 · que los filtros de una lista siguen puestos al volver
 *     de una ficha, tanto con el botón «atrás» del navegador como con
 *     el enlace «← Proyectos», y que aguantan una recarga;
 *   · MEJORA 3 · que «Última actividad» deja de decir «Sin actividad» a
 *     quien tiene historial, y que dice QUÉ hizo;
 *   · MEJORA 4 · que la papelera se ve, se descarga en un ZIP y se
 *     vacía, que vaciar NO se lleva por delante lo que está vivo, y que
 *     un trabajador no llega a nada de esto.
 */
import {
  ADMIN, WORKER, YEAR, buildApp, createChecker, createDb, launchBrowser,
  serveApp, signIn, stubSupabase,
} from './fake-supabase.mjs';

const PORT = 4211;
const HOY = new Date().toISOString().slice(0, 10);
const HACE_UN_RATO = new Date(Date.now() - 20 * 60 * 1000).toISOString();
const ANTEAYER = new Date(Date.now() - 2 * 86400 * 1000).toISOString();

buildApp();
const server = await serveApp(PORT);
const { check, report } = createChecker();

const proyecto = (extra) => ({
  contact_id: null, source_ficha_id: null, description: null, measures: null, finish: null,
  location: null, address: null, observations: null, budget_amount: 6400,
  advance_amount: null, phase: 'preparacion', no_assembly: false,
  billing_status: 'por_facturar', finished_at: null, archived_at: null, is_demo: false,
  invoiced_amount: null, invoiced_on: null, work_id: null, autoplan: false,
  fab_start: null, fab_end: null, mont_start: null, mont_end: null,
  fab_workers: 2, mont_workers: 2, fab_manual: false, mont_manual: false,
  fab_note: null, mont_note: null, budget_hours_fab: 40, budget_hours_mont: 16,
  created_at: '2026-05-02T09:00:00Z', updated_at: '2026-05-02T09:00:00Z', ...extra,
});

const doc = (extra) => ({
  ficha_id: null, project_id: null, order_id: null, report_id: null, work_id: null,
  mail_request_id: null, internal_task_id: null, material_request_id: null,
  bucket: 'documentos', mime_type: 'application/pdf', size_bytes: 120000,
  category: 'documento', scope: 'tecnica', uploaded_by: ADMIN.id,
  deleted_at: null, deleted_by: null, is_demo: false,
  created_at: '2026-10-01T09:00:00Z', ...extra,
});

const db = createDb({
  clients: [
    { id: 'c1', kind: 'empresa', name: 'Comunidad Calle Mayor 25', tax_id: 'B61234567',
      phone: '600111222', email: null, address: 'Calle Mayor 25', city: 'Sabadell',
      postal_code: '08201', notes: null, active: true, archived_at: null, is_demo: false,
      created_at: '2026-03-01T09:00:00Z', updated_at: '2026-03-01T09:00:00Z' },
  ],
  projects: [
    proyecto({ id: 'p1', code: `PROY-${YEAR}-001`, client_id: 'c1',
               name: 'Barandilla de la escalera', phase: 'fabricacion' }),
    proyecto({ id: 'p2', code: `PROY-${YEAR}-002`, client_id: 'c1',
               name: 'Puerta del garaje', phase: 'montaje' }),
    proyecto({ id: 'p3', code: `PROY-${YEAR}-003`, client_id: 'c1',
               name: 'Reja del patio', phase: 'preparacion' }),
  ],
  /*
    EL PARTE SIN PROYECTO. Es el caso que antes daba error al pedir
    material desde él: ahora tiene que entrar igual.
  */
  work_reports: [
    { id: 'r1', code: 'PT-2026-070', worker_id: WORKER.id, project_id: null, ficha_id: null,
      work_type: 'montaje', work_date: HOY, work_done: 'Repaso en taller', hours: 4,
      needs_material: false, status: 'borrador', submitted_at: null, validated_at: null,
      validated_by: null, rejected_at: null, reject_reason: null,
      is_demo: false, created_at: HOY, updated_at: HOY },
  ],
  material_requests: [
    { id: 'mr1', project_id: 'p1', order_id: null, worker_id: WORKER.id,
      body: 'Se han acabado los discos de corte de 125', status: 'pendiente',
      reviewed_at: null, reviewed_by: null, review_note: null, material_id: null,
      is_demo: false, created_at: HACE_UN_RATO },
  ],
  documents: [
    // Uno VIVO, que no se puede tocar al vaciar.
    doc({ id: 'd-vivo', project_id: 'p1', storage_path: 'projects/p1/plano.pdf',
          file_name: 'plano-vivo.pdf' }),
    // Y dos EN LA PAPELERA, de sitios distintos.
    doc({ id: 'd-tirado1', project_id: 'p1', storage_path: 'projects/p1/viejo.pdf',
          file_name: 'plano-viejo.pdf', deleted_at: ANTEAYER, deleted_by: ADMIN.id }),
    doc({ id: 'd-tirado2', material_request_id: 'mr1',
          storage_path: 'peticiones/mr1/etiqueta.pdf', file_name: 'etiqueta.pdf',
          size_bytes: 40000, deleted_at: ANTEAYER, deleted_by: ADMIN.id }),
    // Y un adjunto VIVO de la petición, que es lo que tiene que verse
    // en la mejora 1.
    doc({ id: 'd-peticion', material_request_id: 'mr1',
          storage_path: 'peticiones/mr1/disco.jpg', file_name: 'disco.jpg',
          category: 'foto', mime_type: 'image/jpeg', size_bytes: 20000 }),
  ],
  audit_log: [
    { id: 1, occurred_at: HACE_UN_RATO, actor_id: WORKER.id, actor_name: WORKER.full_name,
      action: 'cerrar_parte', entity_type: 'work_reports', entity_id: null,
      entity_code: 'PT-2026-070', summary: 'Cerró el parte PT-2026-070', details: {} },
    // Una del sistema: no es de nadie y no puede atribuirse.
    { id: 2, occurred_at: new Date().toISOString(), actor_id: null, actor_name: 'Sistema',
      action: 'aviso_material', entity_type: 'materials', entity_id: null,
      entity_code: null, summary: 'Material retrasado', details: {} },
  ],
});

const browser = await launchBrowser();
try {
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  await stubSupabase(context, { db });
  const page = await context.newPage();

  const errores = [];
  const consola = [];
  page.on('pageerror', (e) => errores.push(`error de programación: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') consola.push(m.text()); });

  await signIn(page, PORT, ADMIN.username);

  // ============ MEJORA 2 · LOS FILTROS NO SE PIERDEN ============
  await page.goto(`http://localhost:${PORT}/#/admin/proyectos`, { waitUntil: 'networkidle' });
  await page.locator('.panel').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);

  await page.locator('.chip', { hasText: 'Fabricación' }).first().click();
  await page.waitForTimeout(500);
  await page.locator('#project-search').fill('barandilla');
  await page.waitForTimeout(800);

  check('Lo que se filtra queda escrito en la dirección',
    page.url().includes('fase=fabricacion') && page.url().includes('buscar=barandilla'),
    page.url());

  const filtrada = await page.locator('tbody tr').count();
  check('Y la lista está de verdad filtrada', filtrada === 1, `${filtrada} filas`);

  /*
    LA PRUEBA QUE IMPORTA, Y ES LA QUE FALLABA: se abre un proyecto y se
    vuelve con el botón «← Proyectos», que NO es el «atrás» del
    navegador: es un enlace a «/admin/proyectos», sin filtros.
  */
  await page.locator('tbody tr').first().click();
  await page.waitForTimeout(1200);
  check('Se abre el proyecto', page.url().includes('/admin/proyectos/p1'), page.url());

  await page.locator('a.btn', { hasText: 'Proyectos' }).first().click();
  await page.waitForTimeout(1200);

  check('Al volver con «← Proyectos» los filtros siguen puestos',
    (await page.locator('#project-search').inputValue()) === 'barandilla',
    `buscador: «${await page.locator('#project-search').inputValue()}» · ${page.url()}`);

  check('Y la fase también',
    (await page.locator('.chip[aria-pressed="true"]', { hasText: 'Fabricación' }).count()) === 1);

  const tras = await page.locator('tbody tr').count();
  check('Así que se vuelve a la MISMA lista, no a la lista entera',
    tras === 1, `${tras} filas`);

  // Y con el «atrás» del navegador, que es el otro camino.
  await page.locator('tbody tr').first().click();
  await page.waitForTimeout(1000);
  await page.goBack();
  await page.waitForTimeout(1200);
  check('Con el «atrás» del navegador, igual',
    (await page.locator('#project-search').inputValue()) === 'barandilla',
    page.url());

  // Y aguantan una recarga, porque viven en la dirección.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  check('Y aguantan una recarga de la página',
    (await page.locator('#project-search').inputValue()) === 'barandilla',
    page.url());

  /*
    NO SE QUEDAN PEGADOS: quitar el filtro lo quita de la dirección. Si
    no, «conservar» se convertiría en «no poder quitar».
  */
  await page.locator('#project-search').fill('');
  await page.waitForTimeout(800);
  check('Quitar el buscador lo quita también de la dirección',
    !page.url().includes('buscar='), page.url());

  // La fase sigue puesta, que es lo correcto: se ha quitado UN filtro,
  // no todos. En fabricación solo hay un proyecto.
  const soloFase = await page.locator('tbody tr').count();
  check('Y el filtro que no se ha tocado sigue puesto',
    soloFase === 1 && page.url().includes('fase=fabricacion'),
    `${soloFase} filas · ${page.url()}`);

  await page.locator('.chip', { hasText: 'En curso' }).first().click();
  await page.waitForTimeout(800);
  const todas = await page.locator('tbody tr').count();
  check('Y al quitar también la fase vuelven a verse todos',
    todas >= 3 && !page.url().includes('fase='), `${todas} filas · ${page.url()}`);

  // ============ MEJORA 1 · ADJUNTOS EN UNA PETICIÓN ============
  await page.goto(`http://localhost:${PORT}/#/admin/material`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.locator('[role="tab"], .tab', { hasText: 'Avisos' }).first().click()
    .catch(() => undefined);
  await page.waitForTimeout(800);

  const peticion = page.locator('.request-list li').first();
  check('La petición de material se ve en su pestaña',
    (await peticion.innerText()).includes('discos de corte'),
    (await page.locator('.request-list').innerText()).slice(0, 120));

  check('Y ofrece ver sus archivos',
    (await peticion.locator('button', { hasText: 'Archivos' }).count()) === 1);

  check('Que empiezan PLEGADOS: una lista no puede cargar un panel por fila',
    (await page.locator('.request-list .doc-panel, .request-list .panel').count()) === 0);

  await peticion.locator('button', { hasText: 'Archivos' }).click();
  await page.waitForTimeout(1200);

  check('Al desplegarlos sale lo que tiene adjuntado',
    (await peticion.innerText()).includes('disco.jpg'),
    (await peticion.innerText()).replace(/\n+/g, ' | ').slice(0, 200));

  check('Y se puede subir uno más',
    (await peticion.locator('input[type="file"]').count()) >= 1);

  // ============ MEJORA 3 · LA ÚLTIMA ACTIVIDAD ============
  await page.goto(`http://localhost:${PORT}/#/admin/trabajadores`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  const filaJuan = page.locator('tbody tr', { hasText: 'Juan Ortega' }).first();
  const textoJuan = await filaJuan.innerText();

  /*
    ESTE ERA EL FALLO: Juan tiene historial —cerró un parte hace veinte
    minutos— y la pantalla decía «Sin actividad», porque solo miraba la
    tabla de navegación, que empieza el día que se instala el archivo 62.
  */
  check('Quien tiene historial YA NO dice «Sin actividad»',
    !textoJuan.includes('Sin actividad'),
    textoJuan.replace(/\n+/g, ' | '));

  check('Y se dice QUÉ fue lo último que hizo',
    textoJuan.includes('Cerró el parte PT-2026-070'),
    textoJuan.replace(/\n+/g, ' | '));

  const filaSalvi = page.locator('tbody tr', { hasText: 'Salvi Plaza' }).first();
  check('Lo que hace el sistema no se le apunta a nadie',
    !(await filaSalvi.innerText()).includes('Material retrasado'),
    (await filaSalvi.innerText()).replace(/\n+/g, ' | '));

  // ============ MEJORA 4 · LA PAPELERA ============
  await page.goto(`http://localhost:${PORT}/#/admin/configuracion`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.locator('[role="tab"], .tab', { hasText: 'Almacenamiento' }).first().click()
    .catch(() => undefined);
  await page.waitForTimeout(1200);

  check('Configuración ofrece ver la papelera',
    (await page.locator('button', { hasText: 'Ver qué hay' }).count()) === 1);

  await page.locator('button', { hasText: 'Ver qué hay' }).click();
  await page.waitForTimeout(1200);

  const papelera = page.locator('table', { hasText: 'Venía de' }).first();
  check('Y enseña lo que hay dentro, con de dónde venía cada cosa',
    (await papelera.innerText()).includes('plano-viejo.pdf')
    && (await papelera.innerText()).includes(`Proyecto PROY-${YEAR}-001`),
    (await papelera.innerText()).replace(/\n+/g, ' | ').slice(0, 220));

  check('Incluido un adjunto de una petición de material',
    (await papelera.innerText()).includes('Petición de material'),
    (await papelera.innerText()).replace(/\n+/g, ' | ').slice(0, 220));

  check('Y NO enseña lo que sigue vivo',
    !(await papelera.innerText()).includes('plano-vivo.pdf'));

  check('Se puede descargar todo en un ZIP antes de vaciar',
    (await page.locator('button', { hasText: 'Descargar todo en un ZIP' }).count()) === 1);

  /*
    LA DESCARGA DE VERDAD: se pulsa y se espera el archivo. Si el ZIP se
    escribiera mal, el navegador no entregaría nada.
  */
  const descarga = page.waitForEvent('download', { timeout: 20000 });
  await page.locator('button', { hasText: 'Descargar todo en un ZIP' }).click();
  const fichero = await descarga;
  check('Y el ZIP se descarga de verdad, con nombre con fecha',
    /metalplafer360-papelera-\d{4}-\d{2}-\d{2}\.zip/.test(fichero.suggestedFilename()),
    fichero.suggestedFilename());

  // Vaciar pide confirmación: no se vacía por tocar sin querer.
  await page.locator('button', { hasText: 'Vaciar la papelera' }).first().click();
  await page.waitForTimeout(800);
  const dialogo = await page.locator('.modal').innerText();
  check('Vaciar avisa de que NO se podrá recuperar',
    dialogo.toLowerCase().includes('no se podrán recuperar'),
    dialogo.replace(/\n+/g, ' | ').slice(0, 200));

  check('Y deja claro que solo se toca lo de la papelera',
    dialogo.toLowerCase().includes('solo se toca lo que está en la papelera'),
    dialogo.replace(/\n+/g, ' | ').slice(0, 200));

  await page.locator('.modal button', { hasText: 'Vaciar la papelera' }).last().click();
  await page.waitForTimeout(2000);

  check('Después de vaciar, la papelera queda vacía',
    (await page.locator('text=La papelera está vacía').count()) === 1
    || !(await page.locator('body').innerText()).includes('plano-viejo.pdf'),
    (await page.locator('body').innerText()).includes('plano-viejo.pdf') ? 'sigue ahí' : 'vacía');

  /*
    Y LO QUE IMPORTA DE VERDAD: el archivo VIVO sigue ahí. Se comprueba
    en el almacén simulado, no en la pantalla, porque la pantalla podría
    enseñarlo estando borrado.
  */
  check('Y EL ARCHIVO VIVO SIGUE AHÍ, intacto',
    db.documents.some((d) => d.id === 'd-vivo' && !d.deleted_at),
    `${db.documents.length} documentos quedan`);

  check('Mientras que lo de la papelera ya no está',
    !db.documents.some((d) => d.deleted_at));

  check('Ni un error de programación', errores.length === 0, errores.join(' | '));
  check('Ni un error en la consola', consola.length === 0, consola.join(' | '));

  // ============ Y DESDE EL LADO DEL TRABAJADOR ============
  const movil = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await stubSupabase(movil, { db, getUser: () => WORKER });
  const suya = await movil.newPage();
  const erroresW = [];
  suya.on('pageerror', (e) => erroresW.push(e.message));

  await signIn(suya, PORT, WORKER.username);
  await suya.waitForTimeout(800);

  /*
    MEJORA 1 · LA SEGUNDA MITAD: pedir material desde un parte que NO
    tiene proyecto. Antes devolvía «este parte todavía no tiene
    proyecto» y había que salirse del parte.
  */
  await suya.goto(`http://localhost:${PORT}/#/t/partes/r1`, { waitUntil: 'networkidle' });
  await suya.waitForTimeout(1500);

  await suya.locator('button', { hasText: 'Falta material' }).first().click();
  await suya.locator('.modal').waitFor({ timeout: 10000 });
  await suya.locator('#mat-req').fill('Faltan tornillos M8');
  // «Mandar y adjuntar»: manda igual, y además abre el panel de
  // archivos. El botón de siempre —«Enviar aviso»— no abre nada, para
  // que quien solo quería avisar vuelva a su parte sin estorbos.
  await suya.locator('button', { hasText: 'Mandar y adjuntar' }).click();
  await suya.waitForTimeout(2000);

  const creada = db.material_requests.find((r) => r.body === 'Faltan tornillos M8');
  check('Pedir material desde un parte SIN PROYECTO ya no da error',
    Boolean(creada), `${db.material_requests.length} peticiones`);

  check('Y la petición queda sin proyecto, no se inventa uno',
    creada ? creada.project_id === null : false,
    creada ? String(creada.project_id) : '(no se creó)');

  check('El parte queda marcado como «falta material»',
    db.work_reports.find((r) => r.id === 'r1')?.needs_material === true);

  check('Y se le ofrece adjuntar algo a la petición recién enviada',
    (await suya.locator('.modal', { hasText: 'Adjuntar a la petición' }).count()) === 1,
    (await suya.locator('.modal').first().innerText().catch(() => '(sin modal)'))
      .replace(/\n+/g, ' | ').slice(0, 160));

  await suya.locator('.modal button', { hasText: 'Listo' }).click().catch(() => undefined);
  await suya.waitForTimeout(500);

  // Y a la papelera de administración no llega por ningún camino.
  await suya.goto(`http://localhost:${PORT}/#/admin/configuracion`, { waitUntil: 'networkidle' });
  await suya.waitForTimeout(1200);
  check('Un trabajador no entra en Configuración',
    !suya.url().includes('/admin/configuracion'), suya.url());

  check('Sin que se le rompa nada', erroresW.length === 0, erroresW.join(' | '));

  await movil.close();

  report('PACK 4 · PETICIONES, FILTROS, ACTIVIDAD Y PAPELERA');
} finally {
  await browser.close();
  server.close();
}
