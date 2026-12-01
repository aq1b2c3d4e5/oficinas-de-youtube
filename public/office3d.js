// Oficina 3D sencilla: escritorios con agentes que trabajan en tiempo real y una pizarra de tareas.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const STATUS = {
  idle:    { label: 'libre',      color: '#8b91a5' },
  working: { label: 'trabajando', color: '#2ecc71' },
  waiting: { label: 'esperando',  color: '#f5b301' },
  error:   { label: 'error',      color: '#ff5c5c' },
};

// Posiciones: la directora junto a la pizarra; el resto en dos filas de escritorios.
const LAYOUT = {
  director:    [0, -4.6],
  guionista:   [-9, 0],  productor:  [-3, 0],  editor:     [3, 0],  shorts:     [9, 0],
  pub_youtube: [-9, 6],  pub_tiktok: [-3, 6],  com_youtube:[3, 6],  com_tiktok: [9, 6],
};

export function createOffice(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1a1d27');
  scene.fog = new THREE.Fog('#1a1d27', 30, 60);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  camera.position.set(0, 17, 25);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 1);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 6; controls.maxDistance = 40;

  scene.add(new THREE.HemisphereLight('#dfe8ff', '#30261c', 1.1));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(8, 18, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
  scene.add(sun);

  // Suelo y paredes
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(32, 24), new THREE.MeshStandardMaterial({ color: '#3a3f4f', roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = 1; floor.receiveShadow = true;
  scene.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ color: '#4a5066' });
  const back = new THREE.Mesh(new THREE.BoxGeometry(32, 6, 0.3), wallMat);
  back.position.set(0, 3, -11); back.receiveShadow = true; scene.add(back);
  const side = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 24), wallMat);
  side.position.set(-16, 3, 1); scene.add(side);

  // Pizarra
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 2048; boardCanvas.height = 900;
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  boardTex.anisotropy = 8;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(14.6, 6.6, 0.15), new THREE.MeshStandardMaterial({ color: '#c9ccd6' }));
  frame.position.set(0, 3.6, -10.75); scene.add(frame);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(14, 6.15), new THREE.MeshBasicMaterial({ map: boardTex }));
  board.position.set(0, 3.6, -10.66); scene.add(board);

  const agents = {};
  for (const [id, [x, z]] of Object.entries(LAYOUT)) agents[id] = makeAgent(scene, id, x, z);

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  let state = { agents: [], tasks: [], approvals: [] };
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    for (const a of Object.values(agents)) animateAgent(a, t);
    // La directora camina hacia quien esté trabajando, como si supervisara.
    const dir = agents.director;
    if (dir) {
      const busy = state.agents.find((a) => a.id !== 'director' && a.status === 'working');
      const [hx, hz] = LAYOUT.director;
      const target = busy && agents[busy.id] ? new THREE.Vector3(agents[busy.id].home.x + 1.6, 0, agents[busy.id].home.z + 0.6) : new THREE.Vector3(hx, 0, hz);
      const pos = dir.person.position;
      const dist = pos.distanceTo(target);
      if (dist > 0.05) {
        pos.lerp(target, Math.min(1, (3.2 * dt) / Math.max(dist, 0.3)));
        dir.person.lookAt(target.x, 0, target.z);
        dir.walking = dist > 0.3;
      } else { dir.walking = false; dir.person.rotation.y = busy ? -Math.PI / 2 : 0; }
      dir.label.position.set(pos.x, 3.0, pos.z);
      dir.icon.position.set(pos.x, 3.65, pos.z);
    }
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    update(next) {
      state = next;
      for (const a of next.agents) {
        const view = agents[a.id];
        if (!view) continue;
        if (view.status !== a.status || view.task !== a.task) {
          view.status = a.status; view.task = a.task;
          setLabel(view, a);
          setIcon(view, a.status);
          view.screen.material.color.set(a.status === 'idle' ? '#111522' : a.status === 'error' ? '#5a1010' : a.status === 'waiting' ? '#5a4a10' : a.color);
        }
      }
      drawBoard(boardCanvas, next);
      boardTex.needsUpdate = true;
    },
  };
}

