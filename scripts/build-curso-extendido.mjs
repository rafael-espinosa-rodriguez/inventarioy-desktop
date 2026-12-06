// Construye los capítulos 2–12: voz Piper, diapositivas, capturas reales,
// música original, subtítulos y MP4 1080p.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { curso } from './curso-capitulos.mjs';
import { profundo } from './curso-profundo.mjs';
import { buildEntries, writeAss, writeSrt } from './subtitle-style.mjs';

const ROOT = process.cwd();
const FF = path.join(ROOT, 'tools/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe');
const FP = path.join(ROOT, 'tools/ffmpeg/ffmpeg-9.1-essentials_build/bin/ffprobe.exe');
const PIPER = path.join(ROOT, 'tools/piper/piper/piper.exe');
const ESPEAK = path.join(ROOT, 'tools/piper/piper/espeak-ng-data');
const VOICE = path.join(ROOT, 'tools/piper/voices/es_MX-claude-high.onnx');
const ASSETS = path.join(ROOT, 'docs/videos/_assets');
const MUSIC = path.join(ASSETS, 'music60.wav');

const arg = process.argv.find((a) => a.startsWith('--chapters='));
const only = arg ? new Set(arg.split('=')[1].split(',').map(Number)) : null;
const list = curso.filter((c) => !only || only.has(c.num));

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1024 * 1024 * 128, ...opts });
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} falló (${r.status})\n${(r.stderr || '').slice(-4000)}`);
  return r;
}
const probe = (file) => Number(JSON.parse(run(FP, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file]).stdout).format.duration);
const fmt = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60), ms = Math.round((sec - Math.floor(sec)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};
function chunks(text, max = 70) {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
  const out = [];
  for (const sentence of sentences) {
    if (sentence.length <= max) { out.push(sentence); continue; }
    const words = sentence.split(' ');
    let line = '';
    for (const w of words) {
      if ((line + ' ' + w).trim().length > max) { out.push(line.trim()); line = w; }
      else line += ' ' + w;
    }
    if (line.trim()) out.push(line.trim());
  }
  return out;
}

// Música base de 60 s, original y suave (sin material de terceros).
fs.mkdirSync(ASSETS, { recursive: true });
if (!fs.existsSync(MUSIC)) {
  const expr = '0.055*sin(2*PI*196*t)*(0.72+0.28*sin(2*PI*0.09*t))+0.040*sin(2*PI*246.94*t)*(0.72+0.28*sin(2*PI*0.07*t))+0.032*sin(2*PI*293.66*t)*(0.72+0.28*sin(2*PI*0.05*t))';
  run(FF, ['-y', '-f', 'lavfi', '-i', `aevalsrc=${expr}:s=48000:d=60`, '-af', 'lowpass=f=1100,volume=0.55', MUSIC]);
}

const logo = fs.readFileSync(path.join(ROOT, 'electron/build/icon.png')).toString('base64');
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slideHtml = ({ kicker, title, intro, cards = [], logo: showLogo = true, footer }) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{width:1920px;height:1080px;overflow:hidden;font-family:'Segoe UI',Arial,sans-serif;background:
    radial-gradient(1100px 700px at 78% 18%, rgba(205,164,52,.20), transparent 62%),
    radial-gradient(900px 600px at 12% 88%, rgba(205,164,52,.12), transparent 60%),
    linear-gradient(135deg,#0a0a0c 0%,#121111 55%,#08080a 100%);color:#f4f1e8}
  .frame{position:relative;width:100%;height:100%;padding:86px 110px;display:flex;flex-direction:column;justify-content:center}
  .frame:before{content:'';position:absolute;inset:34px;border:1px solid rgba(205,164,52,.22);border-radius:28px}
  .kicker{color:#cdb057;letter-spacing:.28em;font-size:22px;font-weight:600;text-transform:uppercase;margin-bottom:26px}
  h1{font-size:78px;line-height:1.06;letter-spacing:-.02em;font-weight:800;margin-bottom:24px;max-width:1500px}
  .lead{font-size:30px;line-height:1.5;color:#cfc9ba;max-width:1250px}
  .footer{position:absolute;left:110px;bottom:66px;color:#8d8778;font-size:20px;letter-spacing:.08em}
  .cards{display:grid;grid-template-columns:repeat(3,1fr);gap:22px;margin-top:48px;max-width:1500px}
  .card{border:1px solid rgba(205,164,52,.22);background:rgba(255,255,255,.035);border-radius:20px;padding:28px 26px}
  .card .num{color:#e6c15a;font-size:20px;font-weight:700;letter-spacing:.18em;margin-bottom:12px}
  .card h3{font-size:22px;margin-bottom:8px;font-weight:700}
  .card p{font-size:20px;line-height:1.4;color:#bdb6a6}
  .logo{position:absolute;right:110px;top:78px;width:88px;height:88px;border-radius:20px;opacity:.95}
</style></head><body><div class="frame">
${showLogo ? `<img class="logo" src="data:image/png;base64,${logo}" alt="InventarioY">` : ''}
<div class="kicker">${esc(kicker)}</div>
<h1>${title}</h1>
<div class="lead">${esc(intro)}</div>
${cards.length ? `<div class="cards">${cards.map((c, i) => `<div class="card"><div class="num">0${i + 1}</div><h3>${esc(c)}</h3><p></p></div>`).join('')}</div>` : ''}
<div class="footer">${esc(footer)}</div>
</div></body></html>`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();

