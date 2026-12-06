// Prepara la entrega única en entregas/Entregar Cliente. Sin ZIP.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const installerName = `InventarioY Setup ${version}.exe`;
const target = path.join(ROOT, 'entregas', 'Entregar Cliente');
const installerCandidates = [
  path.join(target, installerName),
  path.join(ROOT, 'release', installerName),
];
const installer = installerCandidates.find((p) => fs.existsSync(p));
if (!installer) {
  console.error(`No existe el instalador ${installerName}. Ejecute: npm run desktop:package`);
  process.exit(1);
}
fs.mkdirSync(target, { recursive: true });
if (path.dirname(installer) !== target) fs.copyFileSync(installer, path.join(target, installerName));
for (const [src, name] of [
  ['docs/Manual-de-uso.pdf', 'Manual-de-uso.pdf'],
  ['docs/Plantilla-entrega-licencia.pdf', 'Plantilla-entrega-licencia.pdf'],
]) {
  const from = path.join(ROOT, src);
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(target, name));
}
fs.writeFileSync(path.join(target, 'LEEME.txt'), `INVENTARIOY ${version} — ENTREGA\n\n1. ${installerName}\n2. Manual-de-uso.pdf\n3. Plantilla-entrega-licencia.pdf\n\nInstale, configure negocio/PIN y active la licencia.\n`, 'utf8');
console.log(`[entrega] ${target}`);
