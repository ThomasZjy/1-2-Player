import * as THREE from 'three';
import { FBXLoader } from './vendor/loaders/FBXLoader.js';
import { OrbitControls } from './vendor/controls/OrbitControls.js';

const DEFAULT_URL = './Samba%20Dancing.fbx';

const el = {
  stage: document.getElementById('stage'),
  loading: document.getElementById('loading'),
  loadingText: document.getElementById('loading-text'),
  loadingBar: document.getElementById('loading-bar'),
  error: document.getElementById('error'),
  errorText: document.getElementById('error-text'),
  file: document.getElementById('file'),
  clip: document.getElementById('clip'),
  play: document.getElementById('play'),
  speed: document.getElementById('speed'),
  skeleton: document.getElementById('skeleton'),
  fit: document.getElementById('fit'),
  timeline: document.getElementById('timeline'),
  time: document.getElementById('time'),
  duration: document.getElementById('duration'),
  stStatus: document.getElementById('st-status'),
  stMesh: document.getElementById('st-mesh'),
  stBones: document.getElementById('st-bones'),
  stClips: document.getElementById('st-clips'),
  stDuration: document.getElementById('st-duration'),
  stLoad: document.getElementById('st-load'),
};

const state = {
  status: 'booting',
  error: null,
  model: null,
  mixer: null,
  action: null,
  clips: [],
  helper: null,
  grid: null,
  playing: true,
  scrubbing: false,
  meta: { bones: 0, meshes: 0, triangles: 0, duration: 0, loadMs: 0 },
};

window.__FBX_DEMO__ = state;

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x0d1218, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;
el.stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1218);

const world = new THREE.Group();
world.name = 'fbx-root';
scene.add(world);

const hemi = new THREE.HemisphereLight(0xdce9ff, 0x2a3140, 2.2);
scene.add(hemi);

const key = new THREE.DirectionalLight(0xffffff, 2.6);
scene.add(key);

const fill = new THREE.DirectionalLight(0x9fc4ff, 1.1);
scene.add(fill);

// ---------------------------------------------------------------- cameras
function makeOrtho() {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10000);
  cam.userData.half = 50;
  return cam;
}

const cameras = {
  persp: new THREE.PerspectiveCamera(42, 1, 0.1, 10000),
  front: makeOrtho(),
  right: makeOrtho(),
  top: makeOrtho(),
};
cameras.top.up.set(0, 0, -1);

