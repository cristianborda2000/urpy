import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { BlobPreconditionFailedError } from '@vercel/blob';
import { handleCarta } from './lib/carta-vercel.mjs';
import { contadores } from './lib/estadisticas-blob.mjs';

const origen = 'https://carta.example';
const autor = 'ab'.repeat(32);
const invitacion = 'cd'.repeat(32);
const portada = { titulo: 'Una', destacado: 'carta', mensaje: ['Una frase', 'Otra'] };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const hash = datos => createHash('sha256').update(datos).digest('hex');
const config = { ...portada, autor: hash(autor), invitacion: hash(invitacion), huella: hash(png) };

let foto = null;
const aperturas = new Map();
const storage = {
  async readPhoto() { return foto && Buffer.from(foto); },
  async savePhoto(datos) { foto = Buffer.from(datos); },
  async register(id) {
    if (!aperturas.has(id)) aperturas.set(id, new Date(Date.UTC(2026, 0, 1, 0, aperturas.size)).toISOString());
  },
  async dates() { return [...aperturas.values()].reverse(); },
};

// Cada lector obtiene su propia copia, incluso si otro escritor cambia la versión.
let documento = null;
let version = 0;
let colisiones = 0;
let versionesCaducadas = 0;
const blob = {
  async get(nombre, opciones) {
    assert.equal(nombre, 'prueba.json');
    assert.equal(opciones.access, 'private');
    assert.equal(opciones.useCache, false);
    if (documento === null) return null;
    return {statusCode: 200, stream: new Response(documento).body, blob: {etag: 'v' + version}};
  },
  async put(nombre, contenido, opciones) {
    assert.equal(nombre, 'prueba.json');
    assert.equal(opciones.access, 'private');
    assert.equal(opciones.addRandomSuffix, false);
    assert.doesNotMatch(contenido, /modelo-privado|pt-BR|Firefox\/100|[a-f0-9]{64}/i);
    if (!opciones.allowOverwrite) {
      assert.equal(opciones.ifMatch, undefined);
      if (documento !== null) {
        colisiones++;
        throw Error('El documento ya existe');
      }
    } else {
      assert.ok(opciones.ifMatch);
      if (opciones.ifMatch !== 'v' + version) {
        versionesCaducadas++;
        throw new BlobPreconditionFailedError();
      }
    }
    documento = contenido;
    version++;
  },
};
const counters = contadores('prueba.json', blob);

async function solicitar(ruta, clave, {
  metodo = 'GET', cuerpo, evento, comprobante, sitio = origen, cabeceras,
} = {}) {
  const headers = {...cabeceras};
  if (sitio) headers.Origin = sitio;
  if (clave) headers.Authorization = 'Bearer ' + clave;
  if (evento) headers['X-Apertura'] = evento;
  if (comprobante) headers['X-Comprobante'] = comprobante;
  if (cuerpo) headers['Content-Type'] = 'image/png';
  const url = origen + '/api/carta' + (ruta ? '/' + ruta : '');
  const request = new Request(url, { method: metodo, headers, body: cuerpo });
  return handleCarta(request, ruta, { config, storage, counters });
}

async function leer(ruta, clave) {
  const respuesta = await solicitar(ruta, clave);
  assert.equal(respuesta.status, 200, 'GET /api/carta/' + ruta);
  return respuesta.json();
}

const carga = { metodo: 'PUT', cuerpo: png };
const apertura = { metodo: 'POST', evento: randomUUID() };
const externa = 'https://otro.example';

async function probarEstadisticas() {
  const datos = {'User-Agent': 'Windows modelo-privado Firefox/100', 'Accept-Language': 'pt-BR'};
  const visita = {metodo: 'POST', cabeceras: {...datos, 'X-Estadistica': 'visita'}};
  const compartir = {metodo: 'POST', cabeceras: {...datos, 'X-Estadistica': 'compartir'}};
  async function comprobar(clave, opciones, codigo) {
    const respuesta = await solicitar('estadisticas', clave, opciones);
    assert.equal(respuesta.status, codigo);
    assert.match(respuesta.headers.get('cache-control'), /no-store/);
    assert.equal(await respuesta.text(), '');
  }
  const reporte = () => leer('estadisticas', autor);
  for (const clave of [undefined, '00'.repeat(32), invitacion]) await comprobar(clave, {}, 403);
  for (const clave of [autor, '00'.repeat(32)]) await comprobar(clave, compartir, 403);
  for (const sitio of [null, externa]) await comprobar(undefined, {...visita, sitio}, 403);
  await comprobar(undefined, {metodo: 'PUT'}, 405);
  await comprobar(undefined, {metodo: 'POST'}, 400);
  await comprobar(invitacion, {metodo: 'POST', cabeceras: {'X-Estadistica': 'otro'}}, 400);
  await comprobar(undefined, {...compartir, cuerpo: 'datos sin longitud'}, 400);
  await comprobar(invitacion, {...visita, cabeceras: {...visita.cabeceras, 'Content-Length': '2'}, cuerpo: '{}'}, 400);
  assert.deepEqual(await reporte(), {visitas: {}, audiencia: null});
  assert.equal(documento, null);

  // Dos altas simultáneas y dos actualizaciones con la misma ETag.
  await Promise.all([comprobar(undefined, visita, 204), comprobar(invitacion, visita, 204)]);
  assert.equal(colisiones, 1);
  const {visitas} = await reporte();
  assert.equal(Object.values(visitas).reduce((a, b) => a + b), 2);
  assert.deepEqual(JSON.parse(documento), {visitas});
  await Promise.all([comprobar(undefined, compartir, 204), comprobar(invitacion, compartir, 204)]);
  assert.equal(versionesCaducadas, 1);
  for (let i = 2; i < 9; i++) await comprobar(undefined, compartir, 204);
  assert.deepEqual(await reporte(), {visitas, audiencia: null});
  await comprobar(undefined, compartir, 204);
  const esperado = {visitas, audiencia: {
    total: 10, dispositivo: {Computadora: 10}, sistema: {Windows: 10},
    navegador: {Firefox: 10}, idioma: {Portugués: 10},
  }};
  assert.deepEqual(await reporte(), esperado);
  assert.deepEqual(await contadores('prueba.json', blob).summary(), esperado);
  assert.equal(version, 12);
  assert.equal(aperturas.size, 0);
}

