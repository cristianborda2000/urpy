'use strict';

const assert = require('node:assert/strict');
const {registrar, resumen} = require('./lib/estadisticas.cjs');

const vacio = {};
const sinCabeceras = { get() { assert.fail('Una visita no debe leer cabeceras'); } };
const visitar = (estado, fecha) => registrar(estado, 'visita', sinCabeceras, new Date(fecha));
const primera = visitar(vacio, '2026-01-01T02:59:59.999Z');
const segunda = visitar(primera, '2026-01-01T03:00:00.000Z');
let estado = visitar(segunda, '2026-01-01T15:15:15.000Z');
const visitas = {'2025-12-31': 1, '2026-01-01': 2};
assert.deepEqual(resumen(vacio), {visitas: {}, audiencia: null});
assert.deepEqual(primera, {visitas: {'2025-12-31': 1}});
assert.deepEqual(estado, {visitas});
assert.throws(() => registrar(estado, 'otro', sinCabeceras), TypeError);

function compartir(cantidad, agente, idioma) {
  const headers = new Headers({
    'user-agent': agente, 'accept-language': idioma,
    'x-forwarded-for': '192.0.2.1', cookie: 'id=secreto',
  });
  for (let i = 0; i < cantidad; i++) {
    const anterior = JSON.stringify(estado);
    const siguiente = registrar(estado, 'compartir', headers);
    assert.equal(JSON.stringify(estado), anterior);
    const datos = JSON.stringify(siguiente);
    assert.doesNotMatch(datos, /secreto|192\.0\.2\.1|2026-01-01T|modelo|Chrome\/|es-PE|pt-BR|ejemplo|cookie/);
    estado = JSON.parse(datos);
  }
}

compartir(4, 'Android 15 modelo-secreto Chrome/120 Mobile Safari/537', 'es-PE,es;q=0.9');
compartir(3, 'Windows NT 10.0 Chrome/121 Safari/537 Edg/121', 'pt-BR');
compartir(2, 'iPad Mobile Safari/605', 'en-GB');
assert.deepEqual(resumen(estado), {visitas, audiencia: null});
compartir(1, 'Linux Firefox/100', 'qu-PE');
const primerLote = {
  total: 10,
  dispositivo: {Celular: 4, Computadora: 4, Otros: 2},
  sistema: {Android: 4, Windows: 3, Otros: 3},
  navegador: {Chrome: 4, Edge: 3, Otros: 3},
  idioma: {Español: 4, Portugués: 3, Otros: 3},
};
assert.deepEqual(estado, {visitas, audiencia: primerLote});
compartir(2, 'iPad Mobile Safari/605', 'en-US');
compartir(7, 'iPhone Mobile FxiOS/124 Safari/605', 'ES-MX');
assert.deepEqual(resumen(estado), {visitas, audiencia: primerLote});
compartir(1, 'ejemplo', 'ejemplo');
const resultado = resumen(estado);
assert.deepEqual(resultado, {visitas, audiencia: {
  total: 20,
  dispositivo: {Celular: 11, Computadora: 4, Otros: 5},
  sistema: {Android: 4, Windows: 3, iOS: 9, Otros: 4},
  navegador: {Chrome: 4, Edge: 3, Firefox: 7, Otros: 6},
  idioma: {Español: 11, Portugués: 3, Otros: 6},
}});
const {total, ...dimensiones} = resultado.audiencia;
for (const dimension of Object.values(dimensiones)) {
  assert.equal(Object.values(dimension).reduce((a, b) => a + b), total);
}
assert.equal(resultado.audiencia.dispositivo.Celular * 100 / total, 55);
resultado.audiencia.total = 0;
assert.equal(resumen(estado).audiencia.total, 20);

let sinDatos = {};
for (let i = 0; i < 10; i++) sinDatos = registrar(sinDatos, 'compartir', new Headers());
assert.deepEqual(resumen(sinDatos), {visitas: {}, audiencia: {
  total: 10, dispositivo: {Otro: 10}, sistema: {Otro: 10}, navegador: {Otro: 10}, idioma: {Otro: 10},
}});
console.log('Estadísticas verificadas: horario, privacidad, lotes y proporciones.');
