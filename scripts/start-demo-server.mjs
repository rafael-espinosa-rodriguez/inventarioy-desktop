// Servidor Fastify para grabar el tutorial sobre una base DEMO vacía.
// Uso: node --import tsx scripts/start-demo-server.mjs
// No siembra negocio: permite grabar la pantalla de configuración inicial.
import os from 'node:os';
import path from 'node:path';
import { existsSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';

function removeDir(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) removeDir(target);
    else { try { unlinkSync(target); } catch { /* ignore */ } }
  }
  try { rmdirSync(dir); } catch { /* ignore */ }
}

const DEMO_DIR = process.env.INVENTARIOY_DEMO_DIR || path.join(os.tmpdir(), 'inventarioy-demo');
if (process.env.INVENTARIOY_KEEP_DEMO !== '1') removeDir(DEMO_DIR);

const { initDatabase } = await import('../electron/db/index.ts');
const { createServer } = await import('../electron/server/index.ts');

initDatabase(DEMO_DIR);

const server = await createServer({
  port: 4173,
  host: '127.0.0.1',
  documentsDir: path.join(DEMO_DIR, 'documents'),
});
await server.listen({ port: 4173, host: '127.0.0.1' });
console.log(`[demo] Fastify listo en http://127.0.0.1:4173`);
console.log(`[demo] BD: ${path.join(DEMO_DIR, 'inventarioy.db')}`);
