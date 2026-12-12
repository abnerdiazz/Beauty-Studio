(() => {
  'use strict';

  /* ================= Configuración ================= */
  const STUDIO = 'Beauty Studio';
  const SALON_WA = 'https://wa.me/51939679301';     // WhatsApp de la dueña: aquí escriben las clientas
  const REQUIRE_SLOT_PER_SERVICE = true;                  // true = un horario por cada servicio elegido
  const MAX_REFS = 3;                                     // fotos de referencia
  const BOOK_AHEAD_DAYS = 90;                             // hasta cuántos días adelante se reserva
  const MIN_LEAD_MIN = 60;                                // si reserva para hoy: mínimo 1 h de anticipación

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
  let taken = new Set();      // horarios ocupados del día elegido (los marca el servidor)
  let availTimer = null;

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
    taken = new Set();
    renderSlots();
    updateStatus();
    refreshAvailability();
  }

  /* ================= Disponibilidad en vivo ================= */
  // Pregunta al servidor qué horarios del día ya están tomados y los bloquea.
  async function refreshAvailability(announce) {
    if (!selectedDate) return;
    const dia = iso(selectedDate);
    let res;
    try { res = await fetch('/api/disponibilidad?dia=' + dia, { cache: 'no-store' }); } catch (_) { return; }
    if (!res.ok || !selectedDate || iso(selectedDate) !== dia) return;
    let data; try { data = await res.json(); } catch (_) { return; }
    applyTaken(data.ocupados || [], announce !== false);
  }
  function applyTaken(list, announce) {
    const next = new Set(list.map(Number));
    const lost = [...selectedSlots].filter(m => next.has(m));
    const changed = next.size !== taken.size || [...next].some(m => !taken.has(m));
    taken = next;
    if (lost.length) {
      lost.forEach(m => selectedSlots.delete(m));
      if (announce) toast(`${lost.length === 1 ? 'El horario ' + fmtTime(lost[0]) + ' acaba' : 'Algunos horarios acaban'} de ser tomado${lost.length === 1 ? '' : 's'} por otra clienta. Elige otro, por favor.`);
    }
    if (changed || lost.length) { renderSlots(); updateStatus(); }
  }
  function startAvailPolling() {
    stopAvailPolling();
    refreshAvailability(true);
    availTimer = setInterval(() => { if (!document.hidden) refreshAvailability(true); }, 10000);
  }
  function stopAvailPolling() { if (availTimer) { clearInterval(availTimer); availTimer = null; } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && modal.classList.contains('is-open')) refreshAvailability(true); });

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
        const busy = taken.has(s.m);
        if (past || busy) selectedSlots.delete(s.m);

        const label = document.createElement('label');
        label.className = 'chip' + (s.special ? ' chip--special' : '');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = String(s.m);
        input.disabled = !selectedDate || past || busy;
        if (busy) label.classList.add('is-taken');
        input.checked = selectedSlots.has(s.m);
        input.addEventListener('change', () => {
          if (input.checked) selectedSlots.add(s.m); else selectedSlots.delete(s.m);
          updateStatus();
        });
        const span = document.createElement('span');
        span.textContent = fmtTime(s.m);
        if (busy) {
          const tag = document.createElement('i');
          tag.className = 'chip__tag chip__tag--taken';
          tag.textContent = 'Ocupado';
          span.append(tag);
        } else if (s.special) {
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
    if (!fNombre.value && isClient()) fNombre.value = session.user.nombre;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    syncScroll();
    closeNav();
    startAvailPolling();
    if (!window.matchMedia('(pointer: coarse)').matches) {
      setTimeout(() => fNombre.focus({ preventScroll: true }), 250);
    }
  }

  function closeModal(skipFocus) {
    stopAvailPolling();
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    syncScroll();
    if (!skipFocus && lastFocus) lastFocus.focus({ preventScroll: true });
  }

  function resetForm() {
    form.reset();
    selectedDate = null;
    selectedSlots.clear();
    taken = new Set();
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

  /* ================= Sesión y comunicación con el servidor ================= */
  const SESSION_KEY = 'bs_sesion_v2';
  const OWNER_MSG = '¡Hola, linda! 💗✨Tu momento de consentirte está cada vez más cerca. Te recuerdo tu cita. No olvides llegar puntual.\n¡Será un gusto atenderte!🌷💅';
  const session = { token: '', user: null };
  (() => { const s = load(SESSION_KEY, null); if (s && s.token && s.user) { session.token = s.token; session.user = s.user; } })();
  const isOwner = () => !!session.user && session.user.rol === 'duena';
  const isClient = () => !!session.user && session.user.rol === 'cliente';
  function setSession(token, user) {
    session.token = token; session.user = user;
    try { if (token) localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user })); else localStorage.removeItem(SESSION_KEY); } catch (_) { /* sin almacenamiento */ }
  }

  async function api(method, path, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (session.token) headers.Authorization = 'Bearer ' + session.token;
    let res;
    try {
      res = await fetch('/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (_) {
      return { ok: false, status: 0, data: { error: 'No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.' } };
    }
    let data = {};
    try { data = await res.json(); } catch (_) { data = { error: res.status === 404 ? 'El servidor todavía no está activo en este sitio.' : 'Respuesta inesperada del servidor.' }; }
    if (res.status === 401 && session.token && !/^\/(login|registro)/.test(path)) {
      setSession('', null);
      updateNav();
    }
    return { ok: res.ok, status: res.status, data };
  }

  function syncScroll() { document.body.style.overflow = document.querySelector('.modal.is-open') ? 'hidden' : ''; }

  /* ================= Menú según la sesión ================= */
  let badgeSeq = 0;
  const initialsOf = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('') || '?';
  const displayName = u => (u.rol === 'duena' ? 'Dueña' : u.nombre);
  async function gravatarUrl(email) {
    try {
      if (!email || !(window.crypto && crypto.subtle)) return '';
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.trim().toLowerCase()));
      const hex = Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
      return `https://gravatar.com/avatar/${hex}?s=96&d=404`;
    } catch (_) { return ''; }
  }
  let avatarSeq = 0;
  async function renderProfile() {
    const box = $('#navUser');
    const u = session.user;
    box.hidden = !u;
    if (!u) return;
    const seq = ++avatarSeq;
    const av = $('#navAvatar');
    av.textContent = initialsOf(displayName(u));
    $('#navUname').textContent = displayName(u);
    box.title = displayName(u);
    // Foto: la de la dueña es el logo; la de las clientas, su foto pública de Gravatar (si la tienen)
    const src = u.rol === 'duena' ? 'icons/icon-96.png' : await gravatarUrl(u.email);
    if (seq !== avatarSeq || !src) return;
    const img = new Image();
    img.alt = '';
    img.onload = () => { if (seq === avatarSeq && session.user) { av.textContent = ''; av.append(img); } };
    img.src = src; // si no existe la foto, se queda con las iniciales
  }
  function updateNav() {
    const logged = !!session.user;
    $('#navAccount').textContent = logged ? 'Salir' : 'Ingresar';
    $('#navCitas').hidden = !logged;
    $('#navCitasText').textContent = isOwner() ? 'Panel del salón' : 'Mis citas';
    if (!logged) { $('#navBadge').hidden = true; }
    renderProfile();
  }
  async function refreshBadge() {
    const badge = $('#navBadge');
    if (!isClient()) { badge.hidden = true; return; }
    const seq = ++badgeSeq;
    const r = await api('GET', '/reservas/mias');
    if (seq !== badgeSeq || !r.ok) return;
    const tISO = iso(todayD());
    const n = r.data.reservas.filter(x => x.diaISO >= tISO && !x.cancelada).length;
    badge.textContent = String(n);
    badge.hidden = n === 0;
  }

  /* ================= Utilidades de interfaz ================= */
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
  const stampFmt = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const stamp = isoStr => stampFmt.format(new Date(isoStr));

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
    creada: r.creada || '',
    cancelada: !!r.cancelada,
    canceladaPor: r.canceladaPor || '',
    mensaje: r.mensaje || null,
    cuenta: r.cuenta || null
  });
  const byTime = (a, b) => a.diaISO.localeCompare(b.diaISO) || (a.minutos[0] || 0) - (b.minutos[0] || 0);

  const cancelSalonMsg = r => [
    `Hola, ${r.nombre} ♡`,
    `Te escribimos de ${STUDIO}: tu cita del ${r.diaISO} (${r.minutos.map(fmtTime).join(', ')}) fue cancelada.`,
    'Si quieres reagendar, escríbenos por aquí 💕'
  ].join('\n');

  // Avisa a Netlify (formulario "cancelacion"): llega el correo al salón (si falla no pasa nada)
  function postCancel(r, origen) {
    const body = new URLSearchParams({
      'form-name': 'cancelacion', reserva_id: r.id, origen, nombre: r.nombre,
      servicios_texto: r.servicios.join(', '), dia_iso: r.diaISO,
      horarios_texto: r.minutos.map(fmtTime).join(', '), telefono_completo: r.telefono ? '+' + r.telefono : ''
    });
    fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() }).catch(() => {});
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

  function cardHead(r, chipText, chipCls) {
    const card = el('article', 'appt' + (r.cancelada ? ' appt--cancel' : ''));
    const top = el('div', 'appt__top');
    top.append(el('h5', 'appt__name', r.nombre), el('span', chipCls, chipText));
    card.append(top);
    const date = el('p', 'appt__date');
    date.append(icon('i-calendar'), el('span', null, cap(dayFmt.format(parseISO(r.diaISO)))));
    card.append(date, el('hr', 'appt__rule'), el('h6', 'appt__h', 'Horario(s)'));
    const slots = el('ul', 'appt__slots');
    r.minutos.forEach(m => { const li = el('li'); li.append(icon('i-clock'), el('span', null, fmtTime(m))); slots.append(li); });
    card.append(slots);
    if (r.servicios.length) card.append(line('Servicios:', r.servicios.join(', ')));
    if (r.telefono) card.append(line('WhatsApp:', phoneVisible(r.telefono)));
    if (r.forma || r.talla) card.append(line('Forma:', [r.forma, r.talla && `Talla: ${r.talla}`].filter(Boolean).join(' · ')));
    return card;
  }

  /* ================= Mis citas (clienta) ================= */
  const agendaModal = $('#agendaModal');
  const agendaList = $('#agendaList');
  const agendaEmpty = $('#agendaEmpty');
  const agenda = { tab: 'proximas', items: [], loaded: false };

  function clientCard(r) {
    const tISO = iso(todayD());
    let chipText = 'Guardada', chipCls = 'status';
    if (r.cancelada) { chipText = r.canceladaPor === 'salon' ? 'Cancelada por el salón' : 'Cancelada por ti'; chipCls += ' status--cancel'; }
    const card = cardHead(r, chipText, chipCls);
    const actions = el('div', 'appt__actions');
    if (!r.cancelada && r.diaISO >= tISO) {
      const msg = reservaMsg(r);
      const send = action('act', 'i-chat', `Escribir a ${STUDIO}`, salonUrl(msg));
      send.addEventListener('click', () => copyHint(msg));
      actions.append(send);
      actions.append(cancelControl('Cancelar mi cita', '¿Seguro que quieres cancelar tu cita?', async () => {
        const res = await api('POST', `/reservas/${r.id}/cancelar`);
        if (!res.ok) { toast(res.data.error || 'No pudimos cancelar tu cita. Intenta de nuevo.'); return false; }
        postCancel(r, 'clienta');
        const it = agenda.items.find(x => x.id === r.id);
        if (it) { it.cancelada = true; it.canceladaPor = 'clienta'; }
        toast('Cita cancelada. Ya avisamos al salón.');
        renderAgenda();
        refreshBadge();
        return true;
      }));
    }
    if (actions.children.length) card.append(actions);
    return card;
  }

  function renderAgenda() {
    const all = agenda.items.map(normalize).filter(r => r.diaISO && r.minutos.length);
    const tISO = iso(todayD());
    const tomorrowISO = iso(addDays(todayD(), 1));
    const proximas = agenda.tab === 'proximas';
    const list = proximas ? all.filter(r => r.diaISO >= tISO).sort(byTime) : all.filter(r => r.diaISO < tISO).sort((a, b) => byTime(b, a));

    $('#agendaSub').textContent = session.user ? `Hola, ${session.user.nombre}. Tus reservas por fecha y horario.` : 'Tus reservas por fecha y horario.';
    $('#agendaCount').textContent = String(list.filter(r => !r.cancelada).length);
    $('#agendaCountLabel').textContent = proximas ? 'Citas próximas' : 'Citas anteriores';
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
      rs.forEach(r => day.append(clientCard(r)));
      agendaList.append(day);
    });
    agendaEmpty.hidden = list.length > 0 || !agenda.loaded;
    if (!list.length) agendaEmpty.textContent = proximas ? 'Todavía no tienes citas próximas. Pulsa "Volver a reservar" para agendar la tuya.' : 'No tienes citas anteriores.';
  }

  async function openAgenda() {
    if (modal.classList.contains('is-open')) closeModal(true);
    agenda.items = []; agenda.loaded = false;
    renderAgenda();
    agendaEmpty.hidden = false;
    agendaEmpty.textContent = 'Cargando tus citas…';
    agendaModal.classList.add('is-open');
    agendaModal.setAttribute('aria-hidden', 'false');
    syncScroll();
    closeNav();
    const r = await api('GET', '/reservas/mias');
    if (!r.ok) {
      if (r.status === 401) { closeAgenda(); openAuth('Tu sesión expiró. Inicia sesión de nuevo.'); return; }
      agendaEmpty.textContent = r.data.error || 'No pudimos cargar tus citas.';
      return;
    }
    agenda.items = r.data.reservas;
    agenda.loaded = true;
    renderAgenda();
  }
  function closeAgenda() {
    agendaModal.classList.remove('is-open');
    agendaModal.setAttribute('aria-hidden', 'true');
    syncScroll();
  }
  agendaModal.querySelectorAll('#agendaTabs button').forEach(b => b.addEventListener('click', () => { agenda.tab = b.dataset.tab; renderAgenda(); }));
  $('#agendaAgain').addEventListener('click', () => { closeAgenda(); startBooking(); });

  /* ================= Panel del salón (dueña) ================= */
  const panelModal = $('#panelModal');
  const panelList = $('#panelList');
  const panelEmpty = $('#panelEmpty');
  const panelDay = $('#panelDay');
  const panel = { items: [], sort: 'agregadas', filter: 'todas', day: '', loaded: false };

  async function markMsg(r, enviado) {
    const res = await api('POST', `/admin/reservas/${r.id}/mensaje`, { enviado });
    if (!res.ok) { toast(res.data.error || 'No se pudo guardar el estado del mensaje.'); return false; }
    const it = panel.items.find(x => String(x.id) === r.id);
    if (it) it.mensaje = res.data.reserva.mensaje;
    renderPanel();
    return true;
  }

  async function showPhotos(r, holder, btn) {
    btn.disabled = true;
    btn.textContent = 'Cargando fotos…';
    let shown = 0;
    for (let i = 1; i <= r.fotos; i++) {
      try {
        const res = await fetch(`/api/reservas/${r.id}/foto/${i}`, { headers: { Authorization: 'Bearer ' + session.token } });
        if (!res.ok) continue;
        const url = URL.createObjectURL(await res.blob());
        const a = el('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener';
        const img = el('img'); img.src = url; img.alt = `Referencia ${i} de ${r.nombre}`;
        a.append(img); holder.append(a); shown++;
      } catch (_) { /* siguiente */ }
    }
    btn.hidden = shown > 0;
    if (!shown) { btn.disabled = false; btn.textContent = 'No se pudieron cargar. Reintentar'; }
  }

  function ownerCard(r) {
    let chipText = r.mensaje ? 'Mensaje enviado' : 'Sin mensaje', chipCls = 'status ' + (r.mensaje ? 'status--sent' : 'status--pending');
    if (r.cancelada) { chipText = r.canceladaPor === 'salon' ? 'Cancelada por el salón' : 'Cancelada por la clienta'; chipCls = 'status status--cancel'; }
    const card = cardHead(r, chipText, chipCls);
    if (!r.cancelada) card.classList.add(r.mensaje ? 'appt--sent' : 'appt--pend');
    if (r.cuenta && r.cuenta.email) card.append(el('p', 'appt__acct', `Cuenta: ${r.cuenta.nombre || ''} · ${r.cuenta.email}`));
    if (r.creada) card.append(el('p', 'appt__acct', `Reserva hecha el ${stamp(r.creada)}`));

    if (r.fotos) {
      const holder = el('div', 'appt__photos');
      const b = el('button', 'linkbtn appt__more', `Ver fotos de referencia (${r.fotos})`);
      b.type = 'button';
      b.addEventListener('click', () => showPhotos(r, holder, b));
      card.append(b, holder);
    }

    if (r.cancelada) {
      if (r.canceladaPor === 'salon' && r.telefono) {
        const act = el('div', 'appt__actions');
        act.append(action('act', 'i-send', 'Avisar a la clienta por WhatsApp', waUrl(r.telefono, cancelSalonMsg(r))));
        card.append(act);
      }
      return card;
    }

    const box = el('div', 'msgbox');
    if (r.telefono) {
      const sent = !!r.mensaje;
      const a = action('act ' + (sent ? '' : 'act--fill'), 'i-send', sent ? 'Enviar el mensaje otra vez' : 'Enviar mensaje por WhatsApp', waUrl(r.telefono, OWNER_MSG));
      a.dataset.msg = r.id;
      a.addEventListener('click', () => { setTimeout(() => markMsg(r, true), 400); });
      box.append(a);
    } else {
      box.append(el('p', 'appt__acct', 'Esta reserva no tiene número de WhatsApp.'));
    }
    const st = el('div', 'msgstate ' + (r.mensaje ? 'msgstate--ok' : 'msgstate--pend'));
    if (r.mensaje) {
      st.append(icon('i-check'), el('span', null, `Mensaje enviado el ${stamp(r.mensaje.enviadoEn)}`));
      const undo = el('button', null, 'Deshacer');
      undo.type = 'button';
      undo.addEventListener('click', () => markMsg(r, false));
      st.append(undo);
    } else {
      st.append(el('span', null, 'Mensaje pendiente: aún no se le ha enviado'));
    }
    box.append(st);
    card.append(box);

    if (r.diaISO >= iso(todayD())) {
      const act = el('div', 'appt__actions');
      act.append(cancelControl('Cancelar esta cita', `¿Cancelar la cita de ${r.nombre}?`, async () => {
        const res = await api('POST', `/reservas/${r.id}/cancelar`);
        if (!res.ok) { toast(res.data.error || 'No se pudo cancelar. Intenta de nuevo.'); return false; }
        postCancel(r, 'salon');
        const it = panel.items.find(x => String(x.id) === r.id);
        if (it) { it.cancelada = true; it.canceladaPor = 'salon'; }
        toast('Cita cancelada. Puedes avisar a la clienta por WhatsApp.');
        renderPanel();
        return true;
      }));
      card.append(act);
    }
    return card;
  }

  function renderPanel() {
    const all = panel.items.map(normalize).filter(r => r.diaISO && r.minutos.length);
    const tISO = iso(todayD()), mISO = iso(addDays(todayD(), 1));
    const activas = all.filter(r => !r.cancelada);
    $('#stTotal').textContent = String(activas.length);
    $('#stPend').textContent = String(activas.filter(r => !r.mensaje).length);
    $('#stSent').textContent = String(activas.filter(r => r.mensaje).length);

    const tests = {
      todas: () => true,
      pendientes: r => !r.cancelada && !r.mensaje,
      enviados: r => !r.cancelada && !!r.mensaje,
      hoy: r => !r.cancelada && r.diaISO === tISO,
      manana: r => !r.cancelada && r.diaISO === mISO,
      canceladas: r => r.cancelada
    };
    let list = all.filter(tests[panel.filter] || tests.todas);
    if (panel.day) list = list.filter(r => r.diaISO === panel.day);
    const sorters = {
      agregadas: (a, b) => b.creada.localeCompare(a.creada),
      recientes: (a, b) => byTime(b, a),
      antiguas: (a, b) => byTime(a, b)
    };
    list.sort(sorters[panel.sort] || sorters.agregadas);

    $('#panelSort').querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b.dataset.sort === panel.sort));
    $('#panelFilter').querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b.dataset.f === panel.filter));
    $('#panelDayClear').hidden = !panel.day;

    panelList.textContent = '';
    list.forEach(r => {
      const wrap = el('div', 'panel__item');
      wrap.append(ownerCard(r));
      panelList.append(wrap);
    });
    panelEmpty.hidden = list.length > 0 || !panel.loaded;
    if (!list.length) {
      panelEmpty.textContent = !all.length ? 'Todavía no hay reservas.'
        : panel.filter === 'pendientes' ? '¡Todo al día! No hay reservas pendientes de mensaje.'
        : 'No hay reservas con ese filtro.';
    }
  }

  async function loadPanel() {
    const r = await api('GET', '/admin/reservas');
    if (!r.ok) {
      if (r.status === 401 || r.status === 403) { closePanel(); openAuth('Tu sesión expiró. Inicia sesión de nuevo.'); return false; }
      panelEmpty.hidden = false;
      panelEmpty.textContent = r.data.error || 'No pudimos cargar las reservas.';
      return false;
    }
    panel.items = r.data.reservas;
    panel.loaded = true;
    renderPanel();
    return true;
  }

  async function openPanel() {
    if (modal.classList.contains('is-open')) closeModal(true);
    panel.items = []; panel.loaded = false;
    panelList.textContent = '';
    panelEmpty.hidden = false;
    panelEmpty.textContent = 'Cargando reservas…';
    panelModal.classList.add('is-open');
    panelModal.setAttribute('aria-hidden', 'false');
    syncScroll();
    closeNav();
    await loadPanel();
  }
  function closePanel() {
    panelModal.classList.remove('is-open');
    panelModal.setAttribute('aria-hidden', 'true');
    syncScroll();
  }
  $('#panelSort').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { panel.sort = b.dataset.sort; renderPanel(); } });
  $('#panelFilter').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { panel.filter = b.dataset.f; renderPanel(); } });
  panelDay.addEventListener('change', () => { panel.day = panelDay.value; renderPanel(); });
  $('#panelDayClear').addEventListener('click', () => { panel.day = ''; panelDay.value = ''; renderPanel(); });
  $('#panelRefresh').addEventListener('click', async () => { if (await loadPanel()) toast('Reservas actualizadas.'); });

  /* ================= Ingresar / crear cuenta ================= */
  const authModal = $('#authModal');
  const loginForm = $('#loginForm');
  const regForm = $('#regForm');
  const pwForm = $('#pwForm');
  let pending = null;

  function setAuthTab(tab) {
    $('#authTabs').querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b.dataset.authTab === tab));
    loginForm.hidden = tab !== 'login';
    regForm.hidden = tab !== 'registro';
    pwForm.hidden = tab !== 'clave';
    $('#authTabs').hidden = tab === 'clave';
    $('#authTitle').textContent = tab === 'clave' ? 'Cambiar contraseña' : 'Tu cuenta';
    $('#loginErr').hidden = true;
    $('#regErr').hidden = true;
    $('#pwErr').hidden = true;
  }
  function openAuth(note, tab) {
    const intro = $('#authIntro');
    intro.textContent = note || (tab === 'clave' ? 'Escribe tu contraseña actual y la nueva.' : 'Inicia sesión o crea tu cuenta para reservar y ver tus citas.');
    intro.classList.toggle('is-need', !!note);
    setAuthTab(tab || 'login');
    authModal.classList.add('is-open');
    authModal.setAttribute('aria-hidden', 'false');
    syncScroll();
    closeNav();
    if (!window.matchMedia('(pointer: coarse)').matches) setTimeout(() => (!pwForm.hidden ? $('#pActual') : loginForm.hidden ? $('#rNombre') : $('#lUser')).focus({ preventScroll: true }), 200);
  }
  function closeAuth() {
    authModal.classList.remove('is-open');
    authModal.setAttribute('aria-hidden', 'true');
    syncScroll();
  }
  $('#authTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setAuthTab(b.dataset.authTab); });

  function afterAuth() {
    closeAuth();
    updateNav();
    const p = pending; pending = null;
    if (isOwner()) { openPanel(); return; }
    refreshBadge();
    if (p && p.type === 'reservar') { openModal(p.service); return; }
    if (p && p.type === 'retomar') { toast('Listo, ya puedes enviar tu solicitud.'); return; }
    toast(`¡Hola, ${displayName(session.user)}!`);
  }

  async function submitAuth(form, btn, errEl, path, body) {
    errEl.hidden = true;
    btn.disabled = true;
    btn.classList.add('is-loading');
    const r = await api('POST', path, body);
    btn.disabled = false;
    btn.classList.remove('is-loading');
    if (!r.ok) { errEl.textContent = r.data.error || 'No pudimos continuar. Intenta de nuevo.'; errEl.hidden = false; return; }
    setSession(r.data.token, r.data.usuario);
    form.reset();
    if (r.data.debeCambiar) {
      updateNav();
      openAuth('Entraste con una contraseña temporal. Crea tu propia contraseña para continuar.', 'clave');
      return;
    }
    afterAuth();
  }
  loginForm.addEventListener('submit', e => {
    e.preventDefault();
    const usuario = $('#lUser').value.trim(), password = $('#lPass').value;
    if (!usuario || !password) { $('#loginErr').textContent = 'Escribe tu correo y tu contraseña.'; $('#loginErr').hidden = false; return; }
    submitAuth(loginForm, $('#loginBtn'), $('#loginErr'), '/login', { usuario, password });
  });
  regForm.addEventListener('submit', e => {
    e.preventDefault();
    const nombre = $('#rNombre').value.trim(), email = $('#rEmail').value.trim(), password = $('#rPass').value;
    const err = $('#regErr');
    const bad = m => { err.textContent = m; err.hidden = false; };
    if (nombre.length < 2) return bad('Escribe tu nombre.');
    if (!/^\S+@\S+\.\S{2,}$/.test(email)) return bad('Escribe un correo válido.');
    if (password.length < 8) return bad('La contraseña debe tener al menos 8 caracteres.');
    submitAuth(regForm, $('#regBtn'), err, '/registro', { nombre, email, password });
  });

  pwForm.addEventListener('submit', async e => {
    e.preventDefault();
    const actual = $('#pActual').value, nueva = $('#pNueva').value;
    const err = $('#pwErr');
    const bad = m => { err.textContent = m; err.hidden = false; };
    err.hidden = true;
    if (!actual) return bad('Escribe tu contraseña actual.');
    if (nueva.length < 8) return bad('La contraseña nueva debe tener al menos 8 caracteres.');
    $('#pwBtn').disabled = true;
    const r = await api('POST', '/cambiar-clave', { actual, nueva });
    $('#pwBtn').disabled = false;
    if (!r.ok) return bad(r.data.error || 'No pudimos cambiar la contraseña.');
    setSession(r.data.token, r.data.usuario);
    pwForm.reset();
    updateNav();
    if (pending) { afterAuth(); toast('Contraseña guardada.'); }
    else { closeAuth(); toast('Contraseña actualizada.'); }
  });
  $('#agendaPw').addEventListener('click', () => openAuth(null, 'clave'));

  /* ---------- Cuentas de clientas (panel de la dueña) ---------- */
  const cuentas = { items: [], q: '', loaded: false };
  const TEMP_MSG = (nombre, temporal) => `Hola, ${nombre} ♡\nTu contraseña temporal de ${STUDIO} es: ${temporal}\nEntra con tu correo y esa contraseña; el sistema te pedirá crear la tuya. 💕`;
  const phoneForEmail = email => {
    const m = panel.items.map(normalize).filter(r => r.telefono && r.cuenta && String(r.cuenta.email).toLowerCase() === String(email).toLowerCase()).sort((a, b) => b.creada.localeCompare(a.creada));
    return m.length ? m[0].telefono : '';
  };

  function cuentaCard(c) {
    const card = el('article', 'appt');
    const top = el('div', 'appt__top');
    top.append(el('h5', 'appt__name', c.nombre));
    if (c.debeCambiar) top.append(el('span', 'status status--pending', 'Clave temporal'));
    card.append(top, el('p', 'appt__acct', c.email));
    if (c.creada) card.append(el('p', 'appt__acct', `Cuenta creada el ${stamp(c.creada)}`));
    const result = el('div', 'tempbox');
    result.hidden = true;
    const act = el('div', 'appt__actions');
    act.append(cancelControl('Restablecer contraseña', `¿Crear una contraseña temporal para ${c.nombre}? La contraseña actual dejará de funcionar y se cerrará su sesión.`, async () => {
      const res = await api('POST', '/admin/cuentas/restablecer', { email: c.email });
      if (!res.ok) { toast(res.data.error || 'No se pudo restablecer.'); return false; }
      const temporal = res.data.temporal;
      c.debeCambiar = true;
      result.textContent = '';
      result.append(el('p', 'tempbox__t', 'Contraseña temporal (solo se muestra ahora):'), el('code', 'tempbox__code', temporal));
      const row = el('div', 'appt__actions');
      const copy = el('button', 'act', 'Copiar contraseña');
      copy.type = 'button';
      copy.addEventListener('click', async () => { toast((await copyText(temporal)) ? 'Contraseña copiada.' : 'No se pudo copiar; anótala.'); });
      row.append(copy);
      const tel = phoneForEmail(c.email);
      if (tel) row.append(action('act act--fill', 'i-send', 'Enviar por WhatsApp', waUrl(tel, TEMP_MSG(c.nombre, temporal))));
      else result.append(el('p', 'appt__acct', 'Esta cuenta aún no tiene reservas, así que no tengo su número. Copia la contraseña y envíasela por el medio que uses con ella.'));
      result.append(row);
      result.hidden = false;
      act.hidden = true;
      toast('Contraseña temporal creada.');
      return true;
    }));
    card.append(act, result);
    return card;
  }

  function renderCuentas() {
    const q = cuentas.q.trim().toLowerCase();
    const list = cuentas.items.filter(c => !q || c.nombre.toLowerCase().includes(q) || c.email.toLowerCase().includes(q));
    const box = $('#cuentasList');
    box.textContent = '';
    list.forEach(c => { const w = el('div', 'panel__item'); w.append(cuentaCard(c)); box.append(w); });
    const empty = $('#cuentasEmpty');
    empty.hidden = list.length > 0 || !cuentas.loaded;
    if (!list.length) empty.textContent = cuentas.items.length ? 'No hay cuentas con esa búsqueda.' : 'Todavía no hay cuentas de clientas.';
  }
  async function loadCuentas() {
    const r = await api('GET', '/admin/cuentas');
    if (!r.ok) {
      $('#cuentasEmpty').hidden = false;
      $('#cuentasEmpty').textContent = r.data.error || 'No pudimos cargar las cuentas.';
      return;
    }
    cuentas.items = r.data.cuentas; cuentas.loaded = true;
    renderCuentas();
  }
  $('#panelTabs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const t = b.dataset.ptab;
    $('#panelTabs').querySelectorAll('button').forEach(x => x.classList.toggle('is-active', x === b));
    $('#viewReservas').hidden = t !== 'reservas';
    $('#viewCuentas').hidden = t !== 'cuentas';
    if (t === 'cuentas') { cuentas.loaded = false; $('#cuentasEmpty').hidden = false; $('#cuentasEmpty').textContent = 'Cargando cuentas…'; loadCuentas(); }
  });
  $('#cuentaBuscar').addEventListener('input', e => { cuentas.q = e.target.value; renderCuentas(); });

  // Contraseña olvidada: la clienta escribe al salón y la dueña la restablece desde el panel
  $('#forgotLink').addEventListener('click', () => {
    const typed = $('#lUser').value.trim();
    const who = /@/.test(typed) ? ` Mi correo es ${typed}.` : '';
    $('#forgotLink').href = salonUrl(`Hola, olvidé la contraseña de mi cuenta en ${STUDIO}.${who} ¿Me ayudas a restablecerla? Gracias 💕`);
  });

  function logout() {
    badgeSeq++;
    setSession('', null);
    closeAgenda(); closePanel(); closeAuth();
    if (modal.classList.contains('is-open')) closeModal(true);
    updateNav();
    toast('Cerraste sesión.');
  }

  // Reservar exige cuenta
  function startBooking(service) {
    if (!session.user) { pending = { type: 'reservar', service }; openAuth('Para reservar, primero inicia sesión o crea tu cuenta.', 'registro'); return; }
    if (isOwner()) { toast('Estás en el panel del salón: las reservas las hacen las clientas desde su cuenta.'); openPanel(); return; }
    openModal(service);
  }
  function openCitas() {
    if (!session.user) { openAuth('Inicia sesión para ver tus citas.'); return; }
    if (isOwner()) openPanel(); else openAgenda();
  }

  /* ================= Envío del formulario ================= */
  const fileToDataURL = blob => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearAll();

    if (!isClient()) { closeModal(true); pending = { type: 'retomar' }; openAuth('Tu sesión expiró. Inicia sesión para enviar tu solicitud.'); return; }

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

    let fotos;
    try { fotos = await Promise.all(refs.map(r => fileToDataURL(r.blob))); } catch (_) { fotos = []; }
    const res = await api('POST', '/reservas', {
      nombre: info.nombre, servicios: info.servicios, dia_iso: info.diaISO, minutos: info.minutos,
      forma: info.forma, talla: info.talla, telefono: info.telefono, fotos
    });

    if (!res.ok) {
      submitBtn.disabled = false;
      submitBtn.classList.remove('is-loading');
      if (res.status === 401) { pending = { type: 'retomar' }; openAuth('Tu sesión expiró. Inicia sesión para enviar tu solicitud.'); return; }
      if (res.status === 409) {
        applyTaken([...taken, ...(res.data.ocupados || [])], false);
        refreshAvailability(false);
        const f = setError('horarios', res.data.error || 'Ese horario ya fue tomado. Elige otro.');
        if (f) f.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      toast(res.data.error || 'No pudimos guardar tu solicitud. Intenta de nuevo.');
      return;
    }

    info.id = res.data.reserva.id;
    // Aviso por correo al salón (Netlify Forms). Si falla, la reserva ya está guardada.
    const data = new FormData(form);
    data.set('reserva_id', info.id);
    data.set('nombre', info.nombre);
    data.set('servicios_texto', info.servicios.join(', '));
    data.set('dia', info.dia);
    data.set('dia_iso', info.diaISO);
    data.set('horarios_texto', horariosTxt(info));
    data.set('horarios_min', info.minutos.join(','));
    data.set('telefono_completo', '+' + info.telefono);
    data.set('whatsapp_confirmacion', waUrl(info.telefono, OWNER_MSG));
    for (let i = 1; i <= MAX_REFS; i++) {
      const r = refs[i - 1];
      if (r) data.set(`referencia_${i}`, r.blob, `referencia-${i}.jpg`);
      else data.delete(`referencia_${i}`);
    }
    fetch('/', { method: 'POST', body: data }).catch(() => {});

    showDone(info, true);
    resetForm();
    refreshBadge();
  });

  /* ================= Eventos globales ================= */
  document.addEventListener('click', e => {
    if (e.target.closest('#navUser')) { openCitas(); return; }
    if (e.target.closest('[data-open-auth]')) { e.preventDefault(); if (session.user) logout(); else openAuth(); return; }
    if (e.target.closest('[data-open-agenda]')) { e.preventDefault(); openCitas(); return; }
    if (e.target.closest('[data-close-agenda]')) { closeAgenda(); return; }
    if (e.target.closest('[data-close-auth]')) { closeAuth(); return; }
    if (e.target.closest('[data-close-panel]')) { closePanel(); return; }
    const opener = e.target.closest('[data-open-modal]');
    if (opener) { e.preventDefault(); startBooking(opener.dataset.service); return; }
    if (e.target.closest('[data-close-modal]')) closeModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const openDd = ddEls.find(d => d.classList.contains('is-open'));
      if (openDd && modal.classList.contains('is-open')) { closeDD(openDd); return; }
      if (authModal.classList.contains('is-open')) closeAuth();
      else if (panelModal.classList.contains('is-open')) closePanel();
      else if (agendaModal.classList.contains('is-open')) closeAgenda();
      else if (modal.classList.contains('is-open')) closeModal();
    }
  });

  /* ================= Detalle de cada servicio ================= */
  const SVC_INFO = {
    'Builder Gel': 'Es un gel viscoso utilizado para alargar, reforzar y estructurar las uñas naturales o artificiales. Ofrece gran rigidez, durabilidad y autonivelación, siendo ideal para esculpir extensiones, reparar uñas rotas o crear un refuerzo que evita el levantamiento y aporta fuerza a uñas frágiles, secándose en lámpara.',
    'Soft Gel': 'Extensión a base de un molde prefabricado llamado Tip de Gel que nos brinda resistencia y estructura. Este sistema reduce tiempo. Se puede retocar.',
    'Rubber': 'Más fuerte que un gel normal y de acabado natural, aporta a la uña natural volumen, fuerza y resistencia. No daña la uña natural. Se puede retocar.',
    'Capping': 'Ayuda a prevenir roturas, con una durabilidad de 15 días a más. Un aspecto más natural y prolijo, con protección y flexibilidad; mayor dureza y grosor.',
    'Esmaltado semipermanente': 'Esmaltado sobre tu uña natural con una duración de 15 a 20 días, ideal para mantener la naturalidad de tus manos. Se puede acabar con matte, brillo, efectos o diseño nail art.',
    'Acripie': 'Cuidado y embellecimiento de tus pies con un trabajo detallado que incluye corte, limado y limpieza de cutícula, dejándolos prolijos y radiantes. Lleva más a lo estético y a una forma más detallada, con un diseño que te guste. Lo más conveniente es venir al retiro a las dos semanas y hacerte un set nuevo.'
  };
  const SVC_FALLBACK = 'Escríbenos por WhatsApp y te contamos todos los detalles de este servicio.';
  const svcModal = $('#svcModal');
  let svcLast = null;
  function openSvc(btn) {
    const name = btn.dataset.svc;
    svcLast = btn;
    $('#svcTitle').textContent = name;
    $('#svcText').textContent = SVC_INFO[name] || SVC_FALLBACK;
    $('#svcIco').setAttribute('href', '#' + btn.dataset.ico);
    $('#svcBook').dataset.service = name;
    svcModal.classList.add('is-open');
    svcModal.setAttribute('aria-hidden', 'false');
    svcModal.querySelector('.svcmodal__card').focus({ preventScroll: true });
  }
  function closeSvc(restore) {
    if (!svcModal.classList.contains('is-open')) return;
    svcModal.classList.remove('is-open');
    svcModal.setAttribute('aria-hidden', 'true');
    if (restore !== false && svcLast) svcLast.focus({ preventScroll: true });
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-svc]');
    if (b) { openSvc(b); return; }
    if (e.target.closest('[data-close-svc]')) { closeSvc(); return; }
    if (e.target.closest('#svcBook')) { const s = $('#svcBook').dataset.service; closeSvc(false); startBooking(s); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSvc(); });

  /* ================= Inicio ================= */
  renderCalendar();
  renderSlots();
  updateStatus();
  refreshDesignHint();
  updateNav();
  if (session.user) {
    api('GET', '/yo').then(r => { if (r.ok) refreshBadge(); });
  }
})();
