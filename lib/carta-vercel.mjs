import { createHash, timingSafeEqual } from 'node:crypto';
import { get, head, list, put } from '@vercel/blob';

const digest = data => createHash('sha256').update(data).digest();
const sha256 = /^[a-f0-9]{64}$/;
const eventId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const maxSize = 3_200_000; // El JSON con la imagen en base64 debe caber en la respuesta de Vercel.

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
    const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization') || '')?.[1];
    if (!token) return reply(403);
    const config = services?.config ?? JSON.parse(Buffer.from(process.env.CARTA_CONFIG || '', 'base64').toString('utf8'));
    if (![config.autor, config.invitacion, config.huella].every(h => sha256.test(h)) ||
        config.autor === config.invitacion) return reply(503);
    const hash = digest(token);
    const owner = timingSafeEqual(hash, Buffer.from(config.autor, 'hex'));
    const guest = timingSafeEqual(hash, Buffer.from(config.invitacion, 'hex'));
    if (!owner && !guest) return reply(403);

    const storage = services?.storage ?? blobStorage(config);
    if (route === 'estado') {
      if (!owner) return reply(403);
      if (request.method !== 'GET') return reply(405);
      return reply(200, { aberturas: await storage.dates() });
    }
    if (route === 'abrir') {
      if (!guest) return reply(403);
      if (request.method !== 'POST') return reply(405);
      const id = request.headers.get('x-apertura') || '';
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
      return reply(200, {foto: 'data:image/png;base64,' + photo.toString('base64')});
    }
    return reply(404);
  } catch {
    // No incluir claves, contenido ni detalles del almacenamiento en los errores.
    return reply(503);
  }
}