function makeAgent(scene, id, x, z) {
  const isDirector = id === 'director';
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  scene.add(group);
  const wood = new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: '#22252f' });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.58), new THREE.MeshBasicMaterial({ color: '#111522' }));

  if (!isDirector) {
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 1.3), wood);
    top.position.y = 0.78; top.castShadow = true; top.receiveShadow = true; group.add(top);
    for (const [lx, lz] of [[-1.2, -0.55], [1.2, -0.55], [-1.2, 0.55], [1.2, 0.55]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.08), dark);
      leg.position.set(lx, 0.39, lz); group.add(leg);
    }
    const mon = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.68, 0.06), dark);
    mon.position.set(0, 1.27, -0.35); mon.castShadow = true; group.add(mon);
    screen.position.set(0, 1.27, -0.315); group.add(screen);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.25, 0.1), dark);
    stand.position.set(0, 0.95, -0.35); group.add(stand);
    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.04, 0.28), dark);
    kb.position.set(0, 0.86, 0.15); group.add(kb);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.1, 0.7), new THREE.MeshStandardMaterial({ color: '#333847' }));
    seat.position.set(0, 0.5, 1.05); group.add(seat);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.8, 0.1), seat.material);
    backrest.position.set(0, 0.95, 1.4); group.add(backrest);
  }

  // Persona: cuerpo, cabeza y brazos (sentada en su escritorio o de pie la directora)
  const person = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#888', roughness: 0.6 });
  const skin = new THREE.MeshStandardMaterial({ color: '#f0c9a0', roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.55, 6, 12), bodyMat);
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 20, 16), skin);
  head.castShadow = true;
  const armGeo = new THREE.BoxGeometry(0.12, 0.5, 0.12);
  armGeo.translate(0, -0.25, 0);
  const armL = new THREE.Mesh(armGeo, bodyMat), armR = new THREE.Mesh(armGeo, bodyMat);
  if (isDirector) {
    body.position.y = 1.15; head.position.y = 1.85;
    armL.position.set(-0.4, 1.45, 0); armR.position.set(0.4, 1.45, 0);
    const legGeo = new THREE.BoxGeometry(0.16, 0.7, 0.16); legGeo.translate(0, -0.35, 0);
    const legL = new THREE.Mesh(legGeo, dark), legR = new THREE.Mesh(legGeo, dark);
    legL.position.set(-0.15, 0.72, 0); legR.position.set(0.15, 0.72, 0);
    person.add(legL, legR);
    person.userData.legs = [legL, legR];
    person.position.set(x, 0, z);
    scene.add(person);
  } else {
    body.position.y = 1.0; head.position.y = 1.7;
    armL.position.set(-0.38, 1.28, 0); armR.position.set(0.38, 1.28, 0);
    armL.rotation.x = armR.rotation.x = -1.1;
    person.position.set(0, 0, 0.95);
    person.rotation.y = Math.PI; // mirando al monitor
    group.add(person);
  }
  person.add(body, head, armL, armR);

  const label = makeSprite(512, 160, 3.6);
  const icon = makeSprite(128, 128, 0.7);
  if (isDirector) { label.position.set(x, 3.0, z); icon.position.set(x, 3.65, z); scene.add(label, icon); }
  else { label.position.set(0, 2.6, 0.95); icon.position.set(0, 3.25, 0.95); group.add(label, icon); }
  icon.visible = false;

  return { id, group, person, body, head, armL, armR, screen, label, icon, bodyMat, isDirector,
    home: { x, z }, status: null, task: null, walking: false, phase: Math.random() * 6 };
}

function makeSprite(w, h, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(scale, scale * h / w, 1);
  sprite.userData.canvas = canvas;
  return sprite;
}

function setLabel(view, a) {
  view.bodyMat.color.set(a.color);
  const c = view.label.userData.canvas, g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  roundRect(g, 4, 4, c.width - 8, c.height - 8, 24, 'rgba(15,17,23,.85)');
  g.fillStyle = a.color; g.fillRect(4, 4, 14, c.height - 8);
  g.fillStyle = '#fff'; g.font = 'bold 40px system-ui, sans-serif';
  g.fillText(a.name, 34, 54);
  const st = STATUS[a.status] || STATUS.idle;
  g.fillStyle = st.color; g.font = '28px system-ui, sans-serif';
  g.fillText(`● ${st.label}`, 34, 94);
  g.fillStyle = '#b8bdcc'; g.font = '24px system-ui, sans-serif';
  g.fillText(ellipsis(g, a.task || a.role, c.width - 60), 34, 134);
  view.label.material.map.needsUpdate = true;
}