const controls = new OrbitControls(cameras.persp, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.screenSpacePanning = true;
controls.mouseButtons = {
  LEFT: THREE.MOUSE.ROTATE,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.PAN,
};

// 顺序必须与 DOM 标签（左上、右上、左下、右下）一致
const cells = [
  { camera: cameras.persp, label: '透视' },
  { camera: cameras.front, label: '前视' },
  { camera: cameras.right, label: '右视' },
  { camera: cameras.top, label: '顶视' },
];

// ---------------------------------------------------------------- layout
function layout() {
  const w = Math.max(1, el.stage.clientWidth);
  const h = Math.max(1, el.stage.clientHeight);
  renderer.setSize(w, h, false);
  const hw = Math.floor(w / 2);
  const hh = Math.floor(h / 2);
  const halfW = Math.max(1, hw - 1);
  const halfH = Math.max(1, hh - 1);
  cells[0].rect = { x: 0, y: hh, w: halfW, h: halfH };
  cells[1].rect = { x: hw, y: hh, w: halfW, h: halfH };
  cells[2].rect = { x: 0, y: 0, w: halfW, h: halfH };
  cells[3].rect = { x: hw, y: 0, w: halfW, h: halfH };
  for (const cell of cells) {
    const aspect = cell.rect.w / cell.rect.h;
    if (cell.camera.isPerspectiveCamera) {
      cell.camera.aspect = aspect;
    } else {
      const half = cell.camera.userData.half;
      cell.camera.left = -half * aspect;
      cell.camera.right = half * aspect;
      cell.camera.top = half;
      cell.camera.bottom = -half;
    }
    cell.camera.updateProjectionMatrix();
  }
}

window.addEventListener('resize', layout);

// ---------------------------------------------------------------- fit
function fitView() {
  if (!state.model) return;
  const box = new THREE.Box3().setFromObject(state.model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const radius = maxDim * 0.5;

  const fov = THREE.MathUtils.degToRad(cameras.persp.fov);
  const dist = (radius / Math.sin(fov / 2)) * 1.18;

  cameras.persp.position.set(
    center.x + dist * 0.8,
    center.y + dist * 0.5,
    center.z + dist * 0.95,
  );
  cameras.persp.near = Math.max(dist / 1000, 0.01);
  cameras.persp.far = dist * 30;
  controls.target.copy(center);
  controls.update();

  const d = Math.max(dist * 2, maxDim * 3);
  const half = radius * 1.2;

  cameras.front.position.set(center.x, center.y, center.z + d);
  cameras.front.lookAt(center);
  cameras.right.position.set(center.x + d, center.y, center.z);
  cameras.right.lookAt(center);
  cameras.top.position.set(center.x, center.y + d, center.z);
  cameras.top.lookAt(center);

  for (const cam of [cameras.front, cameras.right, cameras.top]) {
    cam.userData.half = half;
    cam.near = 0.01;
    cam.far = d * 4;
  }

  key.position.set(center.x + maxDim, center.y + maxDim * 1.6, center.z + maxDim);
  key.target.position.copy(center);
  key.target.updateMatrixWorld();
  scene.add(key.target);

  fill.position.set(center.x - maxDim, center.y + maxDim * 0.6, center.z - maxDim);
  fill.target.position.copy(center);
  fill.target.updateMatrixWorld();
  scene.add(fill.target);

  if (state.grid) {
    scene.remove(state.grid);
    state.grid.geometry.dispose();
    state.grid.material.dispose();
  }
  const gridSize = maxDim * 5;
  state.grid = new THREE.GridHelper(gridSize, 32, 0x2f4155, 0x1a2431);
  state.grid.position.set(center.x, box.min.y, center.z);
  scene.add(state.grid);

  layout();
}

// ---------------------------------------------------------------- stats
function collectMeta(model) {
  let meshes = 0;
  let triangles = 0;
  const bones = new Set();
  model.traverse((obj) => {
    if (obj.isMesh) {
      meshes += 1;
      const geo = obj.geometry;
      if (geo) {
        if (geo.index) triangles += geo.index.count / 3;
        else if (geo.attributes.position) triangles += geo.attributes.position.count / 3;
      }
      obj.frustumCulled = false;
    }
    if (obj.isSkinnedMesh && obj.skeleton) {
      for (const bone of obj.skeleton.bones) bones.add(bone.uuid);
    }
  });
  state.meta.meshes = meshes;
  state.meta.triangles = Math.round(triangles);
  state.meta.bones = bones.size;
}

function fmtTime(sec) {
  if (!Number.isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return m > 0 ? `${m}:${s.toFixed(2).padStart(5, '0')}` : `${s.toFixed(2)} s`;
}

function refreshStats() {
  el.stStatus.textContent = state.status === 'ready' ? '就绪' : state.status;
  el.stMesh.textContent = `${state.meta.meshes} / ${state.meta.triangles.toLocaleString('zh-CN')}`;
  el.stBones.textContent = String(state.meta.bones);
  el.stClips.textContent = String(state.clips.length);
  el.stDuration.textContent = fmtTime(state.meta.duration);
  el.stLoad.textContent = `${Math.round(state.meta.loadMs)} ms`;
}

// ---------------------------------------------------------------- animation
function setupAnimations(model) {
  const all = Array.isArray(model.animations) ? model.animations : [];
  const summary = all.map((clip) => `${clip.name}=${clip.duration.toFixed(2)}s`).join(', ');
  console.info(`[fbx-demo] clips: ${summary || '(none)'}`);

  // FBX 里常有 0 时长的空 Take，直接过滤，避免时间轴被 0 卡住
  state.clips = all.filter((clip) => clip.duration > 0.01);
  el.clip.innerHTML = '';
  for (let i = 0; i < state.clips.length; i += 1) {
    const opt = document.createElement('option');
    opt.value = String(i);
    const name = state.clips[i].name || `动作 ${i + 1}`;
    opt.textContent = `${name} · ${state.clips[i].duration.toFixed(1)}s`;
    el.clip.appendChild(opt);
  }
  el.clip.disabled = state.clips.length === 0;

  if (!state.clips.length) {
    state.meta.duration = 0;
    el.play.disabled = true;
    el.timeline.disabled = true;
    el.time.textContent = '0.00 s';
    el.duration.textContent = '—';
    refreshStats();
    return;
  }

  state.mixer = new THREE.AnimationMixer(model);
  state.action = state.mixer.clipAction(state.clips[0]);
  state.action.setLoop(THREE.LoopRepeat, Infinity);
  state.action.play();

  state.meta.duration = state.clips[0].duration;
  el.play.disabled = false;
  el.timeline.disabled = false;
  el.timeline.max = String(state.clips[0].duration);
  el.timeline.value = '0';
  el.duration.textContent = fmtTime(state.meta.duration);
  el.play.textContent = '暂停';
  state.playing = true;
  refreshStats();
}

function playIndex(index, resetTime = true) {
  if (!state.mixer || !state.clips[index]) return;
  state.mixer.stopAllAction();
  state.action = state.mixer.clipAction(state.clips[index]);
  state.action.setLoop(THREE.LoopRepeat, Infinity);
  state.action.play();
  if (resetTime) state.action.time = 0;
  state.meta.duration = state.clips[index].duration;
  el.timeline.max = String(state.meta.duration);
  el.duration.textContent = fmtTime(state.meta.duration);
  refreshStats();
}

el.clip.addEventListener('change', () => {
  playIndex(Number(el.clip.value), true);
  layout();
});

el.play.addEventListener('click', () => {
  if (!state.action) return;
  state.playing = !state.playing;
  el.play.textContent = state.playing ? '暂停' : '播放';
});

el.speed.addEventListener('change', () => {
  if (state.mixer) state.mixer.timeScale = Number(el.speed.value);
});

el.skeleton.addEventListener('change', () => {
  if (!state.helper) return;
  state.helper.visible = el.skeleton.checked;
});

el.fit.addEventListener('click', fitView);

el.timeline.addEventListener('pointerdown', () => {
  state.scrubbing = true;
});
el.timeline.addEventListener('pointerup', () => {
  state.scrubbing = false;
});
el.timeline.addEventListener('input', () => {
  if (!state.action) return;
  state.action.time = Number(el.timeline.value);
  if (state.mixer) state.mixer.update(0);
  el.time.textContent = fmtTime(state.action.time);
});

// ---------------------------------------------------------------- loading
function showError(err) {
  state.status = 'error';
  state.error = err && err.message ? err.message : String(err);
  el.loading.hidden = true;
  el.error.hidden = false;
  el.errorText.textContent = state.error;
  el.stStatus.textContent = '失败';
  console.error('[fbx-demo]', err);
}

function onLoaded(object, loadMs) {
  state.model = object;
  state.meta.loadMs = loadMs;
  world.add(object);
  object.updateMatrixWorld(true);

  collectMeta(object);

  state.helper = new THREE.SkeletonHelper(object);
  state.helper.visible = el.skeleton.checked;
  scene.add(state.helper);

  setupAnimations(object);
  refreshStats();
  fitView();

  state.status = 'ready';
  state.error = null;
  el.loading.hidden = true;
  el.error.hidden = true;
  el.fit.disabled = false;
  el.stStatus.textContent = '就绪';
  console.info(`[fbx-demo] ready: ${state.meta.meshes} meshes, ${state.meta.bones} bones, ${state.clips.length} clips, ${Math.round(loadMs)} ms`);
}

function loadFromUrl(url) {
  state.status = 'loading';
  el.loading.hidden = false;
  el.error.hidden = true;
  el.loadingText.innerHTML = `正在加载 <b>${url.split('/').pop()}</b> …`;
  el.loadingBar.style.width = '8%';

  const loader = new FBXLoader();
  const started = performance.now();

  loader.load(
    url,
    (object) => onLoaded(object, performance.now() - started),
    (event) => {
      if (event && event.lengthComputable && event.total) {
        el.loadingBar.style.width = `${Math.round((event.loaded / event.total) * 92) + 4}%`;
      } else {
        el.loadingBar.style.width = '45%';
      }
    },
    (err) => showError(err),
  );
}

async function loadFromFile(file) {
  state.status = 'loading';
  el.loading.hidden = false;
  el.error.hidden = true;
  el.loadingText.innerHTML = `正在解析 <b>${file.name}</b> …`;
  el.loadingBar.style.width = '30%';
  const started = performance.now();
  try {
    const buffer = await file.arrayBuffer();
    const loader = new FBXLoader();
    const object = loader.parse(buffer, '');
    onLoaded(object, performance.now() - started);
  } catch (err) {
    showError(err);
  }
}

el.file.addEventListener('change', () => {
  const file = el.file.files && el.file.files[0];
  if (file) loadFromFile(file);
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file && /\.fbx$/i.test(file.name)) loadFromFile(file);
});

// ---------------------------------------------------------------- loop
const timer = new THREE.Timer();

function tick() {
  requestAnimationFrame(tick);
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1);

  if (state.mixer && state.model) {
    if (state.playing && !state.scrubbing) {
      state.mixer.update(dt * Number(el.speed.value));
    }
    if (state.action) {
      const t = state.action.time;
      if (!state.scrubbing) {
        el.timeline.value = String(t);
        el.time.textContent = fmtTime(t);
      }
    }
  }

  if (state.helper && state.helper.visible && state.model) {
    state.model.updateMatrixWorld(true);
    state.helper.updateMatrixWorld(true);
  }

  controls.update();
  render();
}

function render() {
  const w = renderer.domElement.width;
  const h = renderer.domElement.height;
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
  renderer.clear(true, true, true);
  renderer.setScissorTest(true);

  for (const cell of cells) {
    const rect = cell.rect;
    if (!rect) continue;
    renderer.setViewport(rect.x, rect.y, rect.w, rect.h);
    renderer.setScissor(rect.x, rect.y, rect.w, rect.h);
    if (cell.camera.isOrthographicCamera) {
      const aspect = rect.w / rect.h;
      const half = cell.camera.userData.half;
      cell.camera.left = -half * aspect;
      cell.camera.right = half * aspect;
      cell.camera.top = half;
      cell.camera.bottom = -half;
      cell.camera.updateProjectionMatrix();
    }
    renderer.render(scene, cell.camera);
  }
}

// ---------------------------------------------------------------- boot
layout();
refreshStats();
tick();
loadFromUrl(DEFAULT_URL);
