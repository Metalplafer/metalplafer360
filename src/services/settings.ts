import { supabase, unwrap } from '@/lib/supabase';
import { Aviso } from '@/lib/errors';
import type { AppSettings, Profile, UserLastSignIn, UserRole } from '@/types/db';

export interface Counter { prefix: string; year: number; last_value: number }
export interface StorageUsage {
  tipo: string; archivos: number; bytes: number; en_papelera: number; bytes_papelera: number;
}

/**
 * UNA LÍNEA DEL RESUMEN DE ESPACIO.
 *
 * «cuota_bytes» en null quiere decir SIN DECLARAR, y entonces no hay
 * porcentaje ni espacio libre que enseñar. «medido» dice si la cifra la
 * hemos medido nosotros o nos la han declarado.
 */
export interface StorageSummaryRow {
  concepto: string;
  usado_bytes: number | null;
  cuota_bytes: number | null;
  libre_bytes: number | null;
  porcentaje: number | null;
  nivel: 'bien' | 'atencion' | 'critico' | 'sin_cuota' | null;
  medido: boolean;
  detalle: string;
}

/**
 * CUÁNTO OCUPA CADA COSA Y CUÁNTO CABE.
 *
 * Los archivos, la base de datos y las copias van SEPARADOS: tienen
 * cuotas distintas y las copias ni siquiera ocupan en Supabase, así que
 * sumarlos en una sola barra daría un porcentaje falso.
 */
export async function storageSummary() {
  return unwrap(await supabase.rpc('storage_summary')) as unknown as StorageSummaryRow[];
}

/**
 * DECLARAR A MANO cuánto espacio hay contratado.
 *
 * Mandar null BORRA la cuota, y es la manera de decir «ya no me fío de
 * este dato»: mejor sin declarar que con una cifra que nadie ha
 * comprobado.
 */
export async function saveStorageQuota(
  storageMb: number | null, dbMb: number | null, nota: string | null,
) {
  return unwrap(await supabase.rpc('save_storage_quota', {
    p_storage_mb: storageMb, p_db_mb: dbMb, p_nota: nota,
  })) as unknown as AppSettings;
}

export async function getSettings() {
  return unwrap(
    await supabase.from('app_settings').select('*').eq('id', 1).single(),
  ) as AppSettings;
}

export async function setCompany(company: Record<string, string>) {
  return unwrap(await supabase.rpc('set_company', { p_company: company })) as unknown as AppSettings;
}

export async function setBackupSettings(backup: Record<string, unknown>, retentionDays?: number) {
  return unwrap(await supabase.rpc('set_backup_settings', {
    p_backup: backup, p_retention_days: retentionDays ?? null,
  })) as unknown as AppSettings;
}

export async function setMaxFileMb(mb: number) {
  return unwrap(await supabase.rpc('set_max_file_mb', { p_mb: mb })) as unknown as AppSettings;
}

/** Preferencias de pantalla de quien ha iniciado sesión. */
export async function setPreferences(prefs: Record<string, unknown>) {
  return unwrap(await supabase.rpc('set_preferences', { p_prefs: prefs })) as Record<string, unknown>;
}

// ---------------------------------------------------------------------
// Numeración
// ---------------------------------------------------------------------

export async function listCounters() {
  return unwrap(
    await supabase.from('code_counters').select('*')
      .order('year', { ascending: false }).order('prefix'),
  ) as Counter[];
}

export async function setCounter(prefix: string, year: number, value: number) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Aviso('El número tiene que ser un entero mayor o igual que cero.');
  }
  unwrap(await supabase.rpc('set_counter', { p_prefix: prefix, p_year: year, p_value: value }));
}

// ---------------------------------------------------------------------
// Almacenamiento
// ---------------------------------------------------------------------

export async function storageUsage() {
  return unwrap(await supabase.from('storage_usage').select('*').order('tipo')) as StorageUsage[];
}

// ---------------------------------------------------------------------
// Personas
// ---------------------------------------------------------------------

/**
 * Las personas, con sus datos de contacto. Se lee por «profiles_full»:
 * el teléfono, el correo y las preferencias no se conceden sobre la
 * tabla, y esta vista los devuelve a quien le corresponde (cada uno los
 * suyos, administración los de todos).
 */
export async function listAllPeople() {
  return unwrap(
    await supabase.from('profiles_full').select('*').order('role').order('full_name'),
  ) as Profile[];
}