async function screenshotSlide(html, file) {
  await page.setContent(html, { waitUntil: 'load' });
  await page.waitForTimeout(200);
  await page.screenshot({ path: file });
}

for (const ch of list) {
  const chId = String(ch.num).padStart(2, '0');
  const base = path.join(ROOT, 'docs/videos/curso-extendido', `capitulo-${chId}`);
  const audioDir = path.join(base, 'audio');
  const slideDir = path.join(base, 'slides');
  const buildDir = path.join(base, 'build');
  const segDir = path.join(buildDir, 'segments');
  for (const d of [audioDir, slideDir, buildDir, segDir]) fs.mkdirSync(d, { recursive: true });

  console.log(`\n=== Capítulo ${ch.num}: ${ch.title} ===`);

  // Escenas: apertura + capturas + contenido profundo + cierre.
  const scenes = [];
  const deep = profundo[ch.num];
  scenes.push({
    id: '00-opening', kind: 'slide', slide: '00-opening.png',
    text: `Capítulo ${ch.num}: ${ch.title}. En este capítulo vamos a profundizar en ${ch.topics.join(', ')}. No veremos solo dónde están los botones: entenderemos cuándo usar cada función, qué datos mueve y cómo evitar errores.`,
  });
  const allShots = [...ch.scenes];
  allShots.forEach((s, i) => {
    scenes.push({
      id: `${String(i + 1).padStart(2, '0')}-shot`, kind: 'shot',
      image: path.join(ROOT, 'docs/videos/curso-completo/shots', s.image),
      text: `${s.text} Tómese el tiempo de revisar cada campo y de comprobar el resultado antes de continuar.`,
    });
  });
  scenes.push({
    id: '10-errores', kind: 'slide', slide: '10-errores.png',
    slideTitle: 'Errores <span style="color:#e6c15a">comunes</span>', slideIntro: 'Lo que debe evitar',
    cards: deep.errores.slice(0, 3), slideKicker: `Profundidad · Capítulo ${ch.num}`,
    text: `Errores comunes. Primero: ${deep.errores[0]} Segundo: ${deep.errores[1]} Tercero: ${deep.errores[2]} Cualquiera de estos errores afecta el inventario, el dinero o la trazabilidad. Revise siempre dos veces antes de confirmar una operación crítica.`,
  });
  scenes.push({
    id: '11-practicas', kind: 'slide', slide: '11-practicas.png',
    slideTitle: 'Buenas <span style="color:#e6c15a">prácticas</span>', slideIntro: 'Para trabajar como profesional',
    cards: deep.practicas.slice(0, 3), slideKicker: `Profundidad · Capítulo ${ch.num}`,
    text: `Buenas prácticas. Primero: ${deep.practicas[0]} Segundo: ${deep.practicas[1]} Tercero: ${deep.practicas[2]} Aplique estas rutinas en cada turno: la constancia vale más que cualquier corrección posterior.`,
  });
  scenes.push({
    id: '12-caso', kind: 'slide', slide: '12-caso.png',
    slideTitle: 'Caso <span style="color:#e6c15a">práctico</span>', slideIntro: 'Paladar La Cubana',
    cards: ['Situación', 'Decisión', 'Resultado'], slideKicker: `Profundidad · Capítulo ${ch.num}`,
    text: `Caso práctico. ${deep.caso} Observe cómo la decisión correcta deja evidencia, protege el inventario y permite explicar el resultado a cualquier persona del equipo.`,
  });
  scenes.push({
    id: '13-ejercicio-1', kind: 'slide', slide: '13-ejercicio-1.png',
    slideTitle: 'Ejercicio <span style="color:#e6c15a">1</span>', slideIntro: ch.topics[0],
    cards: [ch.topics[0]], slideKicker: `Práctica guiada · Capítulo ${ch.num}`,
    text: `Ejercicio uno: ${ch.topics[0]}. Abra el módulo correspondiente, realice la tarea con datos de prueba y verifique el resultado en la pantalla y en el reporte. Si algo no coincide, no continúe: revise el paso anterior.`,
  });
  scenes.push({
    id: '14-ejercicio-2', kind: 'slide', slide: '14-ejercicio-2.png',
    slideTitle: 'Ejercicio <span style="color:#e6c15a">2</span>', slideIntro: ch.topics[1] || ch.topics[0],
    cards: [ch.topics[1] || ch.topics[0]], slideKicker: `Práctica guiada · Capítulo ${ch.num}`,
    text: `Ejercicio dos: ${ch.topics[1] || ch.topics[0]}. Repita la tarea cambiando un dato: una unidad, una fecha, un rol o una moneda. Compruebe que el sistema valida el cambio y que el historial refleja exactamente lo que hizo.`,
  });
  scenes.push({
    id: '15-ejercicio-3', kind: 'slide', slide: '15-ejercicio-3.png',
    slideTitle: 'Ejercicio <span style="color:#e6c15a">3</span>', slideIntro: ch.topics[2] || ch.topics[0],
    cards: [ch.topics[2] || ch.topics[0]], slideKicker: `Práctica guiada · Capítulo ${ch.num}`,
    text: `Ejercicio tres: ${ch.topics[2] || ch.topics[0]}. Practique el flujo completo desde el inicio hasta el reporte. Documente el resultado y compare con la teoría del capítulo. Esta repetición es lo que convierte el conocimiento en habilidad.`,
  });
  scenes.push({
    id: '16-ejercicio-4', kind: 'slide', slide: '16-ejercicio-4.png',
    slideTitle: 'Ejercicio <span style="color:#e6c15a">4</span>', slideIntro: 'Cierre de práctica',
    cards: ['Repetir', 'Verificar', 'Documentar'], slideKicker: `Práctica guiada · Capítulo ${ch.num}`,
    text: `Ejercicio final del capítulo. Repita el flujo con un caso distinto, verifique los totales y documente qué aprendió. Si puede explicar cada paso a un compañero, ya domina esta función y puede pasar al siguiente capítulo.`,
  });
  scenes.push({
    id: '17-checklist', kind: 'slide', slide: '17-checklist.png',
    slideTitle: 'Checklist del <span style="color:#e6c15a">capítulo</span>', slideIntro: 'Antes de continuar',
    cards: ch.topics, slideKicker: `Control de aprendizaje · Capítulo ${ch.num}`,
    text: `Antes de continuar, confirme que puede: ${ch.topics.join('; ')}. Si alguna tarea no le sale sin ayuda, repita el capítulo y los ejercicios. No avance con dudas: cada capítulo es la base del siguiente.`,
  });
  const extraSlides = [
    ['18-objetivos', 'Objetivos del capítulo', 'Al terminar podrá', `Objetivos. Al terminar este capítulo usted podrá ${ch.topics.join('; ')}. Tome nota de cada objetivo y compruébelo al final con el checklist.`],
    ['19-conceptos', 'Conceptos clave', 'Definiciones que debe dominar', `Conceptos clave. Repase estas ideas: ${ch.topics.join('; ')}. No memorice botones: entienda qué dato entra, qué se guarda y qué reporte se afecta.`],
    ['20-flujo', 'Flujo recomendado', 'Orden correcto de trabajo', `Flujo recomendado. Primero prepare los datos; después ejecute la operación; luego verifique el resultado; finalmente documente. Este orden evita duplicados, faltantes y ventas mal cobradas.`],
    ['21-datos', 'Datos y auditoría', 'Qué queda registrado', `Datos y auditoría. Cada operación deja fecha, usuario y detalle. Por eso es importante usar el rol correcto y no compartir PIN. Si algo sale mal, el historial permite reconstruir lo ocurrido y corregir con evidencia.`],
    ['22-integracion', 'Integración con otros módulos', 'Cómo se conecta', `Integración. Este módulo se relaciona con almacén, ventas, caja, reportes y auditoría. Un dato mal puesto aquí aparece como diferencia en otro módulo. Revise siempre el efecto completo, no solo la pantalla actual.`],
    ['23-control', 'Control de calidad', 'Revisión antes de cerrar', `Control de calidad. Antes de cerrar el día revise totales, movimientos, devoluciones y alertas. Si encuentra una diferencia, investigue el origen y registre la corrección. Nunca oculte un problema borrando información.`],
    ['24-preguntas', 'Preguntas de repaso', 'Compruebe su comprensión', `Preguntas de repaso. ${deep.preguntas.join(' ')} Responda cada una en voz alta; si duda, vuelva al ejemplo y repita el ejercicio.`],
    ['25-practica-final', 'Práctica final', 'Ejercicio integrador', `Práctica final. Repita el flujo completo con datos distintos, revise el reporte y explique el resultado a un compañero. Si puede enseñarlo, lo domina.`],
  ];
  for (const [id, title, intro, text] of extraSlides) {
    scenes.push({ id, kind: 'slide', slide: `${id}.png`, slideTitle: title, slideIntro: intro, cards: ch.topics, slideKicker: `Curso extendido · Capítulo ${ch.num}`, text });
  }  scenes.push({ id: '98-recap', kind: 'slide', slide: '98-recap.png', text: `Resumen del capítulo ${ch.num}. Recuerde: ${ch.topics.join(', ')}. Aplique estos pasos en su negocio, revise los reportes y conserve la evidencia.` });
  const nextCh = curso.find((c) => c.num === ch.num + 1);
  scenes.push({
    id: '99-closing', kind: 'slide', slide: '99-closing.png',
    text: nextCh
      ? `Fin del capítulo ${ch.num}. En el próximo capítulo: ${nextCh.title}.`
      : `Fin del capítulo ${ch.num}. Con estas prácticas, InventarioY acompaña el crecimiento de su negocio.`,
  });

  // 1) Voz.
  for (const s of scenes) {
    const wav = path.join(audioDir, `${s.id}.wav`);
    if (fs.existsSync(wav) && !process.argv.includes('--force-audio')) continue;
    const r = spawnSync(PIPER, ['--model', VOICE, '--espeak_data', ESPEAK, '--output_file', wav, '--length_scale', '1.0', '--sentence_silence', '0.35'], { input: s.text, encoding: 'utf8', maxBuffer: 1024 * 1024 * 16 });
    if (r.status !== 0) throw new Error(`Piper ${chId}/${s.id}: ${(r.stderr || '').slice(-800)}`);
  }
  for (const s of scenes) s.audioDur = probe(path.join(audioDir, `${s.id}.wav`));

  // 2) Diapositivas.
  const openingTitle = esc(ch.title).replace(/\b(Inventario|productos|Recetas|Comandas|Cocina|Precios|USD|PIN|Cajas|Respaldos|reportes)\b/g, '<span style="color:#e6c15a">$1</span>');
  await screenshotSlide(slideHtml({
    kicker: `InventarioY · Capítulo ${ch.num} de 32`,
    title: openingTitle,
    intro: `En este capítulo: ${ch.topics.join(' · ')}`,
    cards: ch.topics,
    footer: `InventarioY · Capítulo ${ch.num} · Curso completo`,
  }), path.join(slideDir, '00-opening.png'));

  await screenshotSlide(slideHtml({
    kicker: `Resumen · Capítulo ${ch.num}`,
    title: 'Puntos <span style="color:#e6c15a">clave</span>',
    intro: ch.title,
    cards: ch.topics,
    footer: `InventarioY · Capítulo ${ch.num} · Curso completo`,
  }), path.join(slideDir, '98-recap.png'));

  await screenshotSlide(slideHtml({
    kicker: `Fin del capítulo ${ch.num}`,
    title: nextCh ? 'Continuamos' : 'Curso completo',
    intro: nextCh ? `En el próximo capítulo: ${nextCh.title}.` : 'Gracias por completar los 32 capítulos.',
    cards: nextCh ? [nextCh.title] : [],
    footer: 'InventarioY · Curso completo',
  }), path.join(slideDir, '99-closing.png'));

  for (const s of scenes) {
    if (!s.slideTitle) continue;
    await screenshotSlide(slideHtml({
      kicker: s.slideKicker,
      title: s.slideTitle,
      intro: s.slideIntro,
      cards: s.cards,
      footer: `InventarioY · Capítulo ${ch.num} · Curso extendido`,
    }), path.join(slideDir, s.slide));
  }
  // 3) Segmentos.
  const built = [];
  for (const s of scenes) {
    const dur = s.audioDur + 0.7;
    const out = path.join(segDir, `${s.id}.mp4`);
    if (s.kind === 'slide') {
      run(FF, ['-y', '-loop', '1', '-i', path.join(slideDir, s.slide), '-t', String(dur),
        '-vf', `scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,format=yuv420p,fade=t=in:st=0:d=0.35,fade=t=out:st=${(dur - 0.45).toFixed(3)}:d=0.45`,
        '-r', '30', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', out]);
    } else {
      if (!fs.existsSync(s.image)) throw new Error(`Falta captura ${s.image}`);
      run(FF, ['-y', '-loop', '1', '-i', s.image, '-t', String(dur),
        '-vf', `scale=1920:1080,format=yuv420p,fade=t=in:st=0:d=0.35,fade=t=out:st=${(dur - 0.45).toFixed(3)}:d=0.45`,
        '-r', '30', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', out]);
    }
    built.push({ ...s, file: out, dur });
  }

  // 4) Video, narración y música.
  const total = built.reduce((a, b) => a + b.dur, 0);
  const listFile = path.join(buildDir, 'segments.txt');
  fs.writeFileSync(listFile, built.map((b) => `file '${b.file.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
  const videoOnly = path.join(buildDir, 'video-only.mp4');
  run(FF, ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-fflags', '+genpts', videoOnly]);

  const narration = path.join(buildDir, 'narration.wav');
  const inputs = built.flatMap((b) => ['-i', path.join(audioDir, `${b.id}.wav`)]);
  const filters = built.map((b, i) => `[${i}:a]aresample=48000,apad=pad_dur=0.7[a${i}]`).join(';');
  const concat = built.map((_, i) => `[a${i}]`).join('') + `concat=n=${built.length}:v=0:a=1[out]`;
  run(FF, ['-y', ...inputs, '-filter_complex', `${filters};${concat}`, '-map', '[out]', '-ar', '48000', '-ac', '2', narration]);

  // 5) Subtítulos.
  const ass = path.join(base, `InventarioY-Curso-Extendido-${chId}.ass`);
const srt = path.join(base, `InventarioY-Curso-Extendido-${chId}.srt`);
const entries = buildEntries(built);
await writeAss(entries, ass);
await writeSrt(entries, srt);

  // 6) Exportación final.
  const final = path.join(base, `InventarioY-Curso-Extendido-${chId}.mp4`);
  const subsRel = path.relative(ROOT, ass).replace(/\\/g, '/');
  run(FF, ['-y', '-i', videoOnly, '-i', narration, '-stream_loop', '-1', '-i', MUSIC,
    '-filter_complex', '[1:a]volume=1.0[n];[2:a]volume=0.24[m];[n][m]amix=inputs=2:duration=first:dropout_transition=0,alimiter=limit=0.95[a]',
    '-map', '0:v', '-map', '[a]',
    '-vf', `subtitles=${subsRel}`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', final]);
  console.log(`[OK] ${final} (${total.toFixed(1)}s)`);
}

await browser.close();
console.log('\n[serie] listo');
