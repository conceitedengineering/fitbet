// Serves a folder as static files under /fitbet/, the way GitHub Pages will.
// Usage: node tools/serve-static.mjs dist [port]
import express from 'express';
const [dir = 'dist', port = 4173] = process.argv.slice(2);
const app = express();
app.use('/fitbet', express.static(dir));
app.get('/', (_req, res) => res.redirect('/fitbet/'));
app.listen(Number(port), () => console.log(`Web demo at http://localhost:${port}/fitbet/`));