/**
 * La última ACTIVIDAD de cada persona, en UNA consulta para toda la
 * lista: no una por empleado.
 *
 * Se piden las dos fechas porque son cosas distintas y conviene no
 * confundirlas:
 *
 *   · «last_activity_at» es cuándo usó la aplicación por última vez, y
 *     es lo que enseña la pantalla;
 *   · «last_sign_in_at» es cuándo escribió su contraseña, que con
 *     sesiones de semanas no dice gran cosa. Se sigue trayendo porque
 *     es barato y porque es la única pista de alguien que todavía no ha
 *     hecho nada.
 *
 * La vista se la devuelve entera a administración y, a cualquier otra
 * persona, solo la suya.
 */
export async function listLastSignIns() {
  return unwrap(
    await supabase.from('user_last_sign_in')
      .select('user_id, last_sign_in_at, last_activity_at, last_action_at, last_action_label'),
  ) as UserLastSignIn[];
}

/** Vuelve a leer la ficha completa después de cambiarla. */
async function readPerson(id: string) {
  return unwrap(
    await supabase.from('profiles_full').select('*').eq('id', id).single(),
  ) as Profile;
}

/** Cambiar el rol o desactivar a alguien: lo permiten las políticas de la base de datos. */
export async function setRole(id: string, role: UserRole) {
  unwrap(await supabase.from('profiles').update({ role }).eq('id', id).select('id').single());
  return readPerson(id);
}

export async function setActive(id: string, active: boolean) {
  unwrap(await supabase.from('profiles').update({ active }).eq('id', id).select('id').single());
  return readPerson(id);
}

export async function renamePerson(id: string, fullName: string, phone: string | null) {
  const name = fullName.trim();
  if (!name) throw new Aviso('El nombre no puede quedar vacío.');
  unwrap(await supabase.from('profiles')
    .update({ full_name: name, phone }).eq('id', id).select('id').single());
  return readPerson(id);
}

/**
 * Alta de un trabajador y cambio de contraseña.
 *
 * Esto NO se puede hacer desde el navegador: hace falta la clave de
 * servidor de Supabase, que jamás sale de allí. La aplicación se lo pide
 * a una función del servidor, que comprueba que quien lo pide es
 * administración antes de hacer nada.
 */
export interface NewUser {
  full_name: string;
  username: string;
  password: string;
  phone?: string;
  role?: UserRole;
}

async function callAdminUsers(action: string, payload: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: { action, ...payload },
  });
  if (error) {
    throw new Aviso(
      'No se ha podido crear el usuario desde aquí. Hace falta tener publicada la función '
      + '«admin-users» en Supabase (está explicado en la guía de puesta en marcha). '
      + 'Mientras tanto, los usuarios se crean desde el panel de Supabase.',
    );
  }
  const result = data as { ok?: boolean; message?: string };
  if (result && result.ok === false) throw new Aviso(result.message ?? 'No se ha podido completar.');
  return result;
}

export async function createWorker(user: NewUser) {
  if (!user.full_name.trim()) throw new Aviso('Escribe el nombre de la persona.');
  if (!/^[a-z0-9._-]{3,30}$/i.test(user.username.trim())) {
    throw new Aviso('El usuario solo puede tener letras, números, puntos o guiones (mínimo 3).');
  }
  if (user.password.length < 8) throw new Aviso('La contraseña debe tener al menos 8 caracteres.');
  return callAdminUsers('create', {
    full_name: user.full_name.trim(),
    username: user.username.trim().toLowerCase(),
    password: user.password,
    phone: user.phone?.trim() || null,
    role: user.role ?? 'worker',
  });
}

export async function resetPassword(id: string, password: string) {
  if (password.length < 8) throw new Aviso('La contraseña debe tener al menos 8 caracteres.');
  return callAdminUsers('password', { id, password });
}

/**
 * El margen entre proyectos, en días laborables libres.
 * Vale de aquí en adelante: no mueve lo que ya esté colocado.
 */
export async function setGapDays(days: number) {
  return unwrap(await supabase.rpc('set_gap_days', { p_days: days })) as unknown as AppSettings;
}

/**
 * MEJORA 4.2 · LOS COLORES DEL CALENDARIO, PARA TODA LA EMPRESA.
 *
 * Se manda el conjunto COMPLETO de los que están cambiados, no un
 * parche: mandar uno menos es quitarlo, y mandar un objeto vacío vuelve
 * a los colores de siempre. Así no hace falta inventar una manera de
 * decir «borra este».
 *
 * No va en «set_preferences» —que son las preferencias de CADA
 * persona— porque el objetivo es justamente que los vean los demás.
 */
export async function setCalendarColors(colors: Record<string, string>) {
  return unwrap(await supabase.rpc('set_calendar_colors', {
    p_colors: colors,
  })) as unknown as AppSettings;
}