const fetchOriginal = globalThis.fetch;
let llamadasExternas = 0;
globalThis.fetch = async () => {
  llamadasExternas++;
  throw Error('La prueba de la carta no admite tráfico de red');
};

try {
  await probarEstadisticas();
  for (const clave of ['incorrecta', '00'.repeat(32), config.autor]) {
    for (const ruta of ['', 'texto', 'estado']) {
      assert.equal((await solicitar(ruta, clave)).status, 403);
    }
    assert.equal((await solicitar('texto', clave, carga)).status, 403);
    assert.equal((await solicitar('abrir', clave, apertura)).status, 403);
  }
  assert.deepEqual(await leer(''), { ...portada, autor: false });
  assert.equal((await solicitar('estado')).status, 403);
  assert.equal((await solicitar('texto', undefined, carga)).status, 403);
  assert.equal((await solicitar('estado', invitacion)).status, 403);
  assert.equal((await solicitar('abrir', autor, apertura)).status, 403);
  assert.equal((await solicitar('texto', invitacion, carga)).status, 403);
  assert.equal((await solicitar('texto', autor, { ...carga, sitio: externa })).status, 403);
  assert.equal((await solicitar('abrir', invitacion, { ...apertura, sitio: externa })).status, 403);
  assert.equal(foto, null);
  assert.deepEqual(await leer('estado', autor), { aberturas: [] });

  // Incluso un PNG con la firma correcta debe coincidir con la huella de la carta.
  const alterado = Buffer.from(png);
  alterado[alterado.length - 1] ^= 1;
  const rechazo = await solicitar('texto', autor, { ...carga, cuerpo: alterado });
  assert.ok(rechazo.status >= 400 && rechazo.status < 500);
  assert.equal(foto, null);
  assert.equal((await solicitar('texto', autor, carga)).status, 204);
  assert.deepEqual(foto, png);

  const imagen = 'data:image/png;base64,' + png.toString('base64');
  for (const clave of [autor, invitacion]) {
    assert.deepEqual(await leer('', clave), { ...portada, autor: clave === autor });
    assert.deepEqual(await leer('texto', clave), { foto: imagen });
    assert.deepEqual(await leer('estado', autor), { aberturas: [] });
  }

  const carta = await leer('texto');
  const { id, comprobante } = carta.apertura;
  assert.ok(typeof id === 'string' && id.length > 0);
  assert.ok(typeof comprobante === 'string' && comprobante.length > 0);
  assert.deepEqual(carta, { foto: imagen, apertura: { id, comprobante } });
  const publica = { metodo: 'POST', evento: id, comprobante };
  const invalido = (comprobante.startsWith('0') ? '1' : '0') + comprobante.slice(1);
  for (const cambio of [
    { sitio: null }, { sitio: externa }, { evento: randomUUID() },
    { comprobante: undefined }, { comprobante: invalido },
  ]) {
    assert.equal((await solicitar('abrir', undefined, { ...publica, ...cambio })).status, 403);
  }
  assert.equal((await solicitar('abrir', '00'.repeat(32), publica)).status, 403);
  assert.deepEqual(await leer('estado', autor), { aberturas: [] });

  for (const evento of [undefined, 'incorrecto', '00000000-0000-1000-8000-000000000000']) {
    const respuesta = await solicitar('abrir', invitacion, { ...apertura, evento });
    assert.ok(respuesta.status >= 400 && respuesta.status < 500);
  }
  assert.equal(aperturas.size, 0);
  for (let intento = 0; intento < 2; intento++) {
    assert.equal((await solicitar('abrir', invitacion, apertura)).status, 204);
    assert.deepEqual([...aperturas.keys()], [apertura.evento]);
  }
  const segunda = { ...apertura, evento: randomUUID() };
  assert.equal((await solicitar('abrir', invitacion, segunda)).status, 204);
  assert.deepEqual(await leer('estado', autor), {
    aberturas: ['2026-01-01T00:01:00.000Z', '2026-01-01T00:00:00.000Z'],
  });
  for (let intento = 0; intento < 2; intento++) {
    assert.equal((await solicitar('abrir', undefined, publica)).status, 204);
    assert.deepEqual(await leer('estado', autor), {
      aberturas: ['2026-01-01T00:02:00.000Z', '2026-01-01T00:01:00.000Z', '2026-01-01T00:00:00.000Z'],
    });
  }
  assert.equal((await solicitar('estado')).status, 403);
  assert.equal((await solicitar('estado', invitacion)).status, 403);
  assert.equal(llamadasExternas, 0);
  assert.equal(version, 12, 'Abrir la carta no debe modificar las estadísticas de audiencia.');
  console.log('Pruebas de carta, permisos, estadísticas y concurrencia en Vercel sin usar la red correctas.');
} finally {
  globalThis.fetch = fetchOriginal;
}
