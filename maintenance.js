(() => {
  'use strict';
  const responder = document.body.dataset.responder === 'true';
  const button = document.getElementById('maintenance-toggle');
  const status = document.getElementById('maintenance-status');
  let enabled = false, known = false, saving = false, revision = 0;
  let error = '', previousFocus = null;

  const screen = document.createElement('section');
  screen.className = 'maintenance-screen';
  screen.hidden = true;
  screen.setAttribute('aria-labelledby', 'maintenance-title');
  screen.innerHTML = '<div class="maintenance-card"><h1 id="maintenance-title" tabindex="-1">Una breve pausa</h1><p role="status">La página está en mantenimiento. Volverá a abrirse automáticamente en cuanto esté disponible.</p></div>';
  if (!responder) document.body.append(screen);

  function render() {
    const visibilityChanged = !responder && screen.hidden === enabled;
    if (visibilityChanged && enabled) previousFocus = document.activeElement;
    document.body.dataset.maintenance = String(enabled);
    if (button) {
      button.disabled = !known || saving;
      button.textContent = saving ? 'Guardando…' : !known ? 'Comprobando…' : enabled ? 'Finalizar mantenimiento' : 'Activar mantenimiento';
      button.setAttribute('aria-pressed', String(enabled));
      button.setAttribute('aria-busy', String(saving));
    }
    if (status) {
      const statusText = error || (enabled
        ? 'Mantenimiento activo. Los visitantes ven el aviso y el envío está en pausa.'
        : known ? 'El chat está disponible.' : 'Comprobando el estado de la página…');
      if (status.textContent !== statusText) status.textContent = statusText;
    }
    if (visibilityChanged) {
      screen.hidden = !enabled;
      if (enabled) {
        screen.querySelector('h1').focus({ preventScroll: true });
      }
    }
    window.dispatchEvent(new CustomEvent('maintenancechange', { detail: { enabled, known } }));
    if (visibilityChanged && !enabled && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }

  function apply(value) {
    if (typeof value?.enabled !== 'boolean') throw Error('Estado inválido');
    enabled = value.enabled;
    known = true;
    error = '';
    render();
  }

  async function refresh() {
    if (saving) return;
    const startedAt = revision;
    try {
      const response = await fetch('/api/maintenance', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw Error();
      const value = await response.json();
      if (startedAt === revision && !saving) apply(value);
    } catch {
      if (startedAt !== revision || saving) return;
      error = 'No se pudo comprobar el estado de la página. Reconectando…';
      render();
    }
  }

  async function toggle() {
    if (!known || saving) return;
    saving = true;
    revision++;
    error = '';
    render();
    try {
      const response = await fetch('/api/maintenance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !enabled }),
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw Error();
      apply(await response.json());
    } catch {
      error = 'No se pudo confirmar el cambio. Inténtalo de nuevo.';
    } finally {
      saving = false;
      revision++;
      render();
    }
  }

  window.urpyMaintenance = Object.freeze({
    get enabled() { return enabled; },
    // A send can encounter maintenance before the next status poll.
    markActive() { revision++; apply({ enabled: true }); }
  });
  button?.addEventListener('click', toggle);
  async function poll() {
    await refresh();
    setTimeout(poll, 2000);
  }
  render();
  if (location.protocol !== 'file:') poll();
  else if (status) status.textContent = 'Abre la página desde el servidor para gestionar el mantenimiento.';
})();
