// Builds the static web demo into dist/ for GitHub Pages.
// It's the same app as public/, switched to run its API in the browser.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
cpSync(join(root, 'public'), dist, { recursive: true });

const index = join(dist, 'index.html');
const html = readFileSync(index, 'utf8');
const switched = html.replace('<meta name="fitbet-backend" content="server">', '<meta name="fitbet-backend" content="local">');
if (switched === html) throw new Error('Could not find the backend switch in index.html');
writeFileSync(index, switched);
writeFileSync(join(dist, '.nojekyll'), '');
console.log(`Static build written to ${dist}`);
