import { handleCarta } from '../../lib/carta-vercel.mjs';

export default { fetch(request) { return handleCarta(request, 'estadisticas'); } };
