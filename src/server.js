import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer } from 'ws';
import { config, ROOT, MEDIA_DIR, baseUrl } from './config.js';
import { office } from './office.js';
import { runProject } from './pipeline.js';
import { startCommentWatchers, checkYouTubeComments, draftTikTokReply } from './comments.js';
import * as youtube from './services/youtube.js';
import * as tiktok from './services/tiktok.js';

fs.mkdirSync(MEDIA_DIR, { recursive: true });
const app = express();
app.use(express.json());
app.use(express.static(path.join(ROOT, 'public')));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three')));
app.use('/media', express.static(MEDIA_DIR));

app.get('/api/state', (_req, res) => res.json(office.snapshot()));

app.get('/api/status', (_req, res) => res.json({
  claude: config.anthropic, higgsfield: config.higgsfield.enabled,
  youtubeApp: config.youtube.enabled, tiktokApp: config.tiktok.enabled,
  youtube: youtube.youtubeConnected(), tiktok: tiktok.tiktokConnected(),
  autoPublish: config.autoPublish, autoReply: config.autoReply,
}));

app.post('/api/projects', (req, res) => {
  const { idea, sceneCount, language, style } = req.body || {};
  if (!idea || typeof idea !== 'string' || idea.trim().length < 3) return res.status(400).json({ error: 'Escribe una idea.' });
  const n = Math.min(12, Math.max(2, Number(sceneCount) || 6));
  runProject({ idea: idea.trim(), sceneCount: n, language: language || 'español', style: style || '' })
    .catch((e) => office.log('director', `Proyecto falló: ${e.message}`, 'error'));
  res.json({ ok: true });
});

app.post('/api/approvals/:id', (req, res) => {
  const ok = office.decide(req.params.id, Boolean(req.body?.approve), req.body?.text);
  res.status(ok ? 200 : 404).json({ ok });
});

app.post('/api/comments/check', (_req, res) => { checkYouTubeComments(); res.json({ ok: true }); });

app.post('/api/tiktok/draft-reply', async (req, res) => {
  const { comment, author, videoTitle } = req.body || {};
  if (!comment) return res.status(400).json({ error: 'Pega el comentario.' });
  try { res.json({ reply: await draftTikTokReply({ comment, author, videoTitle }) }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// --- OAuth ---
app.get('/auth/youtube', (_req, res) => {
  if (!config.youtube.enabled) return res.status(400).send('Falta YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET en .env');
  res.redirect(youtube.authUrl());
});
app.get('/auth/youtube/callback', async (req, res) => {
  try { await youtube.handleCallback(req.query.code); office.log('pub_youtube', 'Canal de YouTube conectado ✔'); res.redirect('/'); }
  catch (e) { res.status(500).send(`Error conectando YouTube: ${e.message}`); }
});
app.get('/auth/tiktok', (_req, res) => {
  if (!config.tiktok.enabled) return res.status(400).send('Falta TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET en .env');
  res.redirect(tiktok.authUrl());
});
app.get('/auth/tiktok/callback', async (req, res) => {
  try { await tiktok.handleCallback(req.query.code, req.query.state); office.log('pub_tiktok', 'Cuenta de TikTok conectada ✔'); res.redirect('/'); }
  catch (e) { res.status(500).send(`Error conectando TikTok: ${e.message}`); }
});

// --- Tiempo real: el navegador recibe el estado completo en cada cambio (agrupado cada 150 ms) ---
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
let pending = false;
office.on('change', () => {
  if (pending) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    const msg = JSON.stringify(office.snapshot());
    for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
  }, 150);
});
wss.on('connection', (ws) => ws.send(JSON.stringify(office.snapshot())));

server.listen(config.port, '127.0.0.1', () => {
  console.log(`\n🎬 Oficina virtual lista en ${baseUrl()}\n`);
  startCommentWatchers();
});
