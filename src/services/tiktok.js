// TikTok Content Posting API. Sube los shorts como BORRADOR a la bandeja de TikTok:
// tú los abres en la app, revisas y publicas. (La publicación directa exige que TikTok audite tu app.)
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { config, baseUrl } from '../config.js';
import { office } from '../office.js';

const OPEN = 'https://open.tiktokapis.com';
const redirectUri = () => `${baseUrl()}/auth/tiktok/callback`;
let pendingState;

export const tiktokConnected = () => config.tiktok.enabled && Boolean(office.tokens.tiktok);

export function authUrl() {
  pendingState = randomUUID();
  const p = new URLSearchParams({
    client_key: config.tiktok.clientKey,
    scope: 'user.info.basic,video.upload',
    response_type: 'code',
    redirect_uri: redirectUri(),
    state: pendingState,
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${p}`;
}

async function tokenRequest(params) {
  const r = await fetch(`${OPEN}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: config.tiktok.clientKey, client_secret: config.tiktok.clientSecret, ...params }),
  });
  const data = await r.json();
  if (!r.ok || data.error) throw new Error(`TikTok OAuth: ${data.error_description || data.error || r.status}`);
  office.tokens.tiktok = { ...data, obtained: Date.now() };
  office.changed();
}

export async function handleCallback(code, state) {
  if (!pendingState || state !== pendingState) throw new Error('Estado OAuth inválido; vuelve a conectar TikTok.');
  pendingState = undefined;
  await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() });
}

async function accessToken() {
  const t = office.tokens.tiktok;
  if (Date.now() > t.obtained + (t.expires_in - 120) * 1000) {
    await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
  }
  return office.tokens.tiktok.access_token;
}

export async function uploadDraft(file) {
  const size = fs.statSync(file).size;
  // Archivos de hasta 64 MB van en un solo trozo; si no, trozos de 10 MB (el último absorbe el resto).
  const chunkSize = size <= 64 * 1024 * 1024 ? size : 10 * 1024 * 1024;
  const total = Math.max(1, Math.floor(size / chunkSize));
  const token = await accessToken();

  const init = await fetch(`${OPEN}/v2/post/publish/inbox/video/init/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunkSize, total_chunk_count: total } }),
  });
  const data = await init.json();
  if (!init.ok || data.error?.code !== 'ok') throw new Error(`TikTok init: ${data.error?.message || init.status}`);
  const { upload_url: uploadUrl, publish_id: publishId } = data.data;

  const buf = fs.readFileSync(file);
  for (let i = 0; i < total; i++) {
    const start = i * chunkSize;
    const end = i === total - 1 ? size - 1 : start + chunkSize - 1;
    const r = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
      body: buf.subarray(start, end + 1),
    });
    if (!r.ok) throw new Error(`TikTok subida trozo ${i + 1}/${total}: ${r.status}`);
  }
  return { publishId };
}
