'use strict';

const { randomBytes, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const estadisticas = require('./estadisticas.cjs');
const key = () => randomBytes(32).toString('hex');
const validKey = /^[0-9a-f]{64}$/;
const validEvent = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createLetterHandler(directory, port) {
  const file = name => path.join(directory, name);
  const read = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
  const credentials = 'acessos-carta.json';
  if (!fs.existsSync(file(credentials))) {
    fs.writeFileSync(file(credentials), JSON.stringify({autor: key(), invitacion: key()}),
      {mode: 0o600, flag: 'wx'});
  }
  const {autor, invitacion} = read(credentials);
  if (!validKey.test(autor) || !validKey.test(invitacion) || autor === invitacion) {
    throw Error('Revisa las claves privadas de la carta.');
  }

  // Los accesos locales quedan fuera de las rutas públicas y de Git.
  for (const [name, token] of [['Mi carta', autor], ['Invitacion local', invitacion]]) {
    const link = '[InternetShortcut]\r\nURL=http://127.0.0.1:' + port + '/#' + token + '\r\n';
    fs.writeFileSync(file(name + '.url'), link, {mode: 0o600});
  }

  const history = 'aperturas-carta.json';
  const openings = fs.existsSync(file(history)) ? read(history) : {};
  function register(id) {
    // Una clave aleatoria por clic, nunca por dispositivo, para no duplicar reintentos.
    if (Object.hasOwn(openings, id)) return;
    const timestamp = new Date().toISOString();
    fs.writeFileSync(file(history + '.tmp'), JSON.stringify({...openings, [id]: timestamp}), {mode: 0o600});
    fs.renameSync(file(history + '.tmp'), file(history));
    openings[id] = timestamp;
  }

  return function handleLetter(req, res, route, maintenance) {
    const reply = (code, data) => {
      res.writeHead(code, {'Cache-Control': 'private, no-store', 'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff', 'Vary': 'Authorization'});
      res.end(data ? JSON.stringify(data) : undefined);
    };

    const origin = req.headers.origin;
    if (origin && !['http://' + req.headers.host, 'https://' + req.headers.host].includes(origin)) return reply(403);
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return reply(403);
    const owner = timingSafeEqual(Buffer.from(token), Buffer.from(autor));
    const guest = timingSafeEqual(Buffer.from(token), Buffer.from(invitacion));
    if (!owner && !guest) return reply(403);

    if (route === '/api/carta/estadisticas') {
      const counters = 'estadisticas-carta.json';
      const totals = () => fs.existsSync(file(counters)) ? read(counters) : {};
      if (req.method === 'GET') {
        if (!owner) return reply(403);
        return reply(200, estadisticas.resumen(totals()));
      }
      if (req.method !== 'POST') return reply(405);
      if (!guest || !origin) return reply(403);
      if (maintenance) return reply(503);
      const type = req.headers['x-estadistica'];
      if (!['visita', 'compartir'].includes(type) || req.headers['transfer-encoding'] ||
          Number(req.headers['content-length'] || 0)) return reply(400);
      const headers = type === 'compartir' ? new Headers(req.headers) : undefined;
      const next = estadisticas.registrar(totals(), type, headers);
      fs.writeFileSync(file(counters + '.tmp'), JSON.stringify(next), {mode: 0o600});
      fs.renameSync(file(counters + '.tmp'), file(counters));
      return reply(204);
    }

    if (route === '/api/carta/estado') {
      if (!owner) return reply(403);
      if (req.method !== 'GET') return reply(405);
      return reply(200, {aberturas: Object.values(openings).sort().reverse()});
    }
    if (route === '/api/carta/abrir') {
      if (!guest) return reply(403);
      if (req.method !== 'POST') return reply(405);
      if (maintenance) return reply(503);
      const id = req.headers['x-apertura'] || '';
      if (!validEvent.test(id) || req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0)) return reply(400);
      register(id.toLowerCase());
      return reply(204);
    }

    if (req.method !== 'GET') return reply(405);
    if (!fs.existsSync(file('carta.json'))) return reply(503);
    const content = read('carta.json');
    if (route === '/api/carta') {
      const {titulo, destacado, mensaje} = content;
      return reply(200, {autor: owner, titulo, destacado, mensaje});
    }
    if (route === '/api/carta/texto') {
      if (maintenance) return reply(503);
      for (const [name, type] of [['carta.png', 'png'], ['carta.jpg', 'jpeg']]) {
        if (fs.existsSync(file(name))) {
          const image = fs.readFileSync(file(name), 'base64');
          return reply(200, {foto: 'data:image/' + type + ';base64,' + image});
        }
      }
      const {saludo, parrafos, firma} = content;
      return reply(200, {saludo, parrafos, firma});
    }
    return reply(404);
  };
}

module.exports = {createLetterHandler};
