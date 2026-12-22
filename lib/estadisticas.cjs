'use strict';

const diaLocal = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});
const idiomas = {
  es: 'Español', pt: 'Portugués', en: 'Inglés', fr: 'Francés', de: 'Alemán',
  it: 'Italiano', zh: 'Chino', ja: 'Japonés', ko: 'Coreano', ar: 'Árabe',
  ru: 'Ruso', hi: 'Hindi', nl: 'Neerlandés', qu: 'Quechua',
};

function idiomaPrincipal(valor) {
  const codigo = /^\s*([a-z]{2})(?=[-,;\s]|$)/i.exec(valor)?.[1].toLowerCase();
  return idiomas[codigo] ?? 'Otro';
}

function sistema(agente) {
  if (/iPad|iPhone|iPod|Macintosh.*Mobile/i.test(agente)) return 'iOS';
  if (/Android/i.test(agente)) return 'Android';
  if (/Windows/i.test(agente)) return 'Windows';
  if (/CrOS/i.test(agente)) return 'ChromeOS';
  if (/Macintosh|Mac OS X/i.test(agente)) return 'macOS';
  if (/Linux/i.test(agente)) return 'Linux';
  return 'Otro';
}

function dispositivo(agente, plataforma) {
  if (/iPad|Tablet|Macintosh.*Mobile/i.test(agente)) return 'Tableta';
  if (/Mobile|iPhone|iPod/i.test(agente)) return 'Celular';
  if (plataforma === 'Android') return 'Tableta';
  return plataforma === 'Otro' ? 'Otro' : 'Computadora';
}

function navegador(agente) {
  if (/Edg(e|A|iOS)?\//i.test(agente)) return 'Edge';
  if (/OPR|OPiOS|Opera/i.test(agente)) return 'Opera';
  if (/SamsungBrowser/i.test(agente)) return 'Samsung Internet';
  if (/Firefox|FxiOS/i.test(agente)) return 'Firefox';
  if (/Chrome|CriOS/i.test(agente)) return 'Chrome';
  if (/Safari/i.test(agente)) return 'Safari';
  return 'Otro';
}

function contadores() {
  return {total: 0, dispositivo: {}, sistema: {}, navegador: {}, idioma: {}};
}

function sumar(grupo, clave, cantidad = 1) {
  grupo[clave] = (grupo[clave] ?? 0) + cantidad;
}

function registrar(estado, tipo, cabeceras, ahora = new Date()) {
  const nuevo = structuredClone(estado);
  if (tipo === 'visita') {
    sumar(nuevo.visitas ??= {}, diaLocal.format(ahora));
    return nuevo;
  }
  if (tipo !== 'compartir') throw new TypeError('Tipo de estadística desconocido');

  // Solo con consentimiento. Cada dimensión se suma por separado, sin fecha ni identificador.
  const lote = nuevo.pendiente ??= contadores();
  const agente = cabeceras.get('user-agent') ?? '';
  const plataforma = sistema(agente);
  sumar(lote.dispositivo, dispositivo(agente, plataforma));
  sumar(lote.sistema, plataforma);
  sumar(lote.navegador, navegador(agente));
  sumar(lote.idioma, idiomaPrincipal(cabeceras.get('accept-language') ?? ''));
  lote.total++;

  // No se publican cambios individuales ni se acumulan las etiquetas poco frecuentes.
  if (lote.total === 10) {
    const audiencia = nuevo.audiencia ??= contadores();
    audiencia.total += lote.total;
    for (const campo of ['dispositivo', 'sistema', 'navegador', 'idioma']) {
      for (const etiqueta of Object.keys(lote[campo]).sort()) {
        const cantidad = lote[campo][etiqueta];
        sumar(audiencia[campo], cantidad < 3 ? 'Otros' : etiqueta, cantidad);
      }
    }
    delete nuevo.pendiente;
  }
  return nuevo;
}

function resumen(estado) {
  return structuredClone({visitas: estado.visitas ?? {}, audiencia: estado.audiencia ?? null});
}

module.exports = {registrar, resumen};
