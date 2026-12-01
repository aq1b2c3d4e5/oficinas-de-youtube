// Estado compartido de la oficina: agentes, pizarra de tareas, aprobaciones y registro.
// Todo cambio se emite por 'change' y el servidor lo reenvía al navegador por WebSocket.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './config.js';

const STATE_FILE = path.join(DATA_DIR, 'state.json');

export const AGENTS = [
  { id: 'director',     name: 'Directora',        role: 'Coordina el equipo',            color: '#f4b400' },
  { id: 'guionista',    name: 'Guionista',        role: 'Escribe guion y escenas (Claude)', color: '#4285f4' },
  { id: 'productor',    name: 'Productor IA',     role: 'Genera escenas (Higgsfield)',   color: '#a142f4' },
  { id: 'editor',       name: 'Editor',           role: 'Monta el video (ffmpeg)',       color: '#0f9d58' },
  { id: 'shorts',       name: 'Editora Shorts',   role: 'Corta verticales 9:16',         color: '#ff6d00' },
  { id: 'pub_youtube',  name: 'Publicador YT',    role: 'Sube a YouTube',                color: '#ff0000' },
  { id: 'pub_tiktok',   name: 'Publicador TikTok',role: 'Sube a TikTok',                 color: '#25f4ee' },
  { id: 'com_youtube',  name: 'Comunidad YT',     role: 'Responde comentarios YouTube',  color: '#e91e63' },
  { id: 'com_tiktok',   name: 'Comunidad TikTok', role: 'Responde comentarios TikTok',   color: '#fe2c55' },
];

class Office extends EventEmitter {
  constructor() {
    super();
    fs.mkdirSync(DATA_DIR, { recursive: true });
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch {}
    this.agents = Object.fromEntries(
      AGENTS.map((a) => [a.id, { ...a, status: 'idle', task: null }]),
    );
    // Al reiniciar, lo que estaba "en curso" se marca como interrumpido.
    this.tasks = (saved.tasks || []).map((t) =>
      t.status === 'doing' ? { ...t, status: 'error', detail: 'Interrumpida por reinicio' } : t,
    );
    this.approvals = saved.approvals || [];
    this.projects = saved.projects || [];
    this.tokens = saved.tokens || {};
    this.repliedComments = saved.repliedComments || [];
    this.logs = [];
  }

  save() {
    const { tasks, approvals, projects, tokens, repliedComments } = this;
    fs.writeFileSync(
      STATE_FILE,
      JSON.stringify({ tasks: tasks.slice(-200), approvals, projects, tokens, repliedComments }, null, 2),
    );
  }

  snapshot() {
    return {
      agents: Object.values(this.agents),
      tasks: this.tasks.slice(-60),
      approvals: this.approvals.filter((a) => a.status === 'pending'),
      projects: this.projects.slice(-20),
      logs: this.logs.slice(-80),
      connections: { youtube: Boolean(this.tokens.youtube), tiktok: Boolean(this.tokens.tiktok) },
    };
  }

  changed() { this.save(); this.emit('change'); }

  log(agentId, text, level = 'info') {
    const entry = { t: Date.now(), agent: agentId, text, level };
    this.logs.push(entry);
    if (this.logs.length > 300) this.logs.shift();
    console.log(`[${agentId}] ${text}`);
    this.emit('change');
  }

  setAgent(agentId, status, task = null) {
    Object.assign(this.agents[agentId], { status, task });
    this.emit('change');
  }

  // Ejecuta una tarea visible en la pizarra con el agente "trabajando".
  async task(agentId, title, fn, projectId = null) {
    const t = { id: randomUUID(), agent: agentId, title, status: 'doing', projectId, started: Date.now() };
    this.tasks.push(t);
    this.setAgent(agentId, 'working', title);
    this.changed();
    try {
      const result = await fn((detail) => { t.detail = detail; this.emit('change'); });
      t.status = 'done';
      t.ended = Date.now();
      this.setAgent(agentId, 'idle');
      return result;
    } catch (err) {
      t.status = 'error';
      t.detail = err.message;
      this.setAgent(agentId, 'error', err.message);
      this.log(agentId, `Error en "${title}": ${err.message}`, 'error');
      throw err;
    } finally {
      this.changed();
    }
  }

  // Pide aprobación humana. Resuelve true/false (o el texto editado) cuando lo decides en la UI.
  requestApproval(agentId, kind, summary, payload) {
    const a = { id: randomUUID(), agent: agentId, kind, summary, payload, status: 'pending', created: Date.now() };
    this.approvals.push(a);
    this.setAgent(agentId, 'waiting', `Esperando aprobación: ${summary}`);
    this.changed();
    return new Promise((resolve) => {
      const onDecision = (id, decision) => {
        if (id !== a.id) return;
        this.off('decision', onDecision);
        this.setAgent(agentId, 'idle');
        resolve(decision);
      };
      this.on('decision', onDecision);
    });
  }

  decide(id, approve, editedText) {
    const a = this.approvals.find((x) => x.id === id);
    if (!a || a.status !== 'pending') return false;
    a.status = approve ? 'approved' : 'rejected';
    if (editedText) a.payload.text = editedText;
    this.changed();
    this.emit('decision', id, approve ? { approved: true, payload: a.payload } : { approved: false });
    return true;
  }
}

export const office = new Office();
