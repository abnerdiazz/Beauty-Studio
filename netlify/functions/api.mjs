// Beauty Studio · API (Netlify Functions + Netlify Blobs)
// Cuentas de clientas, reservas, cancelaciones y panel de la dueña.
//
// Variables de entorno (Netlify > Project configuration > Environment variables):
//   AGENDA_PASSWORD  contraseña de la dueña (obligatoria)
//   AGENDA_USER      usuario de la dueña (opcional, por defecto: duena)
//   SESSION_SECRET   texto largo y aleatorio para firmar sesiones (recomendada)
//
// Las contraseñas de las clientas se guardan cifradas (scrypt) y nunca se devuelven.

import crypto from 'node:crypto';

/* ------------------------------------------------------------------ */
/* Almacén (Netlify Blobs). En las pruebas se reemplaza por uno en memoria. */
/* ------------------------------------------------------------------ */
let storeFactory = null;
export function __setStoreFactory(f) { storeFactory = f; }

const stores = new Map();
async function open(name) {
  if (storeFactory) return storeFactory(name);
  if (!stores.has(name)) {
    const { getStore } = await import('@netlify/blobs');
    stores.set(name, getStore({ name, consistency: 'strong' }));
  }
  return stores.get(name);
}
const db = {
  async get(name, key) { return (await open(name)).get(key, { type: 'json' }); },
  async set(name, key, value) { return (await open(name)).setJSON(key, value); },
  // Crea la llave solo si no existe (operación atómica). Devuelve true si la creó.
  async claim(name, key, value) {
    const r = await (await open(name)).setJSON(key, value, { onlyIfNew: true });
    return !r || r.modified !== false;
  },
  async del(name, key) { return (await open(name)).delete(key); },
  async keys(name, prefix) {
    const r = await (await open(name)).list(prefix ? { prefix } : undefined);
    return (r.blobs || []).map(b => b.key);
  }
};

/* ------------------------------------------------------------------ */
/* Configuración y reglas del negocio                                    */
/* ------------------------------------------------------------------ */
const env = k => process.env[k] || '';
const plain = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase(); // «Dueña» = «duena»
const OWNER_USER = () => plain(env('AGENDA_USER') || 'duena');
const OWNER_PASS = () => env('AGENDA_PASSWORD');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const secret = () => env('SESSION_SECRET') || sha(`${OWNER_PASS()}|${env('AGENDA_API_TOKEN')}|bs-session-v2`);
const configured = () => !!(OWNER_PASS() || env('SESSION_SECRET'));

const SERVICIOS = ['Builder Gel', 'Soft Gel', 'Rubber', 'Polygel', 'Gel de construcción', 'Esmaltado semipermanente', 'Pedicure', 'Acrílico'];
const FORMAS = ['Almendras', 'Coffin', 'Cuadradas', 'Stiletto', 'Redondas'];
const TALLAS = ['1-S', '2-M', '3-L', '4-XL', '5-XXL', 'Más de 5', 'No sé mi talla'];
const SLOTS = new Set([480, 570, 660, 750, 840, 930, 1020, 1110, 1200, 1290, 1380]);
const MAX_BODY = 5_000_000;
const MAX_FOTOS = 3;
const MAX_FOTO_BYTES = 1_500_000;
const MAX_RESERVAS_POR_CLIENTA = 60;
const LIMA_OFFSET_H = -5;

const limaToday = () => new Date(Date.now() + LIMA_OFFSET_H * 3600e3).toISOString().slice(0, 10);
const addDaysISO = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const validISO = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

/* ------------------------------------------------------------------ */
/* Utilidades                                                            */
/* ------------------------------------------------------------------ */
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const fail = (status, error) => json(status, { error });
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const rid = n => crypto.randomBytes(n).toString('hex');

function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

/* Contraseñas (scrypt) */
function hashPassword(password, saltHex) {
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt: salt.toString('hex'), hash };
}
function checkPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  return safeEqual(hash, user.hash);
}

