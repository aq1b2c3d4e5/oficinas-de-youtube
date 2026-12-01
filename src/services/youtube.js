// YouTube Data API v3: subir videos/shorts, leer comentarios y responderlos.
import fs from 'node:fs';
import { google } from 'googleapis';
import { config, baseUrl } from '../config.js';
import { office } from '../office.js';

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.force-ssl',
];

function oauthClient() {
  const c = new google.auth.OAuth2(config.youtube.clientId, config.youtube.clientSecret, `${baseUrl()}/auth/youtube/callback`);
  if (office.tokens.youtube) c.setCredentials(office.tokens.youtube);
  // Google renueva el access token solo; guardamos lo nuevo para no perder la sesión.
  c.on('tokens', (t) => { office.tokens.youtube = { ...office.tokens.youtube, ...t }; office.save(); });
  return c;
}

export const youtubeConnected = () => config.youtube.enabled && Boolean(office.tokens.youtube);

export function authUrl() {
  return oauthClient().generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES });
}

export async function handleCallback(code) {
  const { tokens } = await oauthClient().getToken(code);
  office.tokens.youtube = tokens;
  office.changed();
}

const yt = () => google.youtube({ version: 'v3', auth: oauthClient() });

export async function uploadVideo({ file, title, description, tags, thumb }) {
  const res = await yt().videos.insert({
    part: ['snippet', 'status'],
    requestBody: {
      snippet: { title: title.slice(0, 100), description, tags, categoryId: '22' },
      status: {
        privacyStatus: config.youtube.privacy,
        selfDeclaredMadeForKids: false,
        // Declaración obligatoria de contenido realista generado con IA.
        containsSyntheticMedia: true,
      },
    },
    media: { body: fs.createReadStream(file) },
  });
  const id = res.data.id;
  if (thumb) {
    // Las miniaturas personalizadas requieren canal verificado; si falla no es grave.
    try {
      await yt().thumbnails.set({ videoId: id, media: { body: fs.createReadStream(thumb) } });
    } catch (e) {
      office.log('pub_youtube', `Miniatura no aplicada (¿canal sin verificar?): ${e.message}`, 'warn');
    }
  }
  return { id, url: `https://youtu.be/${id}` };
}

let channelId;
export async function listNewComments() {
  if (!channelId) {
    const ch = await yt().channels.list({ part: ['id'], mine: true });
    channelId = ch.data.items?.[0]?.id;
    if (!channelId) throw new Error('La cuenta conectada no tiene canal de YouTube.');
  }
  const res = await yt().commentThreads.list({
    part: ['snippet'], allThreadsRelatedToChannelId: channelId, maxResults: 50, order: 'time',
  });
  return (res.data.items || [])
    .filter((t) => t.snippet.totalReplyCount === 0 && !office.repliedComments.includes(t.id))
    .filter((t) => t.snippet.topLevelComment.snippet.authorChannelId?.value !== channelId)
    .map((t) => ({
      id: t.id,
      videoId: t.snippet.videoId,
      author: t.snippet.topLevelComment.snippet.authorDisplayName,
      text: t.snippet.topLevelComment.snippet.textOriginal,
    }));
}

export async function replyToComment(parentId, text) {
  await yt().comments.insert({ part: ['snippet'], requestBody: { snippet: { parentId, textOriginal: text } } });
}

export async function videoTitle(videoId) {
  try {
    const r = await yt().videos.list({ part: ['snippet'], id: [videoId] });
    return r.data.items?.[0]?.snippet?.title;
  } catch { return undefined; }
}
