const timeZone = 'America/Sao_Paulo';
const dayKey = new Intl.DateTimeFormat('sv-SE', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'});
const dateLabel = new Intl.DateTimeFormat('es', {timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'});
const stamp = new Intl.DateTimeFormat('es', {timeZone, dateStyle: 'long', timeStyle: 'medium'});
const percent = new Intl.NumberFormat('es', {style: 'percent', maximumFractionDigits: 1});
const byId = id => document.getElementById(id);

function item(tag, label) {
  const node = document.createElement(tag);
  node.textContent = label;
  return node;
}

function renderAudience(data) {
  const note = byId('audience-note');
  const charts = byId('breakdown');
  charts.replaceChildren();
  if (!data) {
    note.textContent = 'No se pudo cargar la audiencia.';
    return;
  }
  const stats = data.audiencia;
  if (!stats) {
    note.textContent = 'Las estadísticas aparecerán al reunir 10 participaciones voluntarias. Se agrupan para proteger la privacidad de cada visita.';
    return;
  }
  note.textContent = stats.total + ' participaciones voluntarias. Los porcentajes se actualizan en grupos de 10. Las categorías poco frecuentes se agrupan en «Otros».';
  const fields = {dispositivo: 'Dispositivos', sistema: 'Sistemas operativos', navegador: 'Navegadores', idioma: 'Idiomas'};
  for (const [field, heading] of Object.entries(fields)) {
    const group = document.createElement('section');
    group.append(item('h3', heading));
    for (const [name, count] of Object.entries(stats[field]).sort((a, b) => b[1] - a[1])) {
      const row = document.createElement('div');
      const bar = document.createElement('meter');
      bar.setAttribute('aria-hidden', 'true');
      bar.max = stats.total;
      bar.value = count;
      row.append(item('span', name), bar, item('span', percent.format(count / stats.total)));
      group.append(row);
    }
    charts.append(group);
  }
}

export function initActivity(request, dialog) {
  const buttons = dialog.querySelectorAll('.views button');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const candidate of buttons) {
        candidate.setAttribute('aria-pressed', String(candidate === button));
        byId(candidate.getAttribute('aria-controls')).hidden = candidate !== button;
      }
    });
  }
  let days = 7;
  let dates, stats, lastRender;
  function renderDays() {
    const today = dayKey.format(new Date());
    const byDay = {};
    for (const date of dates ?? []) {
      const key = dayKey.format(new Date(date));
      byDay[key] = (byDay[key] ?? 0) + 1;
    }
    const visits = stats?.visitas;
    const start = Object.keys(visits ?? {}).sort()[0];
    const oldest = [start, ...Object.keys(byDay)].filter(Boolean).sort()[0] ?? today;
    const rows = [];
    const cursor = new Date(today);
    // Las claves ya representan días de São Paulo. Usar UTC evita otro cambio de huso.
    for (let i = 0; i < days; i++) {
      const key = cursor.toISOString().slice(0, 10);
      const row = document.createElement('tr');
      const label = item('th', i === 0 ? 'Hoy' : dateLabel.format(cursor));
      label.scope = 'row';
      row.append(label, item('td', visits && key >= (start ?? today) ? visits[key] ?? 0 : '—'),
        item('td', dates ? byDay[key] ?? 0 : '—'));
      rows.push(row);
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    byId('daily-list').replaceChildren(...rows);
    byId('more-days').hidden = cursor.toISOString().slice(0, 10) < oldest;
    byId('daily-note').textContent = (start ? 'Visitas desde el ' + dateLabel.format(new Date(start)) + '. ' : '') +
      'Cada carga de la portada cuenta como una visita. Una apertura se cuenta al mostrarse la carta. El guion indica que no hay datos.';
  }
  byId('more-days').addEventListener('click', () => { days += 7; renderDays(); });

  let busy = false;
  return async function refresh() {
    if (!dialog.open || document.hidden || busy) return;
    busy = true;
    try {
      // Un fallo en las estadísticas no impide consultar el historial y viceversa.
      const [history, summary] = await Promise.allSettled([request('/estado'), request('/estadisticas')]);
      if (history.status === 'fulfilled') dates = history.value.aberturas;
      if (summary.status === 'fulfilled') stats = summary.value;
      byId('history-status').textContent = [history, summary].some(r => r.status === 'rejected')
        ? 'No se pudieron actualizar todos los datos. Se volverá a intentar.'
        : 'Totales acumulados · Hora de São Paulo';
      const version = JSON.stringify([dayKey.format(new Date()), dates, stats]);
      if (version === lastRender) return;
      byId('visits-count').textContent = stats ? Object.values(stats.visitas).reduce((sum, n) => sum + n, 0) : '—';
      byId('openings-count').textContent = dates?.length ?? '—';
      byId('history-list').replaceChildren(...(dates?.length
        ? dates.map(date => item('li', stamp.format(new Date(date))))
        : [item('li', dates ? 'Sin aperturas registradas.' : 'No se pudo cargar el historial.')]));
      renderDays();
      renderAudience(stats);
      lastRender = version;
    } finally {
      busy = false;
    }
  };
}
