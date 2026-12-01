/**
 * METALPLAFER360 · PACK 5 · TRAMOS, EVENTOS DE VARIOS DÍAS Y MENCIONES
 *
 * Comprueba, pulsando lo que pulsa una persona:
 *
 *   · MEJORA 1 · que desde el calendario se añade un segundo periodo de
 *     fabricación SIN borrar el primero; que cada uno es su propia
 *     pastilla; que los días del hueco siguen libres; que editar o
 *     quitar uno no toca a los demás; y que la ficha del proyecto los
 *     enseña todos;
 *   · MEJORA 2 · que un evento «Otros» puede durar varios días, cruzar
 *     el fin de semana, editarse y borrarse, sin duplicarse;
 *   · MEJORA 3 · que «Otros» viene marcado al abrir el calendario, y
 *     que se puede apagar y volver a encender;
 *   · MEJORA 4 · que la notificación de una mención abre el elemento,
 *     baja hasta el comentario y lo destaca; que funciona con una
 *     notificación ya leída; y que si el comentario no está, lo dice.
 */
import {
  ADMIN, WORKER, YEAR, buildApp, createChecker, createDb, launchBrowser,
  serveApp, signIn, stubSupabase,
} from './fake-supabase.mjs';

const PORT = 4212;
const HOY = new Date().toISOString().slice(0, 10);

