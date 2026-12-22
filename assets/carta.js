(async () => {
  'use strict';

  const historyRoute = location.pathname.replace(/\/$/, '') === '/acessos';
  let token = location.hash.slice(1);
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (!/^[a-f0-9]{64}$/.test(token)) token = '';
  const access = document.getElementById('access');
  const accessNote = document.getElementById('access-note');
  const page = document.getElementById('home');
  const openButton = document.getElementById('open-letter');
  const records = document.getElementById('history');

  async function request(path, event) {
    const headers = token ? {Authorization: 'Bearer ' + token} : {};
    if (event) headers['X-Apertura'] = event.id;
    if (event?.comprobante) headers['X-Comprobante'] = event.comprobante;
    const response = await fetch('/api/carta' + path, {
      method: event ? 'POST' : 'GET', headers, cache: 'no-store',
      credentials: 'omit', redirect: 'error', keepalive: Boolean(event),
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw Error('Acceso no disponible');
    if (response.status !== 204) return response.json();
  }

  if (location.protocol === 'file:') {
    accessNote.textContent = 'Abre el sitio desde el servidor para ver la carta.';
    return;
  }

  async function authorizeOwner() {
    const form = document.getElementById('owner-access');
    const field = document.getElementById('access-key');
    document.title = 'Historial de aperturas';
    access.querySelector('h1').textContent = 'Acceso privado';
    accessNote.textContent = 'Usa tu enlace privado o introduce la clave de autor.';
    async function validate(key) {
      if (!/^[a-f0-9]{64}$/.test(key)) return null;
      token = key;
      const data = await request('').catch(() => null);
      if (data?.autor) return data;
      token = '';
      return null;
    }
    const data = await validate(token);
    if (data) return data;
    form.hidden = false;
    return new Promise(resolve => {
      form.onsubmit = async event => {
        event.preventDefault();
        if (field.disabled) return;
        field.disabled = true;
        const result = await validate(field.value.trim().split('#').pop());
        field.value = '';
        field.disabled = false;
        if (result) {
          form.onsubmit = null;
          resolve(result);
        } else {
          accessNote.textContent = 'No se pudo verificar la clave de autor.';
          field.focus();
        }
      };
    });
  }

  let cover;
  try {
    cover = historyRoute ? await authorizeOwner() : await request('');
  } catch {
    accessNote.textContent = 'No se pudo acceder a la carta. Vuelve a intentarlo.';
    return;
  }
  const owner = cover.autor;
  page.querySelector('h1 span').textContent = cover.titulo;
  page.querySelector('h1 em').textContent = cover.destacado;
  page.querySelector('.message').textContent = cover.mensaje.join('\n');
  access.hidden = true;
  page.hidden = false;

  const audio = document.getElementById('loveSong');
  const play = document.getElementById('play');
  const player = document.querySelector('.player');
  const seek = document.getElementById('seek');
  const error = document.getElementById('audio-error');
  const letter = document.getElementById('letter');
  const body = document.getElementById('letter-body');
  const zoom = document.getElementById('zoom-letter');
  let userPaused = false;
  let waitingForTouch = true;
  audio.volume = 0.72;

  function syncButton() {
    const label = audio.paused ? 'Reproducir música' : 'Pausar música';
    play.setAttribute('aria-label', label);
    play.title = label;
    play.classList.toggle('playing', !audio.paused);
  }

  async function startMusic() {
    if (window.urpyMaintenance?.enabled || userPaused) return;
    try {
      await audio.play();
    } catch (reason) {
      if (reason.name === 'NotAllowedError') waitingForTouch = true;
      else if (reason.name !== 'AbortError') error.hidden = false;
    }
  }

  function unlock(event) {
    if (records.open || event.target.closest?.('#open-history')) return;
    if (!waitingForTouch || play.contains(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.type === 'keydown' && ![' ', 'Enter'].includes(event.key)) return;
    startMusic();
  }

  // Abrir la carta también permite iniciar el audio en móviles.
  document.addEventListener('click', unlock, true);
  document.addEventListener('keydown', unlock, true);
  audio.addEventListener('play', () => {
    waitingForTouch = false;
    error.hidden = true;
    syncButton();
  });
  audio.addEventListener('pause', syncButton);
  audio.addEventListener('error', () => { error.hidden = false; });
  play.addEventListener('click', () => {
    userPaused = !audio.paused;
    if (userPaused) audio.pause();
    else startMusic();
  });

  function formatTime(seconds) {
    return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  }

  function syncPosition() {
    if (!Number.isFinite(audio.duration) || !audio.duration) return;
    seek.max = Math.floor(audio.duration);
    seek.disabled = false;
    seek.value = Math.floor(audio.currentTime);
    const position = formatTime(audio.currentTime) + ' de ' + formatTime(audio.duration);
    seek.setAttribute('aria-valuetext', position);
    seek.title = position;
    seek.parentElement.style.setProperty('--progress', audio.currentTime / audio.duration * 100 + '%');
  }
  audio.addEventListener('loadedmetadata', syncPosition);
  audio.addEventListener('durationchange', syncPosition);
  audio.addEventListener('timeupdate', syncPosition);
  seek.addEventListener('input', () => {
    audio.currentTime = seek.valueAsNumber;
    syncPosition();
  });

  function line(tag, text, className = '') {
    const element = document.createElement(tag);
    element.textContent = text;
    element.className = className;
    return element;
  }

  function setZoom(enlarged) {
    letter.classList.toggle('enlarged', enlarged);
    zoom.querySelector('span').textContent = enlarged ? 'Reducir' : 'Ampliar';
    body.scrollLeft = (body.scrollWidth - body.clientWidth) / 2;
    if (!enlarged) body.scrollTop = 0;
  }
  zoom.addEventListener('click', () => setZoom(!letter.classList.contains('enlarged')));

  async function displayLetter() {
    const text = await request('/texto');
    zoom.hidden = !text.foto;
    if (text.foto) {
      const photo = new Image();
      photo.className = 'manuscript';
      photo.alt = 'Mi carta escrita a mano';
      photo.src = text.foto;
      await photo.decode();
      photo.addEventListener('click', () => zoom.click());
      body.replaceChildren(photo);
    } else {
      body.replaceChildren(line('h2', text.saludo), ...text.parrafos.map(p => line('p', p)),
        line('p', text.firma, 'signature'));
    }
    return text.apertura;
  }

  async function recordOpening(event = {id: crypto.randomUUID()}) {
    try {
      await request('/abrir', event);
    } catch {
      // Si la respuesta se perdió, la misma clave evita repetir la apertura.
      await request('/abrir', event).catch(() => {});
    }
  }

  async function openLetter() {
    if (window.urpyMaintenance?.enabled || openButton.disabled || letter.open) return;
    const failure = document.getElementById('letter-error');
    failure.hidden = true;
    openButton.disabled = true;
    try {
      const receipt = await displayLetter();
      if (window.urpyMaintenance?.enabled || document.hidden) return;
      openButton.disabled = false;
      openButton.focus({preventScroll: true});
      letter.append(player);
      letter.showModal();
      letter.querySelector('.paper').scrollTop = 0;
      if (!owner) void recordOpening(receipt);
    } catch {
      failure.hidden = false;
    } finally {
      openButton.disabled = false;
    }
  }
  openButton.addEventListener('click', () => openLetter());
  document.getElementById('close-letter').addEventListener('click', () => letter.close());
  letter.addEventListener('click', event => {
    if (event.target === letter) letter.close();
  });
  letter.addEventListener('close', () => {
    setZoom(false);
    body.replaceChildren();
    page.append(player);
  });

  if (owner) {
    document.getElementById('opening-note').hidden = false;
    openButton.setAttribute('aria-describedby', 'opening-note');
    const show = document.getElementById('open-history');
    const status = document.getElementById('history-status');
    const list = document.getElementById('history-list');
    const formatter = new Intl.DateTimeFormat('es', {
      dateStyle: 'long', timeStyle: 'medium', timeZone: 'America/Sao_Paulo'
    });
    let last = '';
    let updating = false;
    async function refresh() {
      if (updating || document.hidden) return;
      updating = true;
      try {
        const {aberturas} = await request('/estado');
        show.textContent = 'Historial de aperturas (' + aberturas.length + ')';
        status.textContent = aberturas.length ? 'Hora de São Paulo' : 'Sin aperturas registradas.';
        if (last !== aberturas[0]) {
          list.replaceChildren(...aberturas.map(date => line('li', formatter.format(new Date(date)))));
          last = aberturas[0];
        }
      } catch {
        status.textContent = 'No se pudo actualizar el historial.';
      } finally {
        updating = false;
      }
    }
    show.hidden = false;
    show.addEventListener('click', () => {
      if (!historyRoute) records.append(player);
      records.showModal();
      refresh();
    });
    records.addEventListener('close', () => page.append(player));
    document.getElementById('close-history').addEventListener('click', () => records.close());
    document.addEventListener('visibilitychange', refresh);
    setInterval(refresh, 10000);
    if (historyRoute) show.click();
    else refresh();
  }

  let inMaintenance = false;
  window.addEventListener('maintenancechange', () => {
    if (window.urpyMaintenance.enabled) {
      inMaintenance = true;
      letter.close();
      records.close();
      audio.pause();
    } else if (inMaintenance) {
      inMaintenance = false;
      startMusic();
    }
  });

  audio.src = 'assets/audio/matecana-gracias-amor.mp3';
  syncButton();
  syncPosition();
  if (!historyRoute) startMusic();
  if (!owner) {
    if (document.hidden) document.addEventListener('visibilitychange', openLetter, {once: true});
    else openLetter();
  }
})();
