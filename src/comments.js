// Agentes de comunidad: leen comentarios nuevos, Claude redacta la respuesta y (con tu aprobación) se publica.
import { config } from './config.js';
import { office } from './office.js';
import { draftReply } from './services/claude.js';
import * as youtube from './services/youtube.js';

let running = false;

export async function checkYouTubeComments() {
  if (running || !youtube.youtubeConnected()) return;
  running = true;
  try {
    const comments = await office.task('com_youtube', 'Revisar comentarios de YouTube', async (detail) => {
      const list = await youtube.listNewComments();
      detail(`${list.length} sin responder`);
      return list;
    });
    for (const c of comments.slice(0, 10)) {
      const title = await youtube.videoTitle(c.videoId);
      const reply = await office.task('com_youtube', `Redactar respuesta a ${c.author}`, () =>
        draftReply({ platform: 'YouTube', videoTitle: title, comment: c.text, author: c.author }));
      if (reply === 'SKIP') {
        office.repliedComments.push(c.id);
        office.log('com_youtube', `Comentario de ${c.author} ignorado (spam/ofensivo).`);
        continue;
      }
      let text = reply;
      if (!config.autoReply) {
        const d = await office.requestApproval('com_youtube', 'reply', `Responder a ${c.author}: "${c.text.slice(0, 60)}"`,
          { platform: 'youtube', commentId: c.id, comment: c.text, author: c.author, text: reply });
        if (!d.approved) { office.repliedComments.push(c.id); office.changed(); continue; }
        text = d.payload.text;
      }
      await office.task('com_youtube', `Publicar respuesta a ${c.author}`, () => youtube.replyToComment(c.id, text));
      office.repliedComments.push(c.id);
      office.changed();
    }
  } catch (e) {
    office.log('com_youtube', `No se pudieron revisar comentarios: ${e.message}`, 'error');
  } finally {
    running = false;
  }
}

// TikTok no ofrece API pública para leer/responder comentarios de tus videos.
// Este agente redacta la respuesta a un comentario que pegas en el panel; tú la copias en la app.
export function draftTikTokReply({ comment, author, videoTitle }) {
  return office.task('com_tiktok', `Redactar respuesta TikTok${author ? ` a ${author}` : ''}`, () =>
    draftReply({ platform: 'TikTok', videoTitle, comment, author }));
}

export function startCommentWatchers() {
  const ms = Math.max(5, config.commentsPollMinutes) * 60_000;
  setTimeout(checkYouTubeComments, 20_000);
  setInterval(checkYouTubeComments, ms);
}
