import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import estadisticas from './estadisticas.cjs';

// Un solo documento de contadores, independiente del historial de aperturas.
export function contadores(path, blob = {get, put}) {
  async function read() {
    const result = await blob.get(path, {access: 'private', useCache: false});
    if (result === null) return {data: {}};
    if (result.statusCode !== 200 || !result.blob.etag) throw Error('Lectura incompleta');
    return {data: await new Response(result.stream).json(), etag: result.blob.etag};
  }
  return {
    async summary() {
      return estadisticas.resumen((await read()).data);
    },
    async count(type, headers) {
      const now = new Date();
      for (let attempt = 0; ; attempt++) {
        const {data, etag} = await read();
        const next = estadisticas.registrar(data, type, headers, now);
        try {
          await blob.put(path, JSON.stringify(next), {
            access: 'private', addRandomSuffix: false, contentType: 'application/json',
            allowOverwrite: Boolean(etag), ...(etag && {ifMatch: etag})
          });
          return;
        } catch (error) {
          // Otra visita pudo crear el documento o cambiar su versión mientras lo leíamos.
          if (attempt >= 5 || (etag && !(error instanceof BlobPreconditionFailedError))) throw error;
          if (!etag && !(await read()).etag) throw error;
          await new Promise(resolve => setTimeout(resolve, 25 * (attempt + 1) + Math.random() * 50));
        }
      }
    }
  };
}
