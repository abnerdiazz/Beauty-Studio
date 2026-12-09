// Función de Netlify: devuelve las reservas del formulario "reserva"
// SOLO si la contraseña del salón es correcta. Sin dependencias.
//
// Variables de entorno (Netlify > Site configuration > Environment variables):
//   AGENDA_PASSWORD   contraseña que escribirá la dueña en "Acceso del salón"
//   AGENDA_API_TOKEN  token personal de Netlify (User settings > Applications > Personal access tokens)
//   AGENDA_SITE_ID    ID del sitio (Site configuration > Site information > Site ID)

const crypto = require('crypto');

const API = 'https://api.netlify.com/api/v1';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body)
});

const digest = s => crypto.createHash('sha256').update(String(s)).digest();
const sameSecret = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fileUrl = v => (typeof v === 'string' ? v : (v && v.url) || '');

async function api(path, token) {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Netlify API ${res.status}`);
  return res.json();
}

function toReserva(sub) {
  const d = sub.data || {};
  const minutos = String(d.horarios_min || '')
    .split(',')
    .map(n => parseInt(n, 10))
    .filter(Number.isFinite);
  return {
    id: String(d.reserva_id || sub.id),
    nombre: String(d.nombre || '').trim(),
    servicios: String(d.servicios_texto || '').split(',').map(x => x.trim()).filter(Boolean),
    diaISO: String(d.dia_iso || ''),
    minutos,
    forma: String(d.forma || ''),
    talla: String(d.talla || ''),
    telefono: String(d.telefono_completo || '').replace(/\D/g, ''),
    referencias: [d.referencia_1, d.referencia_2, d.referencia_3].map(fileUrl).filter(Boolean),
    creada: sub.created_at
  };
}

exports.handler = async event => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method_not_allowed' });

  const password = process.env.AGENDA_PASSWORD;
  const token = process.env.AGENDA_API_TOKEN;
  const siteId = process.env.AGENDA_SITE_ID || process.env.SITE_ID;
  if (!password || !token || !siteId) return json(503, { error: 'not_configured' });

  let sent = '';
  try { sent = JSON.parse(event.body || '{}').password || ''; } catch (_) { /* cuerpo inválido */ }
  if (!sameSecret(sent, password)) {
    await sleep(800); // frena los intentos repetidos
    return json(401, { error: 'bad_password' });
  }

  try {
    const forms = await api(`/sites/${siteId}/forms`, token);
    const form = forms.find(f => f.name === 'reserva');
    if (!form) return json(200, { reservas: [] });

    let subs = [];
    for (let page = 1; page <= 5; page++) {
      const batch = await api(`/forms/${form.id}/submissions?per_page=100&page=${page}`, token);
      subs = subs.concat(batch);
      if (batch.length < 100) break;
    }
    // Cancelaciones: formulario "cancelacion" (lo envía la clienta o el salón)
    const cancels = new Map();
    const cform = forms.find(f => f.name === 'cancelacion');
    if (cform) {
      let csubs = [];
      for (let page = 1; page <= 5; page++) {
        const batch = await api(`/forms/${cform.id}/submissions?per_page=100&page=${page}`, token);
        csubs = csubs.concat(batch);
        if (batch.length < 100) break;
      }
      csubs.forEach(c => {
        const d = c.data || {};
        const id = String(d.reserva_id || '').trim();
        if (id) cancels.set(id, d.origen === 'salon' ? 'salon' : 'clienta');
      });
    }

    const reservas = subs
      .map(toReserva)
      .filter(r => r.diaISO && r.minutos.length)
      .map(r => (cancels.has(r.id) ? { ...r, cancelada: true, canceladaPor: cancels.get(r.id) } : r));
    return json(200, { reservas });
  } catch (err) {
    return json(502, { error: 'netlify_api' });
  }
};