function setIcon(view, status) {
  const c = view.icon.userData.canvas, g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  const sym = { waiting: ['!', '#f5b301'], error: ['✖', '#ff5c5c'], working: ['⚙', '#2ecc71'] }[status];
  view.icon.visible = Boolean(sym);
  if (!sym) return;
  g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fillStyle = sym[1]; g.fill();
  g.fillStyle = '#111'; g.font = 'bold 72px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(sym[0], 64, 70);
  view.icon.material.map.needsUpdate = true;
}

function animateAgent(a, t) {
  const p = t + a.phase;
  if (a.isDirector) {
    const legs = a.person.userData.legs;
    const swing = a.walking ? Math.sin(p * 9) * 0.6 : 0;
    legs[0].rotation.x = swing; legs[1].rotation.x = -swing;
    a.armL.rotation.x = -swing * 0.7; a.armR.rotation.x = swing * 0.7;
    a.person.position.y = a.walking ? Math.abs(Math.sin(p * 9)) * 0.06 : 0;
  } else if (a.status === 'working') {
    a.armL.rotation.x = -1.1 + Math.sin(p * 18) * 0.18;
    a.armR.rotation.x = -1.1 + Math.cos(p * 18) * 0.18;
    a.head.rotation.x = 0.15 + Math.sin(p * 2) * 0.05;
    a.body.position.y = 1.0 + Math.sin(p * 9) * 0.015;
    a.screen.material.color.offsetHSL(0, 0, Math.sin(p * 6) * 0.004);
  } else {
    a.armL.rotation.x = a.armR.rotation.x = -1.1;
    a.head.rotation.x = a.status === 'waiting' ? -0.25 : 0;
    a.head.rotation.y = a.status === 'idle' ? Math.sin(p * 0.6) * 0.4 : 0;
    a.body.position.y = 1.0 + Math.sin(p * 1.5) * 0.01;
  }
  if (a.icon.visible) {
    const base = a.isDirector ? 3.65 : 3.25;
    a.icon.position.y = base + Math.sin(p * 3) * 0.08;
  }
}

function drawBoard(c, s) {
  const g = c.getContext('2d');
  g.fillStyle = '#f7f8fb'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#1c2030'; g.font = 'bold 56px system-ui, sans-serif';
  g.fillText('PIZARRA DE TAREAS', 48, 80);
  const color = Object.fromEntries(s.agents.map((a) => [a.id, a.color]));
  const name = Object.fromEntries(s.agents.map((a) => [a.id, a.name]));
  const cols = [
    ['EN CURSO', s.tasks.filter((t) => t.status === 'doing'), '#2ecc71'],
    ['ESPERA TU OK', s.approvals.map((a) => ({ agent: a.agent, title: a.summary })), '#f5b301'],
    ['HECHO', s.tasks.filter((t) => t.status === 'done').slice(-7).reverse(), '#4285f4'],
    ['ERRORES', s.tasks.filter((t) => t.status === 'error').slice(-7).reverse(), '#ff5c5c'],
  ];
  const colW = (c.width - 48 * 2 - 30 * 3) / 4;
  cols.forEach(([title, items, accent], i) => {
    const x = 48 + i * (colW + 30);
    g.fillStyle = accent; g.fillRect(x, 110, colW, 8);
    g.fillStyle = '#1c2030'; g.font = 'bold 34px system-ui, sans-serif';
    g.fillText(`${title} (${items.length})`, x, 160);
    items.slice(0, 7).forEach((it, k) => {
      const y = 185 + k * 98;
      roundRect(g, x, y, colW, 86, 14, '#ffffff', '#dde0e8');
      g.fillStyle = color[it.agent] || '#999'; g.fillRect(x, y, 10, 86);
      g.fillStyle = '#1c2030'; g.font = '600 26px system-ui, sans-serif';
      g.fillText(ellipsis(g, it.title, colW - 36), x + 24, y + 36);
      g.fillStyle = '#6b7186'; g.font = '22px system-ui, sans-serif';
      g.fillText(ellipsis(g, `${name[it.agent] || it.agent}${it.detail ? ' · ' + it.detail : ''}`, colW - 36), x + 24, y + 70);
    });
  });
}

function roundRect(g, x, y, w, h, r, fill, stroke) {
  g.beginPath(); g.roundRect(x, y, w, h, r);
  g.fillStyle = fill; g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); }
}

function ellipsis(g, text, max) {
  text = String(text ?? '');
  if (g.measureText(text).width <= max) return text;
  while (text.length > 1 && g.measureText(text + '…').width > max) text = text.slice(0, -1);
  return text + '…';
}