/** Un lunes de la rejilla del mes que se está mirando, siempre dentro. */
const LUNES = (() => {
  const d = new Date(`${HOY}T12:00:00`);
  d.setDate(1);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 14);
  return d.toISOString().slice(0, 10);
})();
const mas = (dia, n) => {
  const d = new Date(`${dia}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

buildApp();
const server = await serveApp(PORT);
const { check, report } = createChecker();
const limpio = (s) => s.replace(/ /g, ' ');

const proyecto = (extra) => ({
  contact_id: null, source_ficha_id: null, description: null, measures: null, finish: null,
  location: null, address: null, observations: null, budget_amount: 6400,
  advance_amount: null, phase: 'fabricacion', no_assembly: false,
  billing_status: 'por_facturar', finished_at: null, archived_at: null, is_demo: false,
  invoiced_amount: null, invoiced_on: null, work_id: null, autoplan: false,
  fab_start: null, fab_end: null, mont_start: null, mont_end: null,
  fab_workers: 1, mont_workers: 1, fab_manual: false, mont_manual: false,
  fab_note: null, mont_note: null, budget_hours_fab: 24, budget_hours_mont: 8,
  created_at: '2026-05-02T09:00:00Z', updated_at: '2026-05-02T09:00:00Z', ...extra,
});

const db = createDb({
  clients: [
    { id: 'c1', kind: 'empresa', name: 'Comunidad Calle Mayor 25', tax_id: 'B61234567',
      phone: '600111222', email: null, address: 'Calle Mayor 25', city: 'Sabadell',
      postal_code: '08201', notes: null, active: true, archived_at: null, is_demo: false,
      created_at: '2026-03-01T09:00:00Z', updated_at: '2026-03-01T09:00:00Z' },
  ],
  projects: [
    // Con un primer periodo de fabricación ya puesto: el lunes y los dos
    // días siguientes. El segundo se añade desde la pantalla.
    proyecto({ id: 'p1', code: `PROY-${YEAR}-001`, client_id: 'c1',
               name: 'Barandilla de la escalera',
               fab_start: LUNES, fab_end: mas(LUNES, 2), fab_manual: true,
               fab_note: 'Primera tanda' }),
    proyecto({ id: 'p2', code: `PROY-${YEAR}-002`, client_id: 'c1',
               name: 'Puerta del garaje' }),
  ],
  project_workers: [{ project_id: 'p1', worker_id: WORKER.id }],
  calendar_notes: [
    { id: 'cn1', day: mas(LUNES, 1), end_day: null, title: 'Revisión de la plegadora',
      detail: 'La de 3 metros', project_id: null, created_by: ADMIN.id, is_demo: false,
      created_at: HOY, updated_at: HOY },
  ],
  comments: [
    { id: 'cm1', ficha_id: null, project_id: 'p1', order_id: null, report_id: null,
      work_id: null, author_id: WORKER.id, target_worker_id: null,
      body: 'Primer comentario, el de arriba', is_demo: false,
      created_at: '2026-11-01T09:00:00Z' },
    { id: 'cm2', ficha_id: null, project_id: 'p1', order_id: null, report_id: null,
      work_id: null, author_id: WORKER.id, target_worker_id: null,
      body: 'Segundo comentario, para hacer sitio', is_demo: false,
      created_at: '2026-11-02T09:00:00Z' },
    { id: 'cm3', ficha_id: null, project_id: 'p1', order_id: null, report_id: null,
      work_id: null, author_id: WORKER.id, target_worker_id: null,
      body: 'Salvi, confirma las medidas antes de seguir', is_demo: false,
      created_at: '2026-11-03T09:00:00Z' },
  ],
  comment_mentions: [{ comment_id: 'cm3', user_id: ADMIN.id, created_at: '2026-11-03T09:00:00Z' }],
  notifications: [
    // La de la mención: lleva el comentario Y el proyecto. Sin leer.
    { id: 'n1', user_id: ADMIN.id, kind: 'comentario', title: 'Juan Ortega te ha mencionado',
      body: 'Salvi, confirma las medidas antes de seguir', order_id: null, report_id: null,
      ficha_id: null, project_id: 'p1', work_id: null, comment_id: 'cm3',
      read_at: null, is_demo: false, created_at: '2026-11-03T09:00:00Z' },
    // Otra mención YA LEÍDA, que tiene que seguir siendo pulsable.
    { id: 'n2', user_id: ADMIN.id, kind: 'comentario', title: 'Juan Ortega te ha mencionado',
      body: 'Segundo comentario, para hacer sitio', order_id: null, report_id: null,
      ficha_id: null, project_id: 'p1', work_id: null, comment_id: 'cm2',
      read_at: '2026-11-04T09:00:00Z', is_demo: false, created_at: '2026-11-02T09:00:00Z' },
    // Y una cuyo comentario ya no existe: tiene que abrir el proyecto y
    // decir que el comentario no está.
    { id: 'n3', user_id: ADMIN.id, kind: 'comentario', title: 'Alguien te mencionó',
      body: 'En un comentario que ya no está', order_id: null, report_id: null,
      ficha_id: null, project_id: 'p1', work_id: null, comment_id: 'cm-borrado',
      read_at: null, is_demo: false, created_at: '2026-11-05T09:00:00Z' },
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

  // ============ MEJORA 3 · «OTROS» VIENE MARCADO ============
  await page.goto(`http://localhost:${PORT}/#/admin/calendario`, { waitUntil: 'networkidle' });
  await page.locator('.cal-grid, .cal-semana').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(900);

  const chipOtros = page.locator('.leyenda [aria-pressed], .cal-leyenda [aria-pressed], [aria-pressed]')
    .filter({ hasText: 'Otros' }).first();

  check('Al abrir el calendario, «Otros» ya viene marcado',
    (await chipOtros.getAttribute('aria-pressed')) === 'true',
    `aria-pressed=${await chipOtros.getAttribute('aria-pressed')}`);

  check('Y el evento «Otros» se ve sin tocar nada',
    (await page.locator('.cal-event', { hasText: 'Revisión de la plegadora' }).count()) >= 1,
    `${await page.locator('.cal-event', { hasText: 'Revisión de la plegadora' }).count()} pastillas`);

  check('Fabricación y montaje siguen marcados',
    (await page.locator('[aria-pressed="true"]').filter({ hasText: 'Fabricación' }).count()) === 1
    && (await page.locator('[aria-pressed="true"]').filter({ hasText: 'Montaje' }).count()) === 1);

  // Se puede apagar y volver a encender, que es lo que se pidió conservar.
  await chipOtros.click();
  await page.waitForTimeout(700);
  check('Se puede apagar «Otros» y deja de verse',
    (await page.locator('.cal-event', { hasText: 'Revisión de la plegadora' }).count()) === 0);

  await chipOtros.click();
  await page.waitForTimeout(700);
  check('Y volver a encenderlo',
    (await page.locator('.cal-event', { hasText: 'Revisión de la plegadora' }).count()) >= 1);

  // ============ MEJORA 1 · UN SEGUNDO PERIODO ============
  check('El proyecto llega con UN periodo de fabricación',
    db.project_spans.filter((s) => s.project_id === 'p1' && s.phase === 'fabricacion').length === 1,
    `${db.project_spans.length} tramos en total`);

  const SEGUNDO = mas(LUNES, 8);
  const celda = page.locator('.cal-day',
    { has: page.locator(`[aria-label="Planificar trabajo el ${SEGUNDO}"]`) });
  await celda.locator('.cal-nuevo').click();
  await page.locator('.modal').waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);

  check('La ventana dice qué periodos tiene ya ese proyecto',
    (await page.locator('.modal').innerText()).includes('Primera tanda')
    || (await page.locator('.pl-tramos').count()) === 0,
    limpio(await page.locator('.modal').innerText()).replace(/\n+/g, ' | ').slice(0, 200));

  await page.locator('.modal .chip', { hasText: 'Fabricación' }).click();
  await page.locator('.modal select[aria-label^="Proyecto"]').selectOption('p1');
  await page.waitForTimeout(700);

  check('Y enseña el periodo que ya hay, con su observación',
    (await page.locator('.pl-tramos').innerText()).includes('Primera tanda'),
    limpio(await page.locator('.pl-tramos').innerText()).replace(/\n+/g, ' | '));

  await page.locator('#pl-hasta').fill(mas(SEGUNDO, 2));
  await page.locator('#pl-nota').fill('Segunda tanda');
  await page.locator('.modal-foot button.btn-primary').click();
  await page.waitForTimeout(1500);

  /*
    LA COMPROBACIÓN QUE DA SENTIDO AL PACK: ahora hay DOS periodos, y el
    primero sigue donde estaba. Antes del Pack 5, guardar aquí MOVÍA el
    periodo que había.
  */
  const fab = db.project_spans
    .filter((s) => s.project_id === 'p1' && s.phase === 'fabricacion')
    .sort((a, b) => a.starts.localeCompare(b.starts));

  check('Guardar AÑADE un segundo periodo, no sustituye al primero',
    fab.length === 2,
    fab.map((s) => `${s.starts}→${s.ends}`).join(' | '));

  check('Y el primero sigue intacto, con su observación',
    fab[0]?.starts === LUNES && fab[0]?.ends === mas(LUNES, 2)
    && fab[0]?.note === 'Primera tanda',
    `${fab[0]?.starts}→${fab[0]?.ends} · ${fab[0]?.note}`);

  check('El segundo tiene sus fechas y su propia observación',
    fab[1]?.starts === SEGUNDO && fab[1]?.note === 'Segunda tanda',
    `${fab[1]?.starts}→${fab[1]?.ends} · ${fab[1]?.note}`);

  const p1 = db.projects.find((p) => p.id === 'p1');
  check('Y el espejo del proyecto es el sobre de los dos',
    p1.fab_start === LUNES && p1.fab_end === mas(SEGUNDO, 2),
    `${p1.fab_start} → ${p1.fab_end}`);

  // CADA PERIODO ES SU PROPIA PASTILLA, y los días del hueco siguen libres.
  await page.waitForTimeout(800);
  const pastillasP1 = page.locator('.cal-event', { hasText: `PROY-${YEAR}-001` });
  check('Cada periodo se pinta como una pastilla independiente',
    (await pastillasP1.count()) >= 2,
    `${await pastillasP1.count()} pastillas`);

  const diaHueco = page.locator('.cal-day',
    { has: page.locator(`[aria-label="Planificar trabajo el ${mas(LUNES, 5)}"]`) });
  check('Y los días del hueco NO salen ocupados por ese proyecto',
    (await diaHueco.locator('.cal-event', { hasText: `PROY-${YEAR}-001` }).count()) === 0,
    limpio(await diaHueco.innerText()).replace(/\n+/g, ' | ').slice(0, 120));

  // ============ MEJORA 1 · EDITAR Y QUITAR UNO SOLO ============
  await pastillasP1.last().click();
  await page.locator('.modal').waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);

  check('Al pulsar una pastilla se abre ESE periodo',
    (await page.locator('.modal h2, .modal .modal-title').first().innerText())
      .toLowerCase().includes('tramo'),
    await page.locator('.modal h2, .modal .modal-title').first().innerText());

  check('Y desde ahí se puede ir al proyecto',
    (await page.locator('.modal a', { hasText: `PROY-${YEAR}-001` }).count()) === 1);

  await page.locator('#pl-desde').fill(mas(SEGUNDO, 1));
  await page.locator('#pl-hasta').fill(mas(SEGUNDO, 3));
  await page.locator('.modal-foot button.btn-primary').click();
  await page.waitForTimeout(1500);

  const fab2 = db.project_spans
    .filter((s) => s.project_id === 'p1' && s.phase === 'fabricacion')
    .sort((a, b) => a.starts.localeCompare(b.starts));
  check('Editar un periodo lo cambia solo a él',
    fab2.length === 2 && fab2[1].starts === mas(SEGUNDO, 1)
    && fab2[0].starts === LUNES && fab2[0].ends === mas(LUNES, 2),
    fab2.map((s) => `${s.starts}→${s.ends}`).join(' | '));

  // Y quitarlo deja el otro en pie.
  await page.locator('.cal-event', { hasText: `PROY-${YEAR}-001` }).last().click();
  await page.locator('.modal').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  await page.locator('.modal-foot button', { hasText: 'Quitar' }).click();
  await page.waitForTimeout(600);
  await page.locator('.modal-backdrop button', { hasText: 'Quitar el tramo' }).last().click();
  await page.waitForTimeout(1500);

  const fab3 = db.project_spans.filter((s) => s.project_id === 'p1' && s.phase === 'fabricacion');
  check('Quitar un periodo deja el otro en pie',
    fab3.length === 1 && fab3[0].starts === LUNES,
    fab3.map((s) => `${s.starts}→${s.ends}`).join(' | ') || '(ninguno)');

  // ============ MEJORA 1 · LA FICHA DEL PROYECTO ============
  await page.goto(`http://localhost:${PORT}/#/admin/proyectos/p1`, { waitUntil: 'networkidle' });
  await page.locator('.panel:has(h2:text-is("Planificación"))').waitFor({ timeout: 15000 });
  await page.waitForTimeout(900);

  check('La ficha del proyecto ofrece añadir un periodo',
    (await page.locator('button[aria-label="Añadir un periodo de fabricación"]').count()) === 1);

  // Se añade uno desde la propia ficha, que es lo que se pidió poder ver ahí.
  await page.locator('button[aria-label="Añadir un periodo de fabricación"]').click();
  await page.locator('.modal').waitFor({ timeout: 10000 });
  await page.locator('.modal select[aria-label^="Proyecto"]').selectOption('p1');
  await page.locator('#pl-desde').fill(mas(LUNES, 14));
  await page.locator('#pl-hasta').fill(mas(LUNES, 15));
  await page.locator('#pl-nota').fill('Tanda de la ficha');
  await page.locator('.modal-foot button.btn-primary').click();
  await page.waitForTimeout(1600);

  const plan = limpio(await page.locator('.panel:has(h2:text-is("Planificación"))').innerText());
  check('Y la ficha enseña LOS DOS periodos de fabricación',
    plan.includes('Primera tanda') && plan.includes('Tanda de la ficha'),
    plan.replace(/\n+/g, ' | ').slice(0, 240));

  check('Con un lápiz para editar cada uno por separado',
    (await page.locator('.plan-tramos button[aria-label^="Editar el tramo"]').count()) === 2,
    `${await page.locator('.plan-tramos button[aria-label^="Editar el tramo"]').count()} lápices`);

  // Con dos periodos, el editor antiguo de «un tramo por fase» se retira.
  check('Y con dos periodos ya no se ofrece el editor de un solo tramo',
    (await page.locator('button[aria-label="Editar las fechas de fabricación"]').count()) === 0);

  // ============ MEJORA 2 · UN EVENTO DE VARIOS DÍAS ============
  await page.goto(`http://localhost:${PORT}/#/admin/calendario`, { waitUntil: 'networkidle' });
  await page.locator('.cal-grid, .cal-semana').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);

  await page.locator('button', { hasText: 'Nuevo evento' }).click();
  await page.locator('.modal').waitFor({ timeout: 10000 });

  check('El formulario de «Otros» pide desde y hasta',
    (await page.locator('#cal-dia').count()) === 1
    && (await page.locator('#cal-hasta').count()) === 1);

  const VIERNES = mas(LUNES, 4);
  await page.locator('#cal-dia').fill(VIERNES);
  await page.locator('#cal-hasta').fill(mas(VIERNES, 3));
  await page.locator('#cal-titulo').fill('Cierre de instalaciones');
  await page.locator('.modal button', { hasText: 'Guardar' }).click();
  await page.waitForTimeout(1500);

  const cierre = db.calendar_notes.find((n) => n.title === 'Cierre de instalaciones');
  check('Un evento de varios días guarda su fecha de final',
    cierre?.day === VIERNES && cierre?.end_day === mas(VIERNES, 3),
    `${cierre?.day} → ${cierre?.end_day}`);

  check('Y no se ha duplicado',
    db.calendar_notes.filter((n) => n.title === 'Cierre de instalaciones').length === 1);

  await page.waitForTimeout(700);
  check('Sale en el calendario cruzando el fin de semana',
    (await page.locator('.cal-event', { hasText: 'Cierre de instalaciones' }).count()) >= 1,
    `${await page.locator('.cal-event', { hasText: 'Cierre de instalaciones' }).count()} pastillas`);

  // Editarlo cambia EL MISMO evento.
  await page.locator('.cal-event', { hasText: 'Cierre de instalaciones' }).first().click();
  await page.locator('.modal').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);

  check('Al abrirlo trae sus dos fechas',
    (await page.locator('#cal-dia').inputValue()) === VIERNES
    && (await page.locator('#cal-hasta').inputValue()) === mas(VIERNES, 3),
    `${await page.locator('#cal-dia').inputValue()} → ${await page.locator('#cal-hasta').inputValue()}`);

  await page.locator('#cal-hasta').fill(mas(VIERNES, 1));
  await page.locator('.modal button', { hasText: 'Guardar' }).click();
  await page.waitForTimeout(1500);

  check('Editarlo cambia el mismo evento, sin crear copias',
    db.calendar_notes.filter((n) => n.title === 'Cierre de instalaciones').length === 1
    && db.calendar_notes.find((n) => n.title === 'Cierre de instalaciones')?.end_day
       === mas(VIERNES, 1),
    db.calendar_notes.find((n) => n.title === 'Cierre de instalaciones')?.end_day);

  // Y se borra, con confirmación.
  await page.locator('.cal-event', { hasText: 'Cierre de instalaciones' }).first().click();
  await page.locator('.modal').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  await page.locator('.modal button', { hasText: 'Quitar' }).first().click();
  await page.waitForTimeout(600);
  await page.locator('.modal-backdrop button', { hasText: 'Quitar' }).last().click();
  await page.waitForTimeout(1200);

  check('Y se borra',
    db.calendar_notes.filter((n) => n.title === 'Cierre de instalaciones').length === 0);

  // ============ MEJORA 4 · DE LA MENCIÓN AL COMENTARIO ============
  await page.locator('.bell-wrap button').first().click();
  await page.locator('.notice-list').waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);

  check('El aviso de una mención es pulsable',
    (await page.locator('.notice-list li', { hasText: 'te ha mencionado' })
      .first().locator('.notice-link').count()) === 1);

  await page.locator('.notice-list li', { hasText: 'confirma las medidas' })
    .first().locator('.notice-link').click();
  await page.waitForTimeout(1800);

  check('Abre el elemento del comentario',
    page.url().includes('/admin/proyectos/p1'), page.url());

  check('Y la dirección lleva el comentario concreto',
    page.url().includes('comentario=cm3'), page.url());

  const destacado = page.locator('.comment.destacado');
  check('El comentario mencionado queda destacado',
    (await destacado.count()) === 1,
    `${await destacado.count()} destacados`);

  check('Y es EL comentario de la mención, no el primero de la lista',
    (await destacado.innerText()).includes('confirma las medidas'),
    limpio(await destacado.innerText()).replace(/\n+/g, ' | ').slice(0, 120));

  check('Que no era el primero: hay comentarios por encima',
    (await page.locator('.comment').count()) >= 3,
    `${await page.locator('.comment').count()} comentarios`);

  // UNA NOTIFICACIÓN YA LEÍDA funciona igual.
  await page.locator('.bell-wrap button').first().click();
  await page.locator('.notice-list').waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await page.locator('.notice-list li', { hasText: 'para hacer sitio' })
    .first().locator('.notice-link').click();
  await page.waitForTimeout(1800);

  check('Una notificación YA LEÍDA también lleva a su comentario',
    page.url().includes('comentario=cm2')
    && (await page.locator('.comment.destacado').innerText()).includes('para hacer sitio'),
    page.url());

  // Y SI EL COMENTARIO NO ESTÁ, se dice.
  await page.locator('.bell-wrap button').first().click();
  await page.locator('.notice-list').waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await page.locator('.notice-list li', { hasText: 'que ya no está' })
    .first().locator('.notice-link').click();
  await page.waitForTimeout(1800);

  check('Si el comentario ya no está, abre el elemento igual',
    page.url().includes('/admin/proyectos/p1'), page.url());

  check('Y lo dice con un mensaje, sin romper nada',
    (await page.locator('.panel:has(h2:text-is("Comentarios"))').innerText())
      .includes('ya no está disponible'),
    limpio(await page.locator('.panel:has(h2:text-is("Comentarios"))').innerText())
      .replace(/\n+/g, ' | ').slice(0, 160));

  check('Y no destaca ningún comentario que no sea',
    (await page.locator('.comment.destacado').count()) === 0);

  check('Ni un error de programación', errores.length === 0, errores.join(' | '));
  check('Ni un error en la consola', consola.length === 0, consola.join(' | '));

  // ============ Y DESDE EL LADO DEL TRABAJADOR ============
  const movil = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await stubSupabase(movil, { db, getUser: () => WORKER });
  const suya = await movil.newPage();
  const erroresW = [];
  suya.on('pageerror', (e) => erroresW.push(e.message));

  await signIn(suya, PORT, WORKER.username);
  await suya.waitForTimeout(900);

  await suya.goto(`http://localhost:${PORT}/#/t/proyectos/p1`, { waitUntil: 'networkidle' });
  await suya.waitForTimeout(1500);

  /*
    LO QUE IMPORTA PARA QUIEN VA A LA OBRA: el proyecto tiene dos
    periodos con un hueco de cinco días. Las columnas antiguas dicen
    «del lunes al lunes siguiente», y presentarse el día del hueco es
    exactamente el error que esto evita.
  */
  const suyo = limpio(await suya.locator('body').innerText());
  check('El trabajador ve que su proyecto va en VARIOS periodos',
    suyo.includes('varios periodos') || suyo.includes('2 periodos'),
    suyo.replace(/\n+/g, ' | ').slice(0, 220));

  check('Y su calendario no le ofrece planificar nada',
    (await suya.locator('.cal-nuevo').count()) === 0);

  check('Sin que se le rompa nada', erroresW.length === 0, erroresW.join(' | '));

  await movil.close();

  report('PACK 5 · TRAMOS, EVENTOS DE VARIOS DÍAS Y MENCIONES');
} finally {
  await browser.close();
  server.close();
}
