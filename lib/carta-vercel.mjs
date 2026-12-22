import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { get, head, list, put } from '@vercel/blob';
import { contadores } from './estadisticas-blob.mjs';

const digest = data => createHash('sha256').update(data).digest();
const sha256 = /^[a-f0-9]{64}$/;
const eventId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const maxSize = 3_200_000; // El JSON con la imagen en base64 debe caber en la respuesta de Vercel.

// El acceso público solo puede registrar el identificador emitido al servir la carta.
// La firma está vinculada a la invitación existente y no concede permisos de autor.
function proof(config, id, expires) {
  return createHmac('sha256', Buffer.from(config.invitacion, 'hex'))
    .update(`apertura-v1:${config.huella}:${id}:${expires}`).digest('hex');
}

function validProof(config, id, value) {
  const parts = /^(\d{13})\.([a-f0-9]{64})$/.exec(value || '');
  if (!parts || Number(parts[1]) < Date.now()) return false;
  return timingSafeEqual(Buffer.from(parts[2], 'hex'), Buffer.from(proof(config, id, parts[1]), 'hex'));
}

function blobStorage(config) {
  const file = 'cartas/' + config.huella + '.png';
  const prefix = 'aperturas/' + config.huella + '/';
  const options = { access: 'private', addRandomSuffix: false, allowOverwrite: false };
  return {
    async readPhoto() {
      const data = await get(file, { access: 'private' });
      if (data?.statusCode !== 200) return null;
      return Buffer.from(await new Response(data.stream).arrayBuffer());
    },
    async savePhoto(bytes) {
      await put(file, bytes, { ...options, contentType: 'image/png' });
    },
    async register(id) {
      const name = prefix + id + '.txt';
      try {
        await put(name, '1', { ...options, contentType: 'text/plain' });
      } catch (error) {
        // Un reintento conserva la fecha del primer envío.
        if (!(await head(name).catch(() => null))) throw error;
      }
    },
    async dates() {
      const dates = [];
      let cursor;
      do {
        const result = await list({ prefix, cursor, limit: 1000 });
        for (const item of result.blobs) dates.push(item.uploadedAt.toISOString());
        cursor = result.hasMore ? result.cursor : undefined;
      } while (cursor);
      return dates.sort().reverse();
    }
  };
}

function reply(status, data) {
  const headers = {
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Authorization'
  };
  return data ? Response.json(data, {status, headers}) : new Response(null, {status, headers});
}

export async function handleCarta(request, route, services) {
  try {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) return reply(403);
    const authorization = request.headers.get('authorization');
    const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization || '')?.[1];
    const isPublic = authorization === null;
    if (!isPublic && !token) return reply(403);
    const config = services?.config ?? JSON.parse(Buffer.from(process.env.CARTA_CONFIG || '', 'base64').toString('utf8'));
    if (![config.autor, config.invitacion, config.huella].every(h => sha256.test(h)) ||
        config.autor === config.invitacion) return reply(503);
    const hash = token && digest(token);
    const owner = !isPublic && timingSafeEqual(hash, Buffer.from(config.autor, 'hex'));
    const guest = !isPublic && timingSafeEqual(hash, Buffer.from(config.invitacion, 'hex'));
    if (!isPublic && !owner && !guest) return reply(403);

    if (route === 'estadisticas') {
      const counters = services?.counters ?? contadores('estadisticas/' + config.huella + '.json');
      if (request.method === 'GET') {
        if (!owner) return reply(403);
        return reply(200, await counters.summary());
      }
      if (request.method !== 'POST') return reply(405);
      if (owner || !origin) return reply(403);
      const type = request.headers.get('x-estadistica');
      if (!['visita', 'compartir'].includes(type) || Number(request.headers.get('content-length') || 0) ||
          (request.body && !(await request.body.getReader().read()).done)) return reply(400);
      await counters.count(type, type === 'compartir' ? request.headers : undefined);
      return reply(204);
    }

    const storage = services?.storage ?? blobStorage(config);
    if (route === 'estado') {
      if (!owner) return reply(403);
      if (request.method !== 'GET') return reply(405);
      return reply(200, { aberturas: await storage.dates() });
    }
    if (route === 'abrir') {
      if (owner) return reply(403);
      if (request.method !== 'POST') return reply(405);
      const id = request.headers.get('x-apertura') || '';
      if (isPublic && (!origin || !validProof(config, id, request.headers.get('x-comprobante')))) return reply(403);
      if (!eventId.test(id) || Number(request.headers.get('content-length') || 0) > 0) return reply(400);
      await storage.register(id.toLowerCase());
      return reply(204);
    }
    if (route === 'texto' && request.method === 'PUT') {
      if (!owner) return reply(403);
      if (request.headers.get('content-type') !== 'image/png') return reply(415);
      if (Number(request.headers.get('content-length')) > maxSize) return reply(413);
      const bytes = Buffer.from(await request.arrayBuffer());
      if (bytes.length > maxSize) return reply(413);
      if (digest(bytes).toString('hex') !== config.huella) return reply(400);
      await storage.savePhoto(bytes);
      return reply(204);
    }
    if (request.method !== 'GET') return reply(405);
    if (route === '') {
      const { titulo, destacado, mensaje } = config;
      return reply(200, { autor: owner, titulo, destacado, mensaje });
    }
    if (route === 'texto') {
      const photo = await storage.readPhoto();
      if (!photo) return reply(404);
      if (digest(photo).toString('hex') !== config.huella) return reply(503);
      const foto = 'data:image/png;base64,' + photo.toString('base64');
      if (!isPublic) return reply(200, {foto});
      const id = randomUUID();
      const expires = Date.now() + 10 * 60_000;
      const comprobante = expires + '.' + proof(config, id, expires);
      return reply(200, {foto, apertura: {id, comprobante}});
    }
    return reply(404);
  } catch {
    // No incluir claves, contenido ni detalles del almacenamiento en los errores.
    return reply(503);
  }
}
