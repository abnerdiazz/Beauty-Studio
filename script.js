(() => {
  'use strict';

  /* ================= Configuración ================= */
  const STUDIO = 'Beauty Studio';
  const SALON_WA = 'https://wa.me/51939679301';     // WhatsApp de la dueña: aquí escriben las clientas
  const AGENDA_ENDPOINT = '/.netlify/functions/agenda';   // lectura segura de todas las reservas (ver LEEME.txt)
  const OWNER_PIN = 'beauty2026';                         // Modo local: solo muestra/oculta los botones del salón. CÁMBIALO.
  const REQUIRE_SLOT_PER_SERVICE = true;                  // true = un horario por cada servicio elegido
  const MAX_REFS = 3;                                     // fotos de referencia
  const BOOK_AHEAD_DAYS = 90;                             // hasta cuántos días adelante se reserva
  const MIN_LEAD_MIN = 60;                                // si reserva para hoy: mínimo 1 h de anticipación
  const LS_RES = 'bs_reservas_v1';                        // reservas guardadas en este dispositivo
  const LS_EST = 'bs_estado_v1';                          // estado (confirmada / recordatorio) en este dispositivo

  /* Horarios cada 1 h 30 min: 8:00–12:30 y 14:00–21:30, más el especial de las 11:00 p. m. */
  const range = (from, to, step) => { const out = []; for (let t = from; t <= to; t += step) out.push(t); return out; };
  const GROUPS = [
    { title: 'Mañana y mediodía', slots: range(8 * 60, 12 * 60 + 30, 90).map(m => ({ m })) },
    { title: 'Tarde y noche', slots: [...range(14 * 60, 21 * 60 + 30, 90).map(m => ({ m })), { m: 23 * 60, special: true }] }
  ];

  /* ================= Navbar ================= */
  const nav = document.getElementById('nav');
  const navToggle = document.getElementById('navToggle');
  const navLinks = document.getElementById('navLinks');

  const closeNav = () => {
    navLinks.classList.remove('is-open');
    navToggle.setAttribute('aria-expanded', 'false');
  };
  navToggle.addEventListener('click', () => {
    const open = navLinks.classList.toggle('is-open');
    navToggle.setAttribute('aria-expanded', String(open));
  });
  navLinks.querySelectorAll('a').forEach(a => a.addEventListener('click', closeNav));
  document.addEventListener('click', e => { if (!nav.contains(e.target)) closeNav(); });

  const links = [...document.querySelectorAll('[data-link]')];
  const sections = links.map(l => document.querySelector(l.getAttribute('href'))).filter(Boolean);
  const setActive = id => links.forEach(l => l.classList.toggle('is-active', l.getAttribute('href') === '#' + id));
  if ('IntersectionObserver' in window) {
    const spy = new IntersectionObserver(entries => {
      entries.forEach(en => { if (en.isIntersecting) setActive(en.target.id); });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(s => spy.observe(s));
  }

  /* ================= Animaciones de entrada ================= */
  const revealEls = document.querySelectorAll('.about > *, .cards .card, .services__grid li, .row, .cta__center > *');
  revealEls.forEach(el => el.classList.add('reveal'));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries, obs) => {
      entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('is-in'); obs.unobserve(en.target); } });
    }, { threshold: .12 });
    revealEls.forEach(el => io.observe(el));
  } else {
    revealEls.forEach(el => el.classList.add('is-in'));
  }

  /* ================= Utilidades ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const pad = n => String(n).padStart(2, '0');
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const todayD = () => startOfDay(new Date());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const dayFmt = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const monthFmt = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' });
  const fmtTime = mins => {
    const h24 = Math.floor(mins / 60), m = mins % 60;
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${pad(m)} ${h24 >= 12 ? 'p. m.' : 'a. m.'}`;
  };
  const phoneVisible = tel => {
    const d = String(tel).replace(/\D/g, '').replace(/^51/, '');
    return '+51 ' + [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(' ');
  };
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (_) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* sin almacenamiento */ } };

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-show'), 3800);
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; }
  }

  /* ================= Mensajes de WhatsApp ================= */
  const waUrl = (num, msg) => `https://wa.me/${String(num).replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`;
  const salonUrl = msg => `${SALON_WA}${SALON_WA.includes('?') ? '&' : '?'}text=${encodeURIComponent(msg)}`;
  const horariosTxt = r => [...r.minutos].sort((a, b) => a - b).map(fmtTime).join(', ');

  const detalles = r => [
    `Servicios: ${r.servicios.join(', ')}`,
    `Fecha: ${r.diaISO}`,
    `Horario(s): ${horariosTxt(r)}`,
    r.forma && `Forma: ${r.forma}`,
    r.talla && `Talla: ${r.talla}`
  ].filter(Boolean);

  // Recordatorio (solo la dueña) -> WhatsApp de la clienta
  const recordatorioMsg = r => [
    `Hola, ${r.nombre} ♡`,
    `Te compartimos los detalles de tu reserva en ${STUDIO}:`,
    '',
    ...detalles(r),
    '',
    'Nos vemos pronto!! 💕✨'
  ].join('\n');

  // Confirmación (solo la dueña) -> WhatsApp de la clienta
  const confirmacionMsg = r => [
    `Hola, ${r.nombre} ♡`,
    `¡Tu cita en ${STUDIO} está confirmada!`,
    '',
    ...detalles(r),
    '',
    'Te esperamos 💕✨'
  ].join('\n');

  // Reserva de la clienta -> WhatsApp de la dueña
  const reservaMsg = r => [
    `Hola, quiero reservar una cita en ${STUDIO}.`,
    `Nombre: ${r.nombre}`,
    ...detalles(r),
    r.fotos ? 'Foto(s) de referencia: te las envío por este chat.' : '',
    `Mi WhatsApp: ${phoneVisible(r.telefono)}`
  ].filter(Boolean).join('\n');

  /* ================= Elementos del formulario ================= */
  const modal = $('#modal');
  const form = $('#bookingForm');
  const formView = $('#formView');
  const doneView = $('#doneView');
  const fNombre = $('#fNombre');
  const fTelefono = $('#fTelefono');
  const fConsent = $('#fConsent');
  const submitBtn = $('#submitBtn');
  const serviceBoxes = [...document.querySelectorAll('#serviceChips input')];
  const calTitle = $('#calTitle');
  const calGrid = $('#calGrid');
  const calPrev = $('#calPrev');
  const calNext = $('#calNext');
  const calPicked = $('#calPicked');
  const slotsWrap = $('#slots');
  const statusEl = $('#slotStatus');
  const drop = $('#drop');
  const refInput = $('#refInput');
  const thumbs = $('#thumbs');
  const refNote = $('#refNote');
  let lastFocus = null;
  let lastSalonMsg = '';

  /* ================= Estado del formulario ================= */
  let view = new Date(todayD().getFullYear(), todayD().getMonth(), 1);
  let selectedDate = null;
  const selectedSlots = new Set();
  const refs = [];

  const selectedServices = () => serviceBoxes.filter(b => b.checked).map(b => b.value);

  /* ================= Errores por campo ================= */
  const fieldEl = key => form.querySelector(`[data-field="${key}"]`);
  function setError(key, msg) {
    const f = fieldEl(key);
    f.classList.add('is-invalid');
    let p = f.querySelector('.field__error');
    if (!p) { p = document.createElement('p'); p.className = 'field__error'; p.setAttribute('role', 'alert'); f.append(p); }
    p.textContent = msg;
    return f;
  }
  function clearError(key) {
    const f = fieldEl(key);
    if (!f) return;
    f.classList.remove('is-invalid');
    const p = f.querySelector('.field__error');
    if (p) p.remove();
  }
  const clearAll = () => form.querySelectorAll('[data-field]').forEach(f => clearError(f.dataset.field));
  const clearFromEvent = e => { const f = e.target.closest('[data-field]'); if (f) clearError(f.dataset.field); };
  form.addEventListener('input', clearFromEvent);
  form.addEventListener('change', clearFromEvent);

  /* ================= Calendario ================= */
  function renderCalendar() {
    const t = todayD();
    const max = addDays(t, BOOK_AHEAD_DAYS);
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7; // semana empieza en lunes
    const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();

    calTitle.textContent = cap(monthFmt.format(first));
    calPrev.disabled = first <= new Date(t.getFullYear(), t.getMonth(), 1);
    calNext.disabled = new Date(view.getFullYear(), view.getMonth() + 1, 1) > max;

    calGrid.textContent = '';
    for (let i = 0; i < offset; i++) calGrid.append(document.createElement('span'));
    for (let d = 1; d <= days; d++) {
      const date = new Date(view.getFullYear(), view.getMonth(), d);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cal__day';
      b.textContent = d;
      b.setAttribute('aria-label', cap(dayFmt.format(date)));
      b.disabled = date < t || date > max;
      if (+date === +t) b.classList.add('is-today');
      if (selectedDate && +date === +selectedDate) { b.classList.add('is-selected'); b.setAttribute('aria-pressed', 'true'); }
      b.addEventListener('click', () => selectDate(date));
      calGrid.append(b);
    }
  }
  calPrev.addEventListener('click', () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); renderCalendar(); });
  calNext.addEventListener('click', () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); renderCalendar(); });

  function selectDate(date) {
    selectedDate = date;
    calPicked.textContent = 'Día elegido: ' + cap(dayFmt.format(date));
    clearError('dia');
    closeDD(ddOf('dia'));
    renderCalendar();
    renderSlots();
    updateStatus();
  }

  /* ================= Horarios ================= */
  function renderSlots() {
    slotsWrap.textContent = '';
    slotsWrap.classList.toggle('is-locked', !selectedDate);
    if (!selectedDate) {
      const p = document.createElement('p');
      p.className = 'slots__lock';
      p.textContent = 'Elige primero el día para activar los horarios.';
      slotsWrap.append(p);
    }
    const isToday = selectedDate && +selectedDate === +todayD();
    const now = new Date();
    const limit = now.getHours() * 60 + now.getMinutes() + MIN_LEAD_MIN;

    GROUPS.forEach(g => {
      const group = document.createElement('div');
      group.className = 'slot-group';
      const h = document.createElement('h4');
      h.textContent = g.title;
      const grid = document.createElement('div');
      grid.className = 'slot-grid';

      g.slots.forEach(s => {
        const past = isToday && s.m < limit;
        if (past) selectedSlots.delete(s.m);

        const label = document.createElement('label');
        label.className = 'chip' + (s.special ? ' chip--special' : '');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = String(s.m);
        input.disabled = !selectedDate || past;
        input.checked = selectedSlots.has(s.m);
        input.addEventListener('change', () => {
          if (input.checked) selectedSlots.add(s.m); else selectedSlots.delete(s.m);
          updateStatus();
        });
        const span = document.createElement('span');
        span.textContent = fmtTime(s.m);
        if (s.special) {
          const tag = document.createElement('i');
          tag.className = 'chip__tag';
          tag.textContent = 'Especial';
          span.append(tag);
        }
        label.append(input, span);
        grid.append(label);
      });
      group.append(h, grid);
      slotsWrap.append(group);
    });
  }

  /* ================= Menús desplegables ================= */
  const ddEls = [...form.querySelectorAll('.dd')];
  const ddOf = key => form.querySelector(`.dd[data-field="${key}"]`);
  function closeDD(dd) {
    dd.classList.remove('is-open');
    dd.querySelector('.dd__btn').setAttribute('aria-expanded', 'false');
    dd.querySelector('.dd__panel').hidden = true;
  }
  const closeAllDD = () => ddEls.forEach(closeDD);
  function openDD(dd) {
    ddEls.forEach(x => { if (x !== dd) closeDD(x); });
    dd.classList.add('is-open');
    dd.querySelector('.dd__btn').setAttribute('aria-expanded', 'true');
    dd.querySelector('.dd__panel').hidden = false;
    setTimeout(() => dd.querySelector('.dd__panel').scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30);
  }
  ddEls.forEach(dd => dd.querySelector('.dd__btn').addEventListener('click', () => {
    if (dd.classList.contains('is-open')) closeDD(dd); else openDD(dd);
  }));
  // Tocar fuera de un menú abierto lo cierra (se usa 'click' para no mover el diseño antes de tiempo)
  document.addEventListener('click', e => {
    const path = e.composedPath();
    ddEls.forEach(dd => { if (dd.classList.contains('is-open') && !path.includes(dd)) closeDD(dd); });
  });
  function setVal(key, text, ph, node) {
    const v = ddOf(key).querySelector('.dd__val');
    v.textContent = '';
    if (node) v.append(node);
    v.append(document.createTextNode(text || ph || v.dataset.ph));
    v.classList.toggle('is-empty', !text);
  }
  function updateSummaries() {
    setVal('servicios', selectedServices().join(', '));
    setVal('dia', selectedDate ? cap(dayFmt.format(selectedDate)) : '');
    setVal('horarios', [...selectedSlots].sort((a, b) => a - b).map(fmtTime).join(', '), selectedDate ? 'Elige tu horario' : 'Elige primero el día');
    const fr = form.querySelector('input[name="forma"]:checked');
    let ico = null;
    if (fr) { ico = fr.nextElementSibling.querySelector('svg').cloneNode(true); ico.setAttribute('class', 'dd__ico'); }
    setVal('forma', fr ? fr.value : '', '', ico);
    const tl = form.querySelector('input[name="talla"]:checked');
    setVal('talla', tl ? tl.nextElementSibling.textContent : '');
  }
  // forma y talla: al elegir una opción se cierra el menú
  form.addEventListener('change', e => {
    if (e.target.name === 'forma' || e.target.name === 'talla') {
      updateSummaries();
      closeDD(e.target.closest('.dd'));
    }
  });

  function updateStatus() {
    updateSummaries();
    const sv = selectedServices().length;
    const sl = selectedSlots.size;
    statusEl.className = 'slot-status';
    if (!sv || (!selectedDate && !sl)) {
      statusEl.textContent = '';
    } else if (REQUIRE_SLOT_PER_SERVICE && sl < sv) {
      statusEl.classList.add('is-warn');
      statusEl.textContent = `Elegiste ${plural(sv, 'servicio')} y ${plural(sl, 'horario')}. Selecciona ${plural(sv - sl, 'horario')} más: uno por servicio.`;
    } else {
      statusEl.classList.add('is-ok');
      statusEl.textContent = `${plural(sv, 'servicio')} · ${plural(sl, 'horario')}`;
    }
  }

  function refreshDesignHint() {
    const sv = selectedServices();
    const optional = sv.length > 0 && sv.every(s => s === 'Pedicure');
    document.querySelectorAll('[data-design-hint]').forEach(el => { el.textContent = optional ? 'opcional para pedicure' : ''; });
  }
  const needsDesign = () => { const sv = selectedServices(); return !sv.length || sv.some(s => s !== 'Pedicure'); };

  $('#serviceChips').addEventListener('change', () => { updateStatus(); refreshDesignHint(); });

  /* ================= Imágenes de referencia ================= */
  function compress(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1400;
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * r);
        c.height = Math.round(img.height * r);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(b => (b ? resolve(b) : reject(new Error('blob'))), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
      img.src = url;
    });
  }

  function renderThumbs() {
    thumbs.textContent = '';
    refs.forEach((r, i) => {
      const li = document.createElement('li');
      const img = document.createElement('img');
      img.src = r.url;
      img.alt = `Referencia ${i + 1}`;
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', `Quitar referencia ${i + 1}`);
      b.textContent = '×';
      b.addEventListener('click', () => {
        URL.revokeObjectURL(r.url);
        refs.splice(refs.indexOf(r), 1);
        refNote.textContent = '';
        renderThumbs();
      });
      li.append(img, b);
      thumbs.append(li);
    });
    const full = refs.length >= MAX_REFS;
    drop.classList.toggle('is-full', full);
    refInput.disabled = full;
  }

  async function addFiles(files) {
    refNote.textContent = '';
    for (const f of files) {
      if (refs.length >= MAX_REFS) { refNote.textContent = `Máximo ${MAX_REFS} fotos de referencia.`; break; }
      if (!f.type.startsWith('image/')) { refNote.textContent = 'Solo se aceptan imágenes (JPG o PNG).'; continue; }
      try {
        const blob = await compress(f);
        refs.push({ blob, url: URL.createObjectURL(blob) });
      } catch (_) {
        refNote.textContent = 'No pudimos leer esa imagen. Prueba con otra en JPG o PNG.';
      }
    }
    renderThumbs();
  }

  refInput.addEventListener('change', () => {
    const picked = [...refInput.files];
    refInput.value = '';
    addFiles(picked);
  });
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('is-over'); }));
  drop.addEventListener('drop', e => addFiles([...e.dataTransfer.files]));

  /* ================= Teléfono (+51) ================= */
  const phoneDigits = () => {
    let d = fTelefono.value.replace(/\D/g, '');
    if (d.length > 9 && d.startsWith('51')) d = d.slice(2); // si pegan +51 939...
    return d.slice(0, 9);
  };
  fTelefono.addEventListener('input', () => {
    const d = phoneDigits();
    fTelefono.value = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(' ');
  });

  /* ================= Modal de reserva ================= */
  function resetView() {
    closeAllDD();
    formView.hidden = false;
    doneView.hidden = true;
    submitBtn.disabled = false;
    submitBtn.classList.remove('is-loading');
    clearAll();
  }

  function openModal(service) {
    lastFocus = document.activeElement;
    resetView();
    if (service) {
      const box = serviceBoxes.find(b => b.value === service);
      if (box) box.checked = true;
    }
    renderCalendar();
    renderSlots();
    updateStatus();
    refreshDesignHint();
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    closeNav();
    if (!window.matchMedia('(pointer: coarse)').matches) {
      setTimeout(() => fNombre.focus({ preventScroll: true }), 250);
    }
  }

  function closeModal(skipFocus) {
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (!skipFocus && lastFocus) lastFocus.focus({ preventScroll: true });
  }

  function resetForm() {
    form.reset();
    selectedDate = null;
    selectedSlots.clear();
    refs.splice(0).forEach(r => URL.revokeObjectURL(r.url));
    refNote.textContent = '';
    calPicked.textContent = '';
    closeAllDD();
    view = new Date(todayD().getFullYear(), todayD().getMonth(), 1);
    renderThumbs();
    renderCalendar();
    renderSlots();
    updateStatus();
    refreshDesignHint();
    clearAll();
  }

  /* ================= Validación ================= */
  function validate() {
    const errs = [];
    const sv = selectedServices();
    if (fNombre.value.trim().length < 2) errs.push(['nombre', 'Escribe tu nombre para continuar.']);
    if (!sv.length) errs.push(['servicios', 'Elige al menos un servicio.']);
    if (!selectedDate) errs.push(['dia', 'Elige el día de tu cita.']);
    if (!selectedSlots.size) {
      errs.push(['horarios', 'Elige al menos un horario.']);
    } else if (REQUIRE_SLOT_PER_SERVICE && sv.length && selectedSlots.size < sv.length) {
      errs.push(['horarios', `Cada servicio necesita su propio horario: elige ${sv.length} o más.`]);
    }
    if (needsDesign()) {
      if (!form.elements.forma.value) errs.push(['forma', 'Elige la forma de uñas que deseas.']);
      if (!form.elements.talla.value) errs.push(['talla', 'Elige tu talla de uña.']);
    }
    if (!/^9\d{8}$/.test(phoneDigits())) errs.push(['telefono', 'Escribe un celular de 9 dígitos que empiece con 9.']);
    if (!fConsent.checked) errs.push(['consent', 'Necesitamos tu autorización para escribirte por WhatsApp.']);
    return errs;
  }

  function collect() {
    return {
      nombre: fNombre.value.trim(),
      servicios: selectedServices(),
      dia: cap(dayFmt.format(selectedDate)),
      diaISO: iso(selectedDate),
      minutos: [...selectedSlots].sort((a, b) => a - b),
      forma: form.elements.forma.value || '',
      talla: form.elements.talla.value || '',
      telefono: '51' + phoneDigits(),
      fotos: refs.length
    };
  }

  /* ================= Pantalla final del formulario ================= */
  function showDone(info, saved) {
    $('#doneTitle').textContent = saved ? '¡Solicitud enviada!' : 'Un paso más: confirma por WhatsApp';
    const parts = [
      saved ? `Gracias, ${info.nombre}. Recibimos tu solicitud.` : `${info.nombre}, no pudimos guardar tu solicitud en línea en este momento.`,
      saved ? 'Para agilizar la confirmación, escríbenos por WhatsApp con tu resumen ya listo.' : 'Escríbenos por WhatsApp con tu resumen ya listo y la registramos.'
    ];
    if (info.fotos) {
      const que = info.fotos === 1 ? 'tu foto' : 'tus fotos';
      parts.push(saved ? `Ya recibimos ${que} de referencia.` : `Recuerda adjuntar ${que} de referencia en el chat.`);
    }
    $('#doneText').textContent = parts.join(' ');

    const rows = [
      ['Nombre', info.nombre],
      ['Servicios', info.servicios.join(', ')],
      ['Día', info.dia],
      ['Horarios', horariosTxt(info)],
      ['Forma', info.forma],
      ['Talla', info.talla],
      ['WhatsApp', phoneVisible(info.telefono)]
    ].filter(r => r[1]);
    const dl = $('#doneSummary');
    dl.textContent = '';
    rows.forEach(([k, v]) => {
      const row = document.createElement('div');
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      row.append(dt, dd);
      dl.append(row);
    });
    lastSalonMsg = reservaMsg(info);
    $('#waBtn').href = salonUrl(lastSalonMsg);
    formView.hidden = true;
    doneView.hidden = false;
    modal.querySelector('.modal__dialog').scrollTop = 0;
  }

  // Por si el enlace de WhatsApp abre el chat vacío, el resumen queda copiado.
  async function copyHint(text) {
    if (await copyText(text)) toast('Resumen copiado: si el chat se abre vacío, solo pégalo.');
  }
  $('#waBtn').addEventListener('click', () => { if (lastSalonMsg) copyHint(lastSalonMsg); });

  /* ================= Código único y cancelaciones ================= */
  function newId() {
    const a = new Uint8Array(12);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    return 'r' + Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
  }

  // Avisa a Netlify (formulario "cancelacion"): quedará registrado y llega el correo al salón
  async function postCancel(r, origen) {
    const body = new URLSearchParams({
      'form-name': 'cancelacion',
      reserva_id: r.id,
      origen,
      nombre: r.nombre,
      servicios_texto: r.servicios.join(', '),
      dia_iso: r.diaISO,
      horarios_texto: r.minutos.map(fmtTime).join(', '),
      telefono_completo: r.telefono ? '+' + r.telefono : ''
    });
    try {
      const res = await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
      return res.ok;
    } catch (_) { return false; }
  }

  /* ================= Guardado local de reservas ================= */
  function saveLocal(info) {
    const list = load(LS_RES, []);
    list.push({
      id: info.id || ('l' + Date.now()),
      enviada: !!info.enviada,
      nombre: info.nombre,
      servicios: info.servicios,
      diaISO: info.diaISO,
      minutos: info.minutos,
      forma: info.forma,
      talla: info.talla,
      telefono: info.telefono,
      fotos: info.fotos
    });
    store(LS_RES, list.slice(-50));
    updateBadge();
  }

  function updateBadge() {
    const badge = $('#navBadge');
    const tISO = iso(todayD());
    const n = load(LS_RES, []).filter(r => r.diaISO >= tISO).length;
    badge.textContent = String(n);
    badge.hidden = n === 0;
  }

  /* ================= Envío del formulario ================= */
  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearAll();

    const errs = validate();
    if (errs.length) {
      const fields = errs.map(([k, m]) => setError(k, m));
      const first = fields[0];
      first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusable = first.querySelector('input:not([disabled]):not([type=hidden]), button:not([disabled])');
      if (focusable) focusable.focus({ preventScroll: true });
      return;
    }

    submitBtn.disabled = true;
    submitBtn.classList.add('is-loading');

    const info = collect();
    info.id = newId();
    const data = new FormData(form);
    data.set('reserva_id', info.id);
    data.set('nombre', info.nombre);
    data.set('servicios_texto', info.servicios.join(', '));
    data.set('dia', info.dia);
    data.set('dia_iso', info.diaISO);
    data.set('horarios_texto', horariosTxt(info));
    data.set('horarios_min', info.minutos.join(','));
    data.set('telefono_completo', '+' + info.telefono);
    data.set('whatsapp_confirmacion', waUrl(info.telefono, confirmacionMsg(info)));
    for (let i = 1; i <= MAX_REFS; i++) {
      const r = refs[i - 1];
      if (r) data.set(`referencia_${i}`, r.blob, `referencia-${i}.jpg`);
      else data.delete(`referencia_${i}`);
    }

    let saved = false;
    try {
      const res = await fetch('/', { method: 'POST', body: data });
      saved = res.ok;
    } catch (_) { /* sin conexión o fuera de Netlify */ }

    info.enviada = saved;
    saveLocal(info);
    showDone(info, saved);
    resetForm();
  });

  /* ================= Agenda de citas ================= */
  const agendaModal = $('#agendaModal');
  const agendaList = $('#agendaList');
  const agendaEmpty = $('#agendaEmpty');
  const agendaBanner = $('#agendaBanner');
  const ownerToggle = $('#ownerToggle');
  const ownerForm = $('#ownerForm');
  const ownerPass = $('#ownerPass');
  const ownerErr = $('#ownerErr');
  const ownerBtn = $('#ownerBtn');
  const agendaRefresh = $('#agendaRefresh');

  const agenda = { owner: false, source: 'local', tab: 'proximas', server: [], pass: '' };

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const icon = id => {
    const s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVG_NS, 'use');
    u.setAttribute('href', '#' + id);
    s.append(u);
    return s;
  };
  const action = (cls, ico, label, href) => {
    const a = el('a', cls);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.append(icon(ico), el('span', null, label));
    return a;
  };
  const line = (label, value) => {
    const p = el('p', 'appt__line');
    p.append(el('strong', null, label + ' '), document.createTextNode(value));
    return p;
  };

  const normalize = r => ({
    id: String(r.id),
    nombre: r.nombre || 'Clienta',
    servicios: Array.isArray(r.servicios) ? r.servicios : [],
    diaISO: r.diaISO || '',
    minutos: [...(r.minutos || [])].sort((a, b) => a - b),
    forma: r.forma || '',
    talla: r.talla || '',
    telefono: String(r.telefono || '').replace(/\D/g, ''),
    fotos: r.fotos || 0,
    referencias: r.referencias || [],
    enviada: !!r.enviada,
    cancelada: !!r.cancelada,
    canceladaPor: r.canceladaPor || ''
  });
  const byTime = (a, b) => a.diaISO.localeCompare(b.diaISO) || (a.minutos[0] || 0) - (b.minutos[0] || 0);

  function setEstado(id, value) {
    const st = load(LS_EST, {});
    st[id] = value;
    store(LS_EST, st);
    setTimeout(renderAgenda, 60);
  }

  const cancelSalonMsg = r => [
    `Hola, ${r.nombre} ♡`,
    `Te escribimos de ${STUDIO}: tu cita del ${r.diaISO} (${r.minutos.map(fmtTime).join(', ')}) fue cancelada.`,
    'Si quieres reagendar, escríbenos por aquí 💕'
  ].join('\n');

  function removeLocal(id) {
    store(LS_RES, load(LS_RES, []).filter(x => String(x.id) !== String(id)));
    updateBadge();
    renderAgenda();
  }

  // Botón con confirmación en la misma tarjeta (sin ventanas emergentes)
  function cancelControl(label, question, onYes) {
    const wrap = el('div', 'appt__cancel');
    const btn = el('button', 'act act--danger', label);
    btn.type = 'button';
    const ask = el('div', 'appt__ask');
    ask.hidden = true;
    const yes = el('button', 'act act--danger-fill', 'Sí, confirmar');
    const no = el('button', 'act', 'No, volver');
    yes.type = no.type = 'button';
    ask.append(el('p', null, question), yes, no);
    btn.addEventListener('click', () => { btn.hidden = true; ask.hidden = false; });
    no.addEventListener('click', () => { ask.hidden = true; btn.hidden = false; });
    yes.addEventListener('click', async () => {
      yes.disabled = no.disabled = true;
      const done = await onYes();
      if (done === false) yes.disabled = no.disabled = false;
    });
    wrap.append(btn, ask);
    return wrap;
  }

  function buildCard(r) {
    const card = el('article', 'appt' + (r.cancelada ? ' appt--cancel' : ''));

    const top = el('div', 'appt__top');
    top.append(el('h5', 'appt__name', r.nombre));
    let chipText = 'Guardada', chipCls = 'status';
    if (r.cancelada) {
      chipText = r.canceladaPor === 'salon' ? 'Cancelada por el salón' : 'Cancelada por la clienta';
      chipCls += ' status--cancel';
    } else if (agenda.owner) {
      const est = load(LS_EST, {})[r.id];
      if (est === 'confirmada') { chipText = 'Confirmada'; }
      else if (est === 'recordatorio') { chipText = 'Recordatorio enviado'; chipCls += ' status--sent'; }
      else { chipText = 'Pendiente'; chipCls += ' status--pending'; }
    }
    top.append(el('span', chipCls, chipText));
    card.append(top);

    const date = el('p', 'appt__date');
    date.append(icon('i-calendar'), el('span', null, r.diaISO));
    card.append(date, el('hr', 'appt__rule'), el('h6', 'appt__h', 'Horario(s)'));

    const slots = el('ul', 'appt__slots');
    r.minutos.forEach(m => { const li = el('li'); li.append(icon('i-clock'), el('span', null, fmtTime(m))); slots.append(li); });
    card.append(slots);

    if (r.servicios.length) card.append(line('Servicios:', r.servicios.join(', ')));
    if (r.telefono) card.append(line('WhatsApp:', phoneVisible(r.telefono)));
    if (r.forma || r.talla) card.append(line('Forma:', [r.forma, r.talla && `Talla: ${r.talla}`].filter(Boolean).join(' · ')));
    if (agenda.owner && r.referencias.length) {
      const p = el('p', 'appt__line');
      p.append(el('strong', null, 'Referencia: '));
      r.referencias.forEach((u, i) => {
        const a = el('a', null, `Foto ${i + 1}`);
        a.href = u; a.target = '_blank'; a.rel = 'noopener';
        p.append(a);
      });
      card.append(p);
    }

    const actions = el('div', 'appt__actions');
    const tISO = iso(todayD());
    if (agenda.owner) {
      if (r.cancelada) {
        if (r.canceladaPor === 'salon' && r.telefono) {
          actions.append(action('act', 'i-send', 'Avisar a la clienta por WhatsApp', waUrl(r.telefono, cancelSalonMsg(r))));
        }
      } else {
        if (r.telefono) {
          const ok = action('act act--fill', 'i-check', 'Confirmar por WhatsApp', waUrl(r.telefono, confirmacionMsg(r)));
          ok.addEventListener('click', () => setEstado(r.id, 'confirmada'));
          const rec = action('act', 'i-send', 'Enviar recordatorio', waUrl(r.telefono, recordatorioMsg(r)));
          rec.addEventListener('click', () => setEstado(r.id, 'recordatorio'));
          actions.append(ok, rec);
        }
        if (agenda.source === 'server' && r.diaISO >= tISO) {
          actions.append(cancelControl('Cancelar esta cita', '¿Cancelar la cita de ' + r.nombre + '?', async () => {
            const ok = await postCancel(r, 'salon');
            if (!ok) { toast('No se pudo cancelar. Intenta de nuevo.'); return false; }
            const it = agenda.server.find(x => String(x.id) === r.id);
            if (it) { it.cancelada = true; it.canceladaPor = 'salon'; }
            toast('Cita cancelada. Puedes avisar a la clienta por WhatsApp.');
            renderAgenda();
            return true;
          }));
        }
      }
    } else {
      const msg = reservaMsg(r);
      if (r.diaISO >= tISO) {
        const send = action('act', 'i-chat', `Enviar reserva a ${STUDIO}`, salonUrl(msg));
        send.addEventListener('click', () => copyHint(msg));
        actions.append(send);
      }
      if (r.diaISO >= tISO && r.enviada) {
        actions.append(cancelControl('Cancelar mi cita', '¿Seguro que quieres cancelar tu cita?', async () => {
          const ok = await postCancel(r, 'clienta');
          if (!ok) { toast('No pudimos avisar al salón. Intenta de nuevo o escríbenos por WhatsApp.'); return false; }
          removeLocal(r.id);
          toast('Cita cancelada. Ya avisamos al salón.');
          return true;
        }));
      } else {
        actions.append(cancelControl('Quitar de mi lista', '¿Quitar esta reserva de tu lista?', async () => {
          removeLocal(r.id);
          toast('Reserva quitada de tu lista.');
          return true;
        }));
      }
    }
    if (actions.children.length) card.append(actions);
    return card;
  }

  function renderAgenda() {
    const owner = agenda.owner;
    const src = owner && agenda.source === 'server' ? agenda.server : load(LS_RES, []);
    const all = src.map(normalize).filter(r => r.diaISO && r.minutos.length);
    const tISO = iso(todayD());
    const tomorrowISO = iso(addDays(todayD(), 1));
    const proximas = agenda.tab === 'proximas';
    const list = proximas
      ? all.filter(r => r.diaISO >= tISO).sort(byTime)
      : all.filter(r => r.diaISO < tISO).sort((a, b) => byTime(b, a));

    $('#agendaSub').textContent = owner ? 'Citas organizadas por fecha y horario.' : 'Tus reservas organizadas por fecha y horario.';
    $('#agendaCount').textContent = String(list.filter(r => !r.cancelada).length);
    $('#agendaCountLabel').textContent = owner
      ? (proximas ? 'Citas próximas agendadas' : 'Citas anteriores')
      : (proximas ? 'Reservas próximas guardadas en este dispositivo' : 'Reservas anteriores en este dispositivo');

    agendaBanner.hidden = !owner;
    if (owner) {
      const server = agenda.source === 'server';
      agendaBanner.className = 'agenda__banner' + (server ? '' : ' is-warn');
      $('#bannerText').textContent = server
        ? 'Modo salón: estás viendo todas las reservas recibidas.'
        : 'Modo salón (solo este dispositivo): aquí aparecen las reservas hechas desde este dispositivo. Para ver las de todas las clientas, activa la conexión con Netlify (ver LEEME.txt).';
      agendaRefresh.hidden = !server;
    }
    ownerToggle.querySelector('span').textContent = owner ? 'Salir del modo salón' : 'Acceso del salón';
    agendaModal.querySelectorAll('#agendaTabs button').forEach(b => b.classList.toggle('is-active', b.dataset.tab === agenda.tab));

    agendaList.textContent = '';
    const groups = new Map();
    list.forEach(r => { if (!groups.has(r.diaISO)) groups.set(r.diaISO, []); groups.get(r.diaISO).push(r); });
    groups.forEach((rs, dISO) => {
      const day = el('section', 'day');
      let title = cap(dayFmt.format(parseISO(dISO)));
      if (dISO === tISO) title += ' · Hoy';
      else if (dISO === tomorrowISO) title += ' · Mañana';
      const h = el('h4', 'day__title');
      const act = rs.filter(r => !r.cancelada).length, can = rs.length - act;
      let cnt = plural(act, 'cita');
      if (can) cnt += ` · ${plural(can, 'cancelada')}`;
      h.append(el('span', null, title), el('small', null, cnt));
      day.append(h);
      rs.forEach(r => day.append(buildCard(r)));
      agendaList.append(day);
    });

    agendaEmpty.hidden = list.length > 0;
    if (!list.length) {
      agendaEmpty.textContent = owner
        ? (proximas ? 'Todavía no hay citas próximas.' : 'No hay citas anteriores.')
        : (proximas ? 'Todavía no tienes reservas guardadas en este dispositivo. Pulsa "Volver a reservar" para agendar tu cita.' : 'No tienes reservas anteriores.');
    }
  }

  function openAgenda() {
    if (modal.classList.contains('is-open')) closeModal(true);
    renderAgenda();
    agendaModal.classList.add('is-open');
    agendaModal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    closeNav();
  }
  function closeAgenda() {
    agendaModal.classList.remove('is-open');
    agendaModal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  agendaModal.querySelectorAll('#agendaTabs button').forEach(b => b.addEventListener('click', () => {
    agenda.tab = b.dataset.tab;
    renderAgenda();
  }));
  $('#agendaAgain').addEventListener('click', () => { closeAgenda(); openModal(); });

  /* ---------- Modo salón ---------- */
  async function ownerLogin(password) {
    let res = null;
    try {
      res = await fetch(AGENDA_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
    } catch (_) { res = null; }

    if (res && res.status === 401) return { ok: false, error: 'Contraseña incorrecta.' };
    if (res && res.status === 502) return { ok: false, error: 'No pudimos leer las reservas desde Netlify. Revisa AGENDA_API_TOKEN y AGENDA_SITE_ID.' };
    if (res && res.ok) {
      try {
        const body = await res.json();
        return { ok: true, source: 'server', items: body.reservas || [] };
      } catch (_) { /* respuesta que no es JSON: seguimos al modo local */ }
    }
    // Servidor sin configurar (o sitio sin funciones): modo local con PIN
    if (password === OWNER_PIN) return { ok: true, source: 'local', items: [] };
    return { ok: false, error: 'Contraseña incorrecta.' };
  }

  ownerToggle.addEventListener('click', () => {
    if (agenda.owner) {
      agenda.owner = false;
      agenda.server = [];
      agenda.pass = '';
      renderAgenda();
      toast('Saliste del modo salón.');
      return;
    }
    ownerForm.hidden = !ownerForm.hidden;
    ownerErr.hidden = true;
    if (!ownerForm.hidden) ownerPass.focus();
  });

  ownerForm.addEventListener('submit', async e => {
    e.preventDefault();
    const pw = ownerPass.value;
    if (!pw) return;
    ownerErr.hidden = true;
    ownerBtn.disabled = true;
    const r = await ownerLogin(pw);
    ownerBtn.disabled = false;
    if (!r.ok) {
      ownerErr.textContent = r.error;
      ownerErr.hidden = false;
      return;
    }
    agenda.owner = true;
    agenda.source = r.source;
    agenda.server = r.items;
    agenda.pass = pw;
    ownerPass.value = '';
    ownerForm.hidden = true;
    renderAgenda();
  });

  agendaRefresh.addEventListener('click', async () => {
    const r = await ownerLogin(agenda.pass);
    if (r.ok && r.source === 'server') {
      agenda.server = r.items;
      renderAgenda();
      toast('Agenda actualizada.');
    } else {
      toast('No se pudo actualizar la agenda.');
    }
  });

  /* ================= Eventos globales ================= */
  document.addEventListener('click', e => {
    if (e.target.closest('[data-open-agenda]')) { e.preventDefault(); openAgenda(); return; }
    if (e.target.closest('[data-close-agenda]')) { closeAgenda(); return; }
    const opener = e.target.closest('[data-open-modal]');
    if (opener) { e.preventDefault(); openModal(opener.dataset.service); return; }
    if (e.target.closest('[data-close-modal]')) closeModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const openDd = ddEls.find(d => d.classList.contains('is-open'));
      if (openDd && modal.classList.contains('is-open')) { closeDD(openDd); return; }
      if (agendaModal.classList.contains('is-open')) closeAgenda();
      else if (modal.classList.contains('is-open')) closeModal();
    }
  });

  /* ================= Inicio ================= */
  renderCalendar();
  renderSlots();
  updateStatus();
  refreshDesignHint();
  updateBadge();
})();