/* Sesiones (token firmado) */
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function readToken(req) {
  const h = req.headers.get('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const good = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  if (!safeEqual(sig, good)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (_) { return null; }
}
const issue = user => sign({
  sub: user.id, rol: user.rol, nombre: user.nombre, email: user.email || '', v: user.ver || 0,
  exp: Date.now() + (user.rol === 'duena' ? 12 : 24 * 30) * 3600e3
});
const publicUser = u => ({ id: u.id, nombre: u.nombre, email: u.email || '', rol: u.rol });

/* Límite de intentos fallidos (por cuenta y por IP) */
const WINDOW_MS = 15 * 60e3;
async function lockState(key, max) {
  const s = await db.get('intentos', key);
  if (!s || Date.now() - s.t > WINDOW_MS) return { locked: false, n: 0 };
  return { locked: s.n >= max, n: s.n };
}
async function addFailure(key) {
  const s = await db.get('intentos', key);
  const n = s && Date.now() - s.t <= WINDOW_MS ? s.n + 1 : 1;
  await db.set('intentos', key, { n, t: s && Date.now() - s.t <= WINDOW_MS ? s.t : Date.now() });
}
const clearFailures = key => db.del('intentos', key).catch(() => {});

/* ------------------------------------------------------------------ */
/* Cuentas                                                               */
/* ------------------------------------------------------------------ */
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

async function registro(body, ctx) {
  const nombre = clean(body.nombre, 60);
  const email = clean(body.email, 120).toLowerCase();
  const password = String(body.password || '');
  if (nombre.length < 2) return fail(400, 'Escribe tu nombre.');
  if (!EMAIL_RE.test(email)) return fail(400, 'Escribe un correo válido.');
  if (password.length < 8 || password.length > 100) return fail(400, 'La contraseña debe tener entre 8 y 100 caracteres.');

  const ipKey = 'ip-reg-' + sha(String(ctx.ip || 'x')).slice(0, 24);
  if ((await lockState(ipKey, 10)).locked) return fail(429, 'Demasiados intentos. Prueba más tarde.');
  await addFailure(ipKey); // cuenta cada alta; evita crear cuentas en masa

  if (await db.get('usuarios', 'email:' + email)) return fail(409, 'Ya existe una cuenta con ese correo. Inicia sesión.');
  const user = { id: rid(4), nombre, email, rol: 'cliente', creada: new Date().toISOString(), ...hashPassword(password) };
  await db.set('usuarios', 'email:' + email, user);
  return json(201, { token: issue(user), usuario: publicUser(user) });
}

async function login(body, ctx) {
  const usuario = clean(body.usuario, 120).toLowerCase();
  const password = String(body.password || '');
  if (!usuario || !password) return fail(400, 'Escribe tu correo y tu contraseña.');

  const ipKey = 'ip-login-' + sha(String(ctx.ip || 'x')).slice(0, 24);
  const idKey = 'id-login-' + sha(usuario).slice(0, 24);
  if ((await lockState(ipKey, 40)).locked || (await lockState(idKey, 8)).locked) {
    return fail(429, 'Demasiados intentos fallidos. Espera unos minutos y vuelve a intentar.');
  }
  const wrong = async () => { await addFailure(idKey); await addFailure(ipKey); return fail(401, 'Correo o contraseña incorrectos.'); };

  if (plain(usuario) === OWNER_USER()) {
    if (!OWNER_PASS()) return fail(503, 'El acceso del salón no está configurado (falta AGENDA_PASSWORD en Netlify).');
    if (!safeEqual(password, OWNER_PASS())) return wrong();
    await clearFailures(idKey);
    const duena = { id: 'duena', rol: 'duena', nombre: 'Dueña', email: '' };
    return json(200, { token: issue(duena), usuario: publicUser(duena) });
  }

  const user = await db.get('usuarios', 'email:' + usuario);
  if (!user) { hashPassword(password); return wrong(); } // tiempo parecido exista o no la cuenta
  if (!checkPassword(password, user)) return wrong();
  await clearFailures(idKey);
  return json(200, { token: issue(user), usuario: publicUser(user), debeCambiar: !!user.debeCambiar });
}

/* Cambiar la propia contraseña (clienta con sesión) */
async function cambiarClave(sess, body) {
  const actual = String(body.actual || ''), nueva = String(body.nueva || '');
  if (nueva.length < 8 || nueva.length > 100) return fail(400, 'La contraseña nueva debe tener entre 8 y 100 caracteres.');
  if (nueva === actual) return fail(400, 'La contraseña nueva debe ser distinta de la actual.');
  const idKey = 'id-login-' + sha(String(sess.email)).slice(0, 24);
  if ((await lockState(idKey, 8)).locked) return fail(429, 'Demasiados intentos fallidos. Espera unos minutos y vuelve a intentar.');
  const user = await db.get('usuarios', 'email:' + sess.email);
  if (!user) return fail(401, 'Tu sesión expiró. Inicia sesión de nuevo.');
  if (!checkPassword(actual, user)) { await addFailure(idKey); return fail(400, 'La contraseña actual no es correcta.'); }
  await clearFailures(idKey);
  Object.assign(user, hashPassword(nueva), { debeCambiar: false, ver: (user.ver || 0) + 1 });
  await db.set('usuarios', 'email:' + sess.email, user);
  return json(200, { token: issue(user), usuario: publicUser(user) });
}

/* Panel de la dueña: cuentas y restablecimiento */
async function listarCuentas() {
  const keys = await db.keys('usuarios');
  const us = (await Promise.all(keys.map(k => db.get('usuarios', k)))).filter(Boolean);
  us.sort((a, b) => String(b.creada).localeCompare(String(a.creada)));
  return json(200, { cuentas: us.map(u => ({ id: u.id, nombre: u.nombre, email: u.email, creada: u.creada, debeCambiar: !!u.debeCambiar })) });
}
const TEMP_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; // sin letras que se confunden (0 O l 1 I)
const tempPassword = () => Array.from({ length: 10 }, () => TEMP_ALPHABET[crypto.randomInt(TEMP_ALPHABET.length)]).join('');
async function restablecer(body) {
  const email = clean(body.email, 120).toLowerCase();
  const user = email ? await db.get('usuarios', 'email:' + email) : null;
  if (!user) return fail(404, 'No encontramos esa cuenta.');
  const temporal = tempPassword();
  Object.assign(user, hashPassword(temporal), { debeCambiar: true, ver: (user.ver || 0) + 1 });
  await db.set('usuarios', 'email:' + email, user);
  await clearFailures('id-login-' + sha(email).slice(0, 24));
  return json(200, { temporal, cuenta: { nombre: user.nombre, email: user.email } });
}

/* ------------------------------------------------------------------ */
/* Reservas                                                              */
/* ------------------------------------------------------------------ */
function parseFoto(dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_FOTO_BYTES) return null;
  const okMagic = (m[1] === 'jpeg' && buf[0] === 0xff && buf[1] === 0xd8) ||
    (m[1] === 'png' && buf.slice(1, 4).toString() === 'PNG') ||
    (m[1] === 'webp' && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP');
  return okMagic ? { mime: 'image/' + m[1], data: m[2] } : null;
}

function validarReserva(b) {
  const nombre = clean(b.nombre, 60);
  if (nombre.length < 2) return { error: 'Escribe tu nombre.' };
  const servicios = [...new Set((Array.isArray(b.servicios) ? b.servicios : []).map(s => clean(s, 40)))];
  if (!servicios.length || servicios.length > SERVICIOS.length || servicios.some(s => !SERVICIOS.includes(s))) return { error: 'Elige al menos un servicio válido.' };
  const diaISO = clean(b.dia_iso, 10);
  const hoy = limaToday();
  if (!validISO(diaISO) || diaISO < addDaysISO(hoy, -1) || diaISO > addDaysISO(hoy, 120)) return { error: 'Elige un día válido para tu cita.' };
  const minutos = [...new Set((Array.isArray(b.minutos) ? b.minutos : []).map(Number))].sort((a, c) => a - c);
  if (!minutos.length || minutos.length > 8 || minutos.some(m => !SLOTS.has(m))) return { error: 'Elige al menos un horario válido.' };
  if (minutos.length < servicios.length) return { error: 'Cada servicio necesita su propio horario.' };
  const necesitaDiseno = servicios.some(s => s !== 'Pedicure');
  const forma = clean(b.forma, 20), talla = clean(b.talla, 20);
  if (forma && !FORMAS.includes(forma)) return { error: 'Forma de uña no válida.' };
  if (talla && !TALLAS.includes(talla)) return { error: 'Talla no válida.' };
  if (necesitaDiseno && (!forma || !talla)) return { error: 'Elige la forma y la talla de uña.' };
  const telefono = String(b.telefono || '').replace(/\D/g, '');
  if (!/^519\d{8}$/.test(telefono)) return { error: 'Escribe un celular válido de 9 dígitos que empiece con 9.' };
  const fotosIn = Array.isArray(b.fotos) ? b.fotos : [];
  if (fotosIn.length > MAX_FOTOS) return { error: `Máximo ${MAX_FOTOS} fotos.` };
  const fotos = fotosIn.map(parseFoto);
  if (fotos.some(f => !f)) return { error: 'Una de las fotos no es válida o es demasiado pesada.' };
  return { value: { nombre, servicios, diaISO, minutos, forma, talla, telefono, fotos } };
}

const keyOf = id => `${id.split('_')[0]}/${id}`;
const sanitizeReserva = r => ({
  id: r.id, nombre: r.nombre, servicios: r.servicios, diaISO: r.diaISO, minutos: r.minutos,
  forma: r.forma, talla: r.talla, telefono: r.telefono, fotos: r.fotos, creada: r.creada,
  cancelada: !!r.cancelada, canceladaPor: r.canceladaPor || '', canceladaEn: r.canceladaEn || '',
  mensaje: r.mensaje || null
});

/* ------------------------------------------------------------------ */
/* Turnos (disponibilidad en tiempo real)                               */
/* Cada horario ocupado es una llave «día/minutos» que se crea de forma */
/* atómica: si dos clientas eligen el mismo a la vez, solo una lo gana.  */
/* ------------------------------------------------------------------ */
const turnoKey = (dia, m) => `${dia}/${m}`;

async function migrarTurnos() {
  if (await db.get('meta', 'turnos-v1')) return;
  const keys = await db.keys('reservas');
  for (const k of keys) {
    const r = await db.get('reservas', k);
    if (!r || r.cancelada) continue;
    for (const m of r.minutos || []) await db.claim('turnos', turnoKey(r.diaISO, m), { id: r.id });
  }
  await db.set('meta', 'turnos-v1', { en: new Date().toISOString() });
}

async function ocupadosDelDia(dia) {
  await migrarTurnos();
  const keys = await db.keys('turnos', dia + '/');
  return keys.map(k => Number(k.split('/')[1])).filter(m => SLOTS.has(m)).sort((a, b) => a - b);
}

async function disponibilidad(url) {
  const dia = clean(url.searchParams.get('dia'), 10);
  const hoy = limaToday();
  if (!validISO(dia) || dia < addDaysISO(hoy, -1) || dia > addDaysISO(hoy, 120)) return fail(400, 'Día no válido.');
  return json(200, { dia, ocupados: await ocupadosDelDia(dia) });
}

// Intenta apropiarse de todos los horarios; si alguno ya es de otra, deshace y devuelve cuáles.
async function tomarTurnos(dia, minutos, id) {
  await migrarTurnos();
  const tomados = [], ocupados = [];
  for (const m of minutos) {
    const k = turnoKey(dia, m);
    let ok = await db.claim('turnos', k, { id });
    if (!ok) {
      // ¿La dueña de ese turno canceló o ya no existe? Entonces se libera y se reintenta.
      const h = await db.get('turnos', k);
      const r = h && h.id ? await db.get('reservas', keyOf(h.id)) : null;
      if (!r || r.cancelada || !(r.minutos || []).includes(m) || r.diaISO !== dia) {
        await db.del('turnos', k);
        ok = await db.claim('turnos', k, { id });
      }
    }
    if (ok) tomados.push(m); else ocupados.push(m);
  }
  if (ocupados.length) {
    for (const m of tomados) await db.del('turnos', turnoKey(dia, m));
    return { ocupados };
  }
  return { ok: true };
}

async function liberarTurnos(r) {
  for (const m of r.minutos || []) {
    const k = turnoKey(r.diaISO, m);
    const h = await db.get('turnos', k);
    if (h && h.id === r.id) await db.del('turnos', k);
  }
}

async function crearReserva(sess, body) {
  const v = validarReserva(body);
  if (v.error) return fail(400, v.error);
  const propias = await db.keys('reservas', sess.sub + '/');
  if (propias.length >= MAX_RESERVAS_POR_CLIENTA) return fail(429, 'Llegaste al máximo de reservas guardadas. Cancela alguna o escríbenos por WhatsApp.');
  const id = `${sess.sub}_${rid(6)}`;
  const t = await tomarTurnos(v.value.diaISO, v.value.minutos, id);
  if (t.ocupados) {
    const lista = t.ocupados.map(m => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m >= 720 ? 'p. m.' : 'a. m.'}`).join(', ');
    return json(409, { error: `Ese horario ya fue tomado por otra clienta (${lista}). Elige otro, por favor.`, ocupados: t.ocupados });
  }
  const r = {
    id, uid: sess.sub, cuenta: { nombre: sess.nombre, email: sess.email },
    nombre: v.value.nombre, servicios: v.value.servicios, diaISO: v.value.diaISO, minutos: v.value.minutos,
    forma: v.value.forma, talla: v.value.talla, telefono: v.value.telefono, fotos: v.value.fotos.length,
    creada: new Date().toISOString(), cancelada: false, mensaje: null
  };
  for (let i = 0; i < v.value.fotos.length; i++) await db.set('fotos', `${id}/${i + 1}`, v.value.fotos[i]);
  try {
    await db.set('reservas', keyOf(id), r);
  } catch (e) {
    await liberarTurnos(r);
    throw e;
  }
  return json(201, { reserva: sanitizeReserva(r) });
}

async function listarMias(sess) {
  const keys = await db.keys('reservas', sess.sub + '/');
  const rs = (await Promise.all(keys.map(k => db.get('reservas', k)))).filter(Boolean);
  return json(200, { reservas: rs.map(sanitizeReserva) });
}

async function listarTodas() {
  const keys = await db.keys('reservas');
  const rs = [];
  for (let i = 0; i < keys.length; i += 25) {
    rs.push(...(await Promise.all(keys.slice(i, i + 25).map(k => db.get('reservas', k)))));
  }
  return json(200, {
    reservas: rs.filter(Boolean).map(r => ({ ...sanitizeReserva(r), cuenta: r.cuenta || null }))
  });
}

async function cargar(sess, id) {
  if (!/^[a-f0-9]{8}_[a-f0-9]{12}$/.test(id) && !/^duena_/.test(id)) return { res: fail(404, 'No encontramos esa reserva.') };
  const r = await db.get('reservas', keyOf(id));
  if (!r) return { res: fail(404, 'No encontramos esa reserva.') };
  if (sess.rol !== 'duena' && r.uid !== sess.sub) return { res: fail(403, 'No puedes modificar esa reserva.') };
  return { r };
}

async function cancelar(sess, id) {
  const { r, res } = await cargar(sess, id);
  if (res) return res;
  if (r.cancelada) return json(200, { reserva: sanitizeReserva(r) });
  r.cancelada = true;
  r.canceladaPor = sess.rol === 'duena' ? 'salon' : 'clienta';
  r.canceladaEn = new Date().toISOString();
  await db.set('reservas', keyOf(id), r);
  await liberarTurnos(r);
  return json(200, { reserva: sanitizeReserva(r) });
}

async function marcarMensaje(sess, id, enviado) {
  const { r, res } = await cargar(sess, id);
  if (res) return res;
  r.mensaje = enviado ? { enviadoEn: new Date().toISOString() } : null;
  await db.set('reservas', keyOf(id), r);
  return json(200, { reserva: sanitizeReserva(r) });
}

async function foto(sess, id, n) {
  const { r, res } = await cargar(sess, id);
  if (res) return res;
  const i = Number(n);
  if (!Number.isInteger(i) || i < 1 || i > (r.fotos || 0)) return fail(404, 'Foto no encontrada.');
  const f = await db.get('fotos', `${id}/${i}`);
  if (!f) return fail(404, 'Foto no encontrada.');
  return new Response(Buffer.from(f.data, 'base64'), { status: 200, headers: { 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=300' } });
}

/* ------------------------------------------------------------------ */
/* Enrutador                                                             */
/* ------------------------------------------------------------------ */
export default async function handler(req, context = {}) {
  try {
    if (!configured()) return fail(503, 'El servidor no está configurado: falta AGENDA_PASSWORD en Netlify.');
    const url = new URL(req.url);
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    const method = req.method.toUpperCase();

    let body = {};
    if (method === 'POST') {
      const text = await req.text();
      if (text.length > MAX_BODY) return fail(413, 'El envío es demasiado grande. Prueba con fotos más livianas.');
      try { body = text ? JSON.parse(text) : {}; } catch (_) { return fail(400, 'Datos no válidos.'); }
    }
    const [a, b, c, d] = parts;

    if (method === 'POST' && a === 'registro') return registro(body, context);
    if (method === 'POST' && a === 'login') return login(body, context);

    if (method === 'GET' && a === 'disponibilidad') return disponibilidad(url);

    const sess = readToken(req);
    if (!sess) return fail(401, 'Tu sesión expiró. Inicia sesión de nuevo.');

    if (sess.rol === 'cliente') {
      const u = await db.get('usuarios', 'email:' + sess.email);
      if (!u || (u.ver || 0) !== (sess.v || 0)) return fail(401, 'Tu sesión expiró. Inicia sesión de nuevo.');
    }

    if (method === 'POST' && a === 'cambiar-clave') {
      if (sess.rol !== 'cliente') return fail(403, 'Solo las clientas tienen contraseña propia.');
      return cambiarClave(sess, body);
    }
    if (method === 'GET' && a === 'yo') return json(200, { usuario: { id: sess.sub, nombre: sess.nombre, email: sess.email, rol: sess.rol } });

    if (a === 'reservas') {
      if (method === 'POST' && !b) {
        if (sess.rol !== 'cliente') return fail(403, 'Solo las clientas pueden reservar desde su cuenta.');
        return crearReserva(sess, body);
      }
      if (method === 'GET' && b === 'mias') return listarMias(sess);
      if (method === 'POST' && b && c === 'cancelar') return cancelar(sess, b);
      if (method === 'GET' && b && c === 'foto' && d) return foto(sess, b, d);
    }

    if (a === 'admin') {
      if (sess.rol !== 'duena') return fail(403, 'Acceso solo para la dueña del salón.');
      if (method === 'GET' && b === 'reservas' && !c) return listarTodas();
      if (method === 'GET' && b === 'cuentas' && !c) return listarCuentas();
      if (method === 'POST' && b === 'cuentas' && c === 'restablecer') return restablecer(body);
      if (method === 'POST' && b === 'reservas' && c && d === 'mensaje') return marcarMensaje(sess, c, body.enviado !== false);
    }

    return fail(404, 'No encontrado.');
  } catch (err) {
    console.error('api error', err && err.stack || err);
    return fail(500, 'Ocurrió un error en el servidor. Intenta de nuevo.');
  }
}

export const config = { path: '/api/*' };
