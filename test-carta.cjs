'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const directorio = fs.mkdtempSync(path.join(os.tmpdir(), 'prueba-carta-'));
const puerto = String(20000 + Math.floor(Math.random() * 20000));
const base = 'http://127.0.0.1:' + puerto;
const portada = { titulo: 'Una', destacado: 'carta', mensaje: ['Una frase', 'Otra'] };
const texto = { saludo: 'Privado', parrafos: ['Contenido privado'], firma: 'Firma' };
let servidor;

async function iniciar() {
  servidor = spawn(process.execPath, ['local-server.js'], {
    cwd: __dirname,
    env: { ...process.env, HOST: '127.0.0.1', PORT: puerto, CHAT_DATA_DIR: directorio },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  await new Promise((resolve, reject) => {
    const espera = setTimeout(() => reject(Error('El servidor no respondió')), 5000);
    servidor.stdout.once('data', () => { clearTimeout(espera); resolve(); });
    servidor.once('error', () => { clearTimeout(espera); reject(Error('No se pudo iniciar el servidor')); });
    servidor.once('exit', () => { clearTimeout(espera); reject(Error('El servidor se cerró al iniciar')); });
  });
}

async function detener() {
  if (!servidor?.pid || servidor.exitCode !== null || servidor.signalCode !== null) return;
  await new Promise(resolve => {
    servidor.once('exit', resolve);
    servidor.kill();
  });
  servidor = null;
}

async function probar() {
  fs.writeFileSync(path.join(directorio, 'carta.json'), JSON.stringify({ ...portada, ...texto }));
  await iniciar();
  const { autor, invitacion } = JSON.parse(fs.readFileSync(path.join(directorio, 'acessos-carta.json'), 'utf8'));
  const valida = clave => typeof clave === 'string' && /^[a-f0-9]{64}$/i.test(clave);
  assert.ok(valida(autor) && valida(invitacion) && autor !== invitacion, 'Se requieren dos claves distintas');

  async function solicitar(ruta, clave, codigo, { metodo = 'GET', origen = base, apertura, tipo, datos } = {}) {
    const headers = {};
    if (origen) headers.Origin = origen;
    if (tipo) {
      headers['X-Estadistica'] = tipo;
      headers['User-Agent'] = 'Android 14 modelo-privado Chrome/120 Mobile';
      headers['Accept-Language'] = 'es-PE';
    }
    if (clave) headers.Authorization = 'Bearer ' + clave;
    if (apertura) headers['X-Apertura'] = apertura;
    const respuesta = await fetch(base + '/api/carta' + ruta, {
      method: metodo, headers, body: datos, redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    assert.equal(respuesta.status, codigo, metodo + ' /api/carta' + ruta);
    const cuerpo = await respuesta.text();
    assert.ok(!cuerpo.includes(autor) && !cuerpo.includes(invitacion), 'Una respuesta reveló una clave');
    if (codigo === 200) {
      assert.match(respuesta.headers.get('cache-control') || '', /\bno-store\b/i);
      return JSON.parse(cuerpo);
    }
    assert.ok(!cuerpo.includes(texto.parrafos[0]), 'Se mostró la carta sin permiso');
  }

  function abrir(clave, codigo, apertura = randomUUID(), origen = base) {
    return solicitar('/abrir', clave, codigo, { metodo: 'POST', origen, apertura });
  }

  async function historial() {
    const estado = await solicitar('/estado', autor, 200);
    assert.deepEqual(Object.keys(estado), ['aberturas']);
    assert.ok(Array.isArray(estado.aberturas));
    for (const fecha of estado.aberturas) {
      assert.equal(typeof fecha, 'string');
      assert.equal(new Date(fecha).toISOString(), fecha);
    }
    return estado.aberturas;
  }

  assert.deepEqual(await historial(), []);
  for (const clave of [undefined, '0'.repeat(64)]) {
    for (const ruta of ['', '/texto', '/estado']) await solicitar(ruta, clave, 403);
    await abrir(clave, 403);
  }
  await solicitar('/estado', invitacion, 403);
  await abrir(autor, 403);
  await abrir(invitacion, 403, randomUUID(), 'https://otro.example');
  assert.deepEqual(await historial(), []);

  const reporte = () => solicitar('/estadisticas', autor, 200);
  const visita = {metodo: 'POST', tipo: 'visita'};
  const compartir = {metodo: 'POST', tipo: 'compartir'};
  const archivo = path.join(directorio, 'estadisticas-carta.json');
  for (const clave of [undefined, '0'.repeat(64), invitacion]) await solicitar('/estadisticas', clave, 403);
  for (const clave of [undefined, '0'.repeat(64), autor]) await solicitar('/estadisticas', clave, 403, visita);
  for (const origen of [null, 'https://otro.example']) {
    await solicitar('/estadisticas', invitacion, 403, {...compartir, origen});
  }
  await solicitar('/estadisticas', invitacion, 405, {metodo: 'PUT'});
  for (const tipo of [undefined, 'otro']) {
    await solicitar('/estadisticas', invitacion, 400, {...visita, tipo});
  }
  for (const accion of [visita, compartir]) {
    await solicitar('/estadisticas', invitacion, 400, {...accion, datos: 'no permitido'});
  }
  assert.deepEqual(await reporte(), {visitas: {}, audiencia: null});
  assert.ok(!fs.existsSync(archivo));
  await solicitar('/estadisticas', invitacion, 204, visita);
  const {visitas} = await reporte();
  assert.deepEqual(Object.values(visitas), [1]);
  assert.deepEqual(JSON.parse(fs.readFileSync(archivo, 'utf8')), {visitas});
  for (let i = 0; i < 9; i++) await solicitar('/estadisticas', invitacion, 204, compartir);
  assert.deepEqual(await reporte(), {visitas, audiencia: null});
  assert.doesNotMatch(fs.readFileSync(archivo, 'utf8'), /modelo-privado|es-PE|Chrome\/120|[a-f0-9]{64}/i);
  const accesoEstadisticas = await fetch(base + '/chat-data/estadisticas-carta.json');
  assert.ok([403, 404].includes(accesoEstadisticas.status));
  await accesoEstadisticas.body?.cancel();
  assert.deepEqual(await historial(), []);

  for (const clave of [autor, invitacion]) {
    const inicio = await solicitar('', clave, 200);
    assert.deepEqual(inicio, { ...portada, autor: clave === autor });
    assert.deepEqual(await solicitar('/texto', clave, 200), texto);
    assert.deepEqual(await historial(), []);
  }

  // La imagen reemplaza al texto provisional. Al añadir el PNG conservamos el JPG.
  const jpg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAJgABAAAAAAAAAAAAAAAAAAAAABABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwA//9k=', 'base64');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  for (const [nombre, tipo, datos] of [['carta.jpg', 'jpeg', jpg], ['carta.png', 'png', png]]) {
    fs.writeFileSync(path.join(directorio, nombre), datos);
    const foto = 'data:image/' + tipo + ';base64,' + datos.toString('base64');
    for (const clave of [autor, invitacion]) {
      assert.deepEqual(await solicitar('/texto', clave, 200), { foto });
      assert.deepEqual(await historial(), []);
    }
  }
  const accesoDirecto = await fetch(base + '/chat-data/carta.png', {
    redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  assert.ok([403, 404].includes(accesoDirecto.status), 'El PNG privado está disponible sin autorización');
  await accesoDirecto.body?.cancel();
  assert.deepEqual(await historial(), []);

  const primera = randomUUID();
  await abrir(invitacion, 204, primera);
  const inicial = await historial();
  assert.equal(inicial.length, 1);
  await abrir(invitacion, 204, primera);
  assert.deepEqual(await historial(), inicial);
  await abrir(invitacion, 204);
  const completo = await historial();
  assert.equal(completo.length, 2);
  assert.equal(completo[1], inicial[0]);
  assert.ok(completo[0] >= completo[1], 'La apertura más reciente debe aparecer primero');
  await detener();
  await iniciar();
  assert.deepEqual(await reporte(), {visitas, audiencia: null});
  await solicitar('/estadisticas', invitacion, 204, compartir);
  assert.deepEqual(await reporte(), {visitas, audiencia: {
    total: 10, dispositivo: {Celular: 10}, sistema: {Android: 10},
    navegador: {Chrome: 10}, idioma: {Español: 10},
  }});
  assert.deepEqual(await historial(), completo);
  await abrir(invitacion, 204, primera);
  assert.deepEqual(await historial(), completo);
  assert.deepEqual(await solicitar('', invitacion, 200), { ...portada, autor: false });
  await solicitar('/estado', invitacion, 403);
  console.log('Pruebas correctas de privacidad, permisos, origen y persistencia del historial y las estadísticas.');
}

probar().finally(async () => {
  await detener();
  for (const nombre of fs.readdirSync(directorio)) fs.unlinkSync(path.join(directorio, nombre));
  fs.rmdirSync(directorio);
}).catch(error => {
  console.error(error.message.replace(/[a-f0-9]{64}/gi, '[clave oculta]'));
  process.exitCode = 1;
});
