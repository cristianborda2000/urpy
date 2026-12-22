import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { handleCarta } from './lib/carta-vercel.mjs';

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

async function solicitar(ruta, clave, { metodo = 'GET', cuerpo, evento, sitio = origen } = {}) {
  const headers = { Origin: sitio };
  if (clave) headers.Authorization = 'Bearer ' + clave;
  if (evento) headers['X-Apertura'] = evento;
  if (cuerpo) headers['Content-Type'] = 'image/png';
  const url = origen + '/api/carta' + (ruta ? '/' + ruta : '');
  const request = new Request(url, { method: metodo, headers, body: cuerpo });
  return handleCarta(request, ruta, { config, storage });
}

async function leer(ruta, clave) {
  const respuesta = await solicitar(ruta, clave);
  assert.equal(respuesta.status, 200, 'GET /api/carta/' + ruta);
  return respuesta.json();
}

const carga = { metodo: 'PUT', cuerpo: png };
const apertura = { metodo: 'POST', evento: randomUUID() };
const externa = 'https://otro.example';
const fetchOriginal = globalThis.fetch;
let llamadasExternas = 0;
globalThis.fetch = async () => {
  llamadasExternas++;
  throw Error('La prueba de la carta no admite tráfico de red');
};

try {
  for (const clave of [undefined, '00'.repeat(32), config.autor]) {
    for (const ruta of ['', 'texto', 'estado']) {
      assert.equal((await solicitar(ruta, clave)).status, 403);
    }
    assert.equal((await solicitar('texto', clave, carga)).status, 403);
    assert.equal((await solicitar('abrir', clave, apertura)).status, 403);
  }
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

  for (const clave of [autor, invitacion]) {
    assert.deepEqual(await leer('', clave), { ...portada, autor: clave === autor });
    assert.deepEqual(await leer('texto', clave), { foto: 'data:image/png;base64,' + png.toString('base64') });
    assert.deepEqual(await leer('estado', autor), { aberturas: [] });
  }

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
  assert.equal((await solicitar('estado', invitacion)).status, 403);
  assert.equal(llamadasExternas, 0);
  console.log('Pruebas de la carta en Vercel correctas. Se comprobaron permisos, origen, imagen e historial sin usar la red.');
} finally {
  globalThis.fetch = fetchOriginal;
}
