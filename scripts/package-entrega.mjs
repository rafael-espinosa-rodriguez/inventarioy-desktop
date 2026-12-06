// Empaqueta el instalador en un único lugar: entregas/Entregar Cliente.
// Limpia staging, release y ZIP; deja solo archivos sueltos.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const staging = path.join(ROOT, 'entregas', '_build');
const target = path.join(ROOT, 'entregas', 'Entregar Cliente');
const installerName = `InventarioY Setup ${version}.exe`;

function rm(p) {
  if (!fs.existsSync(p)) return;
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const f = path.join(p, e.name);
    if (e.isDirectory()) rm(f);
    else { try { fs.unlinkSync(f); } catch { /* ignore */ } }
  }
  try { fs.rmdirSync(p); } catch { /* ignore */ }
}

fs.mkdirSync(staging, { recursive: true });
const r = spawnSync('npx.cmd', ['electron-builder'], { cwd: ROOT, stdio: 'inherit', shell: true });
if (r.status !== 0) process.exit(r.status ?? 1);

const built = path.join(staging, installerName);
if (!fs.existsSync(built)) {
  console.error(`No se generó ${built}`);
  process.exit(1);
}

// Limpia la entrega anterior y deja archivos sueltos.
rm(target);
fs.mkdirSync(target, { recursive: true });
fs.copyFileSync(built, path.join(target, installerName));
for (const [src, name] of [
  ['docs/Manual-de-uso.pdf', 'Manual-de-uso.pdf'],
  ['docs/Plantilla-entrega-licencia.pdf', 'Plantilla-entrega-licencia.pdf'],
]) {
  const from = path.join(ROOT, src);
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(target, name));
}

const leeme = `INVENTARIOY ${version} — ENTREGA
====================================

Contenido:
1. ${installerName}
2. Manual-de-uso.pdf
3. Plantilla-entrega-licencia.pdf

Instalación:
1. Ejecute el instalador.
2. Abra InventarioY y configure negocio + PIN.
3. Active la licencia con la clave entregada por el vendedor.

Versión: ${version}
`;
fs.writeFileSync(path.join(target, 'LEEME.txt'), leeme, 'utf8');

// Un solo ejecutable: limpiar staging, release y ZIP de app.
rm(staging);
rm(path.join(ROOT, 'release'));
for (const e of fs.readdirSync(path.join(ROOT, 'entregas'), { withFileTypes: true })) {
  if (e.isFile() && e.name.toLowerCase().endsWith('.zip')) {
    try { fs.unlinkSync(path.join(ROOT, 'entregas', e.name)); } catch { /* ignore */ }
  }
}
console.log(`[entrega] ${target}`);
console.log(`[entrega] ${installerName}`);
