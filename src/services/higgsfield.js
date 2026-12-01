// Generación de escenas con la API de Higgsfield (asíncrona: enviar -> consultar estado -> descargar).
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';

const API = 'https://api.higgsfield.ai';
const TERMINAL = new Set(['completed', 'failed', 'nsfw', 'canceled']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function headers() {
  return {
    Authorization: `Key ${config.higgsfield.keyId}:${config.higgsfield.secret}`,
    'Content-Type': 'application/json',
  };
}

export async function generateClip({ prompt, duration, aspectRatio = '16:9', outFile, onStatus }) {
  const submit = await fetch(`${API}/${config.higgsfield.endpoint}`, {
    method: 'POST',
    headers: { ...headers(), 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ prompt, duration, aspect_ratio: aspectRatio, sound: 'on' }),
  });
  if (!submit.ok) throw new Error(`Higgsfield ${submit.status}: ${await submit.text()}`);
  const job = await submit.json();
  onStatus?.(`en cola (${job.request_id.slice(0, 8)})`);

  const statusUrl = job.status_url || `${API}/requests/${job.request_id}/status`;
  const deadline = Date.now() + 25 * 60_000;
  let res;
  while (Date.now() < deadline) {
    await sleep(8000);
    const r = await fetch(statusUrl, { headers: headers() });
    if (!r.ok) { onStatus?.(`estado HTTP ${r.status}, reintentando`); continue; }
    res = await r.json();
    onStatus?.(res.status);
    if (TERMINAL.has(res.status)) break;
  }
  if (!res || res.status !== 'completed') {
    throw new Error(`La escena terminó como "${res?.status ?? 'timeout'}"${res?.error ? `: ${res.error}` : ''}`);
  }
  const url = res.video?.url;
  if (!url) throw new Error('Higgsfield no devolvió video.url');
  const file = await fetch(url);
  if (!file.ok) throw new Error(`No se pudo descargar el clip (${file.status})`);
  fs.writeFileSync(outFile, Buffer.from(await file.arrayBuffer()));
  return outFile;
}
