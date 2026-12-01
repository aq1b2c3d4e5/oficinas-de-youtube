// Flujo de producción: idea -> guion -> escenas -> montaje -> shorts -> aprobación -> YouTube + TikTok.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config, MEDIA_DIR } from './config.js';
import { office } from './office.js';
import { writeScript } from './services/claude.js';
import { generateClip } from './services/higgsfield.js';
import { concatClips, demoClip, thumbnail, toVertical } from './services/ffmpeg.js';
import * as youtube from './services/youtube.js';
import * as tiktok from './services/tiktok.js';

const mediaUrl = (abs) => '/media/' + path.relative(MEDIA_DIR, abs).replace(/\\/g, '/');

// Ejecuta tareas con un máximo de N a la vez (para no saturar la API de video).
async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; results[i] = await fn(items[i], i); }
  }));
  return results;
}

export async function runProject({ idea, sceneCount = 6, language = 'español', style = '' }) {
  const id = randomUUID().slice(0, 8);
  const dir = path.join(MEDIA_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const project = { id, idea, status: 'en producción', created: Date.now(), files: {}, links: {} };
  office.projects.push(project);
  office.changed();
  const step = (agent, title, fn) => office.task(agent, title, fn, id);

  try {
    await step('director', `Planificar: "${idea.slice(0, 40)}"`, async () => {
      office.log('director', `Nuevo proyecto ${id}. Modo: ${[
        config.anthropic ? 'Claude ✔' : 'Claude DEMO',
        config.higgsfield.enabled ? 'Higgsfield ✔' : 'Higgsfield DEMO',
      ].join(' · ')}`);
    });

    const script = await step('guionista', 'Escribir guion y escenas', async (detail) => {
      detail('Pensando la historia…');
      const s = await writeScript({ idea, sceneCount, language, style });
      fs.writeFileSync(path.join(dir, 'guion.json'), JSON.stringify(s, null, 2));
      office.log('guionista', `Guion listo: "${s.title}" (${s.scenes.length} escenas, ${s.shorts.length} shorts)`);
      return s;
    });
    project.title = script.title;
    office.changed();

    const clips = await pool(script.scenes, 2, (scene, i) =>
      step('productor', `Generar escena ${i + 1}/${script.scenes.length}`, async (detail) => {
        const out = path.join(dir, `escena_${i + 1}.mp4`);
        if (config.higgsfield.enabled) {
          await generateClip({ prompt: scene.prompt, duration: scene.duration, outFile: out, onStatus: detail });
        } else {
          detail('modo demo: clip de prueba');
          await demoClip(out, scene.duration, i);
        }
        return out;
      }));

    const final = await step('editor', 'Montar video final', async (detail) => {
      detail('Uniendo escenas…');
      const out = path.join(dir, 'video_final.mp4');
      await concatClips(clips, out);
      detail('Creando miniatura…');
      await thumbnail(out, path.join(dir, 'miniatura.jpg'));
      return out;
    });
    project.files.video = mediaUrl(final);
    project.files.thumb = mediaUrl(path.join(dir, 'miniatura.jpg'));
    office.changed();

    const shorts = [];
    for (const [i, sh] of script.shorts.entries()) {
      const out = await step('shorts', `Short ${i + 1}: ${sh.title.slice(0, 30)}`, async (detail) => {
        detail('Uniendo escenas elegidas…');
        const joined = path.join(dir, `short_${i + 1}_h.mp4`);
        await concatClips(sh.scene_indexes.map((k) => clips[k]), joined);
        detail('Pasando a vertical 9:16…');
        const v = path.join(dir, `short_${i + 1}.mp4`);
        await toVertical(joined, v);
        return v;
      });
      shorts.push({ ...sh, file: out, url: mediaUrl(out) });
    }
    project.files.shorts = shorts.map((s) => s.url);
    project.status = 'listo para publicar';
    office.changed();

    // Nada sale de tu equipo sin tu visto bueno (salvo AUTO_PUBLISH=true).
    if (!config.autoPublish) {
      const decision = await office.requestApproval('director', 'publish',
        `Publicar "${script.title}" + ${shorts.length} shorts`,
        { projectId: id, video: project.files.video, thumb: project.files.thumb, shorts: project.files.shorts, title: script.title, description: script.description });
      if (!decision.approved) {
        project.status = 'publicación rechazada';
        office.log('director', `Publicación de ${id} cancelada por ti.`);
        office.changed();
        return project;
      }
    }

    await step('pub_youtube', 'Subir video y shorts a YouTube', async (detail) => {
      if (!youtube.youtubeConnected()) {
        office.log('pub_youtube', 'YouTube no conectado: se omite la subida (conéctalo en el panel).', 'warn');
        return;
      }
      detail('Subiendo video principal…');
      const main = await youtube.uploadVideo({ file: final, title: script.title, description: script.description, tags: script.tags, thumb: path.join(dir, 'miniatura.jpg') });
      project.links.youtube = main.url;
      project.links.youtubeShorts = [];
      for (const [i, s] of shorts.entries()) {
        detail(`Subiendo short ${i + 1}…`);
        const title = s.title.includes('#Shorts') ? s.title : `${s.title} #Shorts`;
        const r = await youtube.uploadVideo({ file: s.file, title, description: `${s.caption}\n\nVideo completo: ${main.url}`, tags: script.tags });
        project.links.youtubeShorts.push(r.url);
      }
      office.log('pub_youtube', `Publicado en YouTube (${config.youtube.privacy}): ${main.url}`);
    });

    await step('pub_tiktok', 'Enviar shorts a TikTok (borrador)', async (detail) => {
      if (!tiktok.tiktokConnected()) {
        office.log('pub_tiktok', 'TikTok no conectado: se omite la subida (conéctalo en el panel).', 'warn');
        return;
      }
      for (const [i, s] of shorts.entries()) {
        detail(`Subiendo short ${i + 1}…`);
        await tiktok.uploadDraft(s.file);
      }
      office.log('pub_tiktok', `${shorts.length} shorts en tu bandeja de TikTok. Ábrelos en la app para publicarlos (texto sugerido en guion.json).`);
    });

    const where = [project.links.youtube && 'YouTube', tiktok.tiktokConnected() && 'TikTok (borrador)'].filter(Boolean);
    project.status = where.length ? `publicado en ${where.join(' y ')}` : 'listo (sin publicar: conecta YouTube/TikTok)';
    office.changed();
    return project;
  } catch (err) {
    project.status = `error: ${err.message}`;
    office.changed();
    throw err;
  }
}
