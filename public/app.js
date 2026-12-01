import { createOffice } from './office3d.js';

const office = createOffice(document.getElementById('scene'));
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

let agentNames = {};

async function loadStatus() {
  const s = await (await fetch('/api/status')).json();
  const chip = (on, label, link) => `<span class="chip ${on ? 'on' : ''}">${on ? '✔' : '○'} ${label}${link && !on ? ` · <a href="${link}">conectar</a>` : ''}</span>`;
  $('#status').innerHTML = [
    chip(s.claude, s.claude ? 'Claude' : 'Claude (demo)'),
    chip(s.higgsfield, s.higgsfield ? 'Higgsfield' : 'Higgsfield (demo)'),
    s.youtubeApp ? chip(s.youtube, 'YouTube', '/auth/youtube') : chip(false, 'YouTube (falta .env)'),
    s.tiktokApp ? chip(s.tiktok, 'TikTok', '/auth/tiktok') : chip(false, 'TikTok (falta .env)'),
    chip(!s.autoPublish, s.autoPublish ? 'Publica solo' : 'Publica con tu OK'),
  ].join('');
}

function render(state) {
  agentNames = Object.fromEntries(state.agents.map((a) => [a.id, a.name]));
  office.update(state);

  $('#approvalCount').textContent = state.approvals.length;
  $('#approvalCount').dataset.n = state.approvals.length;
  $('#approvals').innerHTML = state.approvals.length ? state.approvals.map((a) => {
    const p = a.payload;
    const body = a.kind === 'publish'
      ? `<video src="${esc(p.video)}" controls preload="metadata" poster="${esc(p.thumb)}"></video>
         ${p.shorts.map((s, i) => `<a href="${esc(s)}" target="_blank">▶ Short ${i + 1}</a>`).join(' ')}`
      : `<div class="who">${esc(p.author)} escribió:</div><div>“${esc(p.comment)}”</div>
         <textarea data-edit="${a.id}" rows="3">${esc(p.text)}</textarea>`;
    return `<div class="card"><div class="who">${esc(agentNames[a.agent])}</div><b>${esc(a.summary)}</b>${body}
      <div class="actions"><button class="ok" data-approve="${a.id}">Aprobar</button><button class="no" data-reject="${a.id}">Rechazar</button></div></div>`;
  }).join('') : '<p class="empty">Nada pendiente.</p>';

  $('#projects').innerHTML = state.projects.length ? state.projects.slice().reverse().map((p) => `
    <div class="card"><b>${esc(p.title || p.idea)}</b><span class="status">${esc(p.status)}</span>
      ${p.files?.video ? `<a href="${esc(p.files.video)}" target="_blank">🎞 Video final</a>` : ''}
      ${(p.files?.shorts || []).map((s, i) => `<a href="${esc(s)}" target="_blank">📱 Short ${i + 1}</a>`).join('')}
      ${p.links?.youtube ? `<a href="${esc(p.links.youtube)}" target="_blank">▶ En YouTube</a>` : ''}
    </div>`).join('') : '<p class="empty">Aún no hay proyectos.</p>';

  $('#logs').innerHTML = state.logs.slice(-40).reverse().map((l) =>
    `<li class="${l.level}"><b>${esc(agentNames[l.agent] || l.agent)}:</b> ${esc(l.text)}</li>`).join('');
}

$('#approvals').addEventListener('click', async (ev) => {
  const id = ev.target.dataset.approve || ev.target.dataset.reject;
  if (!id) return;
  ev.target.disabled = true;
  const text = document.querySelector(`[data-edit="${id}"]`)?.value;
  await post(`/api/approvals/${id}`, { approve: Boolean(ev.target.dataset.approve), text });
});

$('#newProject').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const data = Object.fromEntries(new FormData(ev.target));
  const r = await post('/api/projects', data);
  if (r.ok) ev.target.idea.value = '';
  else alert((await r.json()).error);
});

$('#checkComments').addEventListener('click', () => post('/api/comments/check'));

$('#tiktokReply').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const out = $('#tiktokOut');
  out.textContent = 'Redactando…';
  const r = await post('/api/tiktok/draft-reply', Object.fromEntries(new FormData(ev.target)));
  const j = await r.json();
  out.textContent = j.reply === 'SKIP' ? 'La agente recomienda no responder (spam u ofensivo).' : (j.reply || j.error);
});

function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onmessage = (m) => render(JSON.parse(m.data));
  ws.onclose = () => setTimeout(connect, 1500);
}

loadStatus();
connect();
setInterval(loadStatus, 30_000);
