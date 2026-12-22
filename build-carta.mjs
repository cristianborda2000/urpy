import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// Publicar solo los archivos de interfaz necesarios. La carta se sirve desde la API privada.
const output = 'publicacion';
const files = [
  'chat.html', 'responder.html', 'fenix.html', 'style.css', 'chat.css', 'script.js', 'chat.js',
  'maintenance.css', 'maintenance.js', 'assets/carta.css', 'assets/carta.js', 'assets/actividad.js', 'assets/paloma.webp', 'assets/ave.svg',
  'assets/fonts/dm-sans.woff2', 'assets/fonts/cormorant-garamond.woff2', 'assets/fonts/cormorant-garamond-italic.woff2',
  'assets/fonts/OFL-dm-sans.txt', 'assets/fonts/OFL-cormorant-garamond.txt',
  'assets/audio/matecana-gracias-amor.mp3', 'assets/audio/grupo-5-el-secreto.mp3'
];
for (const file of files) {
  const destination = join(output, file);
  await mkdir(dirname(destination), {recursive:true});
  await copyFile(file, destination);
}
// El sitio de la carta funciona independientemente del mantenimiento del chat anterior.
const home = await readFile('index.html', 'utf8');
await writeFile(join(output, 'index.html'), home.replace('  <script src="maintenance.js"></script>', ''));
