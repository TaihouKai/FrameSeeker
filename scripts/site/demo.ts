// The scorer in the reader's hands: the page's own copy of src/camera, on three of the repository's example scenes.
// Nothing here scores anything itself: realize, scorer and preview are the ones the pipeline uses.
import { realize, type Scene, type World3D } from '../../src/scene/index.ts';
import { FOCALS, SIZE, frame, pitch, preview, scorer, TERMS, type Aspect, type Cam, type Evaluation, type Objective } from '../../src/camera/index.ts';
import { rng } from '../../src/shared/vec.ts';
import { KP } from '../../src/shared/skeleton.ts';
import classroom from '../../scenes/classroom-talk.json' with { type: 'json' };
import rooftop from '../../scenes/rooftop-strike.json' with { type: 'json' };
import lab from '../../scenes/lab-tanks.json' with { type: 'json' };

type Lang = 'en' | 'zh' | 'ja';
const SCENES: Record<string, Scene> = { classroom: classroom as unknown as Scene, rooftop: rooftop as unknown as Scene, lab: lab as unknown as Scene };
const OBJECTIVES: [Objective, string, string][] = [['full', 'fs', 's1'], ['liu', 'liu', 's2'], ['thirds', 'thirds', 's3']];
const ASPECTS: Aspect[] = ['landscape', 'portrait', 'wide'];
/** the evaluation's own pool: this many random cameras from the search's prior, the valid ones kept (src/eval/eval.ts) */
const POOL = 3000, POOL_SEED = 7;

const UI: Record<Lang, Record<string, string>> = {
  en: {
    title: 'Try the scorer', lead: 'This is the scorer itself, running in your browser on a gray-box stage. Move the camera: every term of §3.2 is recomputed, and the camera is ranked among random valid cameras the way the evaluation ranks a director\'s (§4.1).',
    scene: 'Scene', classroom: 'Classroom talk (emotion)', rooftop: 'Rooftop strike (action)', lab: 'Lab tanks (reveal)',
    format: 'Format', landscape: 'Landscape', portrait: 'Portrait', wide: 'Wide',
    az: 'Around', dist: 'Distance', height: 'Camera height', aim: 'Aim height', pan: 'Aim across', roll: 'Roll', focal: 'Lens',
    best: 'Find the best camera by', random: 'A random valid camera', searching: 'searching…',
    fs: 'FrameSeeker', liu: 'Liu et al. 2010', thirds: 'Rule of thirds',
    score: 'score', beats: 'above {p}% of random valid cameras', ranking: 'ranking…',
    rejected: 'Rejected by a hard constraint', terms: 'Terms of the score', notScored: 'not scored',
    plan: 'From above: drag the camera', info: 'pitch {pitch}° · subject {size} of the frame height · face {face}° off the camera',
    searched: '{n} cameras tried, {ok} valid',
  },
  zh: {
    title: '亲手试试评分器', lead: '这就是评分器本身，在你的浏览器里对着灰盒舞台运行。移动机位：§3.2 的每一项都会重新计算，并且像评估中给导演机位排名那样（§4.1），把这个机位排在随机有效机位之中。',
    scene: '场景', classroom: '教室谈话（情绪）', rooftop: '天台一击（动作）', lab: '实验室的培养罐（揭示）',
    format: '画幅', landscape: '横幅', portrait: '竖幅', wide: '宽幅',
    az: '环绕', dist: '距离', height: '机位高度', aim: '瞄准高度', pan: '瞄准左右', roll: '横滚', focal: '镜头',
    best: '找出最佳机位，按', random: '随机一个有效机位', searching: '搜索中…',
    fs: 'FrameSeeker', liu: 'Liu 等 2010', thirds: '三分法',
    score: '得分', beats: '高于 {p}% 的随机有效机位', ranking: '排名中…',
    rejected: '被硬约束否决', terms: '评分各项', notScored: '未评分',
    plan: '俯视图：可拖动摄影机', info: '俯仰 {pitch}° · 主体占画面高度 {size} · 脸偏离镜头 {face}°',
    searched: '试了 {n} 个机位，{ok} 个有效',
  },
  ja: {
    title: 'スコアラーを試す', lead: 'これはスコアラーそのもので、ブラウザのなかでグレーボックスの舞台に対して動いている。カメラを動かすと §3.2 の各項が計算し直され、評価が演出家のカメラを順位づけるのと同じやり方（§4.1）で、有効なランダムカメラのなかでの順位が出る。',
    scene: 'シーン', classroom: '教室の会話（感情）', rooftop: '屋上の一撃（アクション）', lab: '研究室の培養槽（リビール）',
    format: '画面比', landscape: '横', portrait: '縦', wide: 'ワイド',
    az: '回り込み', dist: '距離', height: 'カメラの高さ', aim: '狙う高さ', pan: '狙いの左右', roll: 'ロール', focal: 'レンズ',
    best: '最良のカメラを探す：', random: '有効なランダムカメラ', searching: '探索中…',
    fs: 'FrameSeeker', liu: 'Liu ら 2010', thirds: '三分割法',
    score: 'スコア', beats: '有効なランダムカメラの {p}% より上', ranking: '順位づけ中…',
    rejected: 'ハード制約で却下', terms: 'スコアの各項', notScored: 'スコアなし',
    plan: '上から：カメラをドラッグ', info: 'ピッチ {pitch}° · 被写体は画面の高さの {size} · 顔はカメラから {face}°',
    searched: '{n} 台のカメラを試し、{ok} 台が有効',
  },
};

/** the camera as the sliders hold it: on a circle around an anchor on the ground plan, aiming near the anchor */
interface Rig { ax: number; az: number; around: number; dist: number; height: number; aim: number; pan: number; roll: number; focal: number }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

let lang: Lang = 'en';
let sceneId = 'classroom', aspect: Aspect = 'landscape';
let world: World3D, judges: Record<Objective, ReturnType<typeof scorer>>;
let rig: Rig;
/** the sorted totals of the pool's valid cameras, by objective, for this scene and format */
let pool: Record<Objective, number[]> | null = null, poolKey = '';
let root: HTMLElement | null = null;
let note = '';

function load() {
  world = realize(SCENES[sceneId]);
  judges = { full: scorer(world, 'full'), liu: scorer(world, 'liu'), thirds: scorer(world, 'thirds') };
  best('full', false);
}

function camOf(r: Rig): Cam {
  const g = world.world.groundY, s = Math.sin(r.around), c = Math.cos(r.around);
  return {
    pos: [r.ax + r.dist * s, g + r.height, r.az + r.dist * c],
    // across: to the camera's right
    target: [r.ax - r.pan * c, g + r.aim, r.az + r.pan * s],
    roll: r.roll, focal: r.focal, aspect,
  };
}
function rigOf(cam: Cam): Rig {
  const g = world.world.groundY, dx = cam.pos[0] - cam.target[0], dz = cam.pos[2] - cam.target[2];
  return { ax: cam.target[0], az: cam.target[2], around: Math.atan2(dx, dz), dist: Math.max(0.3, Math.hypot(dx, dz)), height: cam.pos[1] - g, aim: cam.target[1] - g, pan: 0, roll: cam.roll, focal: cam.focal };
}

function best(objective: Objective, report = true) {
  const r = judges[objective].search({ seed: 1, k: 1, aspects: [aspect] });
  if (r.candidates[0]) rig = rigOf(r.candidates[0].cam);
  note = report ? fill(UI[lang].searched, { n: r.sampled.toLocaleString(), ok: r.accepted.toLocaleString() }) : '';
}
function randomValid() {
  const next = judges.full.random(rng(Math.floor(Math.random() * 1e9)), [aspect]);
  for (let i = 0; i < 5000; i++) { const c = next(); if (judges.full.evaluate(c).ok) { rig = rigOf(c); break; } }
  note = '';
}

function ensurePool(then: () => void) {
  const key = `${sceneId}/${aspect}`;
  if (poolKey === key) return;
  poolKey = key; pool = null;
  setTimeout(() => {
    if (poolKey !== key) return;
    const next = judges.full.random(rng(POOL_SEED), [aspect]);
    const totals: Record<Objective, number[]> = { full: [], liu: [], thirds: [] };
    for (let i = 0; i < POOL; i++) {
      const c = next(), e = judges.full.evaluate(c);
      if (!e.ok) continue;
      totals.full.push(e.total);
      // the baselines are read off the same evaluation (camera/score.ts: liuOnly, thirdsOnly)
      totals.liu.push(judges.liu.evaluate(c).total); totals.thirds.push(judges.thirds.evaluate(c).total);
    }
    for (const k of Object.keys(totals) as Objective[]) totals[k].sort((a, b) => a - b);
    pool = totals;
    then();
  }, 30);
}
/** the share of the pool scoring below x */
function below(sorted: number[], x: number): number {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < x) lo = mid + 1; else hi = mid; }
  return sorted.length ? lo / sorted.length : NaN;
}

// ---------------------------------------------------------------- the view

interface Slider { key: keyof Rig; min: number; max: number; step: number; log?: boolean; show: (v: number) => string; get?: (r: Rig) => number; set?: (r: Rig, v: number) => void }
const deg = (rad: number) => rad * 180 / Math.PI;
const SLIDERS: Slider[] = [
  { key: 'around', min: -180, max: 180, step: 1, show: (v) => `${v.toFixed(0)}°`, get: (r) => deg(r.around), set: (r, v) => { r.around = v * Math.PI / 180; } },
  { key: 'dist', min: 0.4, max: 60, step: 0.001, log: true, show: (v) => `${v.toFixed(v < 10 ? 2 : 1)} m` },
  { key: 'height', min: 0.1, max: 30, step: 0.001, log: true, show: (v) => `${v.toFixed(2)} m` },
  { key: 'aim', min: 0, max: 4, step: 0.01, show: (v) => `${v.toFixed(2)} m` },
  { key: 'pan', min: -3, max: 3, step: 0.01, show: (v) => `${v.toFixed(2)} m` },
  { key: 'roll', min: -15, max: 15, step: 0.5, show: (v) => `${v.toFixed(1)}°`, get: (r) => deg(r.roll), set: (r, v) => { r.roll = v * Math.PI / 180; } },
  { key: 'focal', min: 0, max: FOCALS.length - 1, step: 1, show: (v) => `${FOCALS[v]} mm`, get: (r) => Math.max(0, FOCALS.indexOf(r.focal)), set: (r, v) => { r.focal = FOCALS[v]; } },
];
const LABEL: Record<string, string> = { around: 'az', dist: 'dist', height: 'height', aim: 'aim', pan: 'pan', roll: 'roll', focal: 'focal' };

let parts: {
  canvas: HTMLCanvasElement; banner: HTMLElement; plan: HTMLCanvasElement; scores: HTMLElement; terms: HTMLElement; info: HTMLElement; note: HTMLElement;
  sliders: Map<string, { input: HTMLInputElement; out: HTMLElement; s: Slider }>;
} | null = null;

function mount(container: HTMLElement) {
  root = container;
  const ui = UI[lang];
  const seg = <T extends string>(label: string, options: [T, string][], current: T, pick: (v: T) => void) => {
    const g = el('div', 'seg');
    g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
    for (const [value, text] of options) {
      const b = el('button', '', text);
      b.type = 'button'; b.setAttribute('aria-pressed', String(value === current));
      b.onclick = () => pick(value);
      g.append(b);
    }
    return g;
  };
  const field = (label: string, control: HTMLElement) => { const f = el('div', 'field'); f.append(el('span', 'name', label), control); return f; };

  const head = el('div', 'head');
  head.append(
    field(ui.scene, seg(ui.scene, Object.keys(SCENES).map((k) => [k, ui[k]] as [string, string]), sceneId, (v) => { sceneId = v; busy(() => { load(); mount(container); }); })),
    field(ui.format, seg(ui.format, ASPECTS.map((a) => [a, ui[a]] as [Aspect, string]), aspect, (v) => { aspect = v; mount(container); })),
  );

  const stage = el('div', 'stage'), canvas = el('canvas'), banner = el('div', 'banner');
  banner.hidden = true;
  stage.append(canvas, banner);

  const sliders = new Map<string, { input: HTMLInputElement; out: HTMLElement; s: Slider }>();
  const controls = el('div', 'controls');
  for (const s of SLIDERS) {
    const input = el('input'), out = el('output');
    input.type = 'range'; input.min = String(s.log ? Math.log(s.min) : s.min); input.max = String(s.log ? Math.log(s.max) : s.max); input.step = String(s.step);
    input.setAttribute('aria-label', ui[LABEL[s.key]]);
    input.oninput = () => {
      const v = s.log ? Math.exp(+input.value) : +input.value;
      if (s.set) s.set(rig, v); else (rig[s.key] as number) = v;
      note = '';
      draw(true);
    };
    input.onchange = () => draw(false);
    const row = el('label', 'slider');
    row.append(el('span', 'name', ui[LABEL[s.key]]), input, out);
    controls.append(row);
    sliders.set(s.key, { input, out, s });
  }

  const actions = el('div', 'actions');
  const bestRow = el('div', 'field');
  bestRow.append(el('span', 'name', ui.best));
  for (const [o, name, cls] of OBJECTIVES) {
    const b = el('button', 'act');
    b.type = 'button'; b.append(el('span', `dot ${cls}`), ui[name]);
    b.onclick = () => busy(() => { best(o); draw(false); });
    bestRow.append(b);
  }
  const rnd = el('button', 'act', ui.random);
  rnd.type = 'button'; rnd.onclick = () => { randomValid(); draw(false); };
  actions.append(bestRow, rnd);

  const plan = el('canvas', 'plan');
  plan.width = 300; plan.height = 300;
  plan.setAttribute('aria-label', ui.plan);
  const planBox = el('figure', 'planbox');
  planBox.append(plan, el('figcaption', '', ui.plan));
  dragOn(plan);

  const scores = el('div', 'scores'), terms = el('div', 'terms'), info = el('p', 'info'), noteEl = el('p', 'info');
  const left = el('div', 'left'), right = el('div', 'right');
  left.append(stage, info, scores, el('h5', '', ui.terms), terms);
  right.append(planBox, controls, actions, noteEl);
  const body = el('div', 'body');
  body.append(left, right);
  container.replaceChildren(el('h4', '', ui.title), el('p', 'note', ui.lead), head, body);
  parts = { canvas, banner, plan, scores, terms, info, note: noteEl, sliders };
  draw(false);
}

/** run something slow after the page has shown that it is working */
function busy(work: () => void) {
  if (parts) { parts.note.textContent = UI[lang].searching; }
  root?.classList.add('busy');
  setTimeout(() => { work(); root?.classList.remove('busy'); }, 30);
}

let sharpTimer = 0, shownTerms: typeof TERMS[number][] = [];
function draw(moving: boolean) {
  if (!parts || !root) return;
  const ui = UI[lang], cam = camOf(rig);
  for (const { input, out, s } of parts.sliders.values()) {
    const v = s.get ? s.get(rig) : (rig[s.key] as number);
    const shown = Math.min(s.max, Math.max(s.min, v));
    if (document.activeElement !== input || !moving) input.value = String(s.log ? Math.log(shown) : shown);
    out.textContent = s.show(s.key === 'focal' ? Math.round(v) : v);
  }
  const e = judges.full.evaluate(cam);
  paint(cam, moving ? 0.25 : 0.5);
  clearTimeout(sharpTimer);
  if (moving) sharpTimer = window.setTimeout(() => paint(camOf(rig), 0.5), 180);
  parts.banner.hidden = e.ok;
  parts.banner.textContent = e.ok ? '' : `${ui.rejected}: ${e.reject}`;
  parts.canvas.classList.toggle('rejected', !e.ok);

  // the three objectives on this camera
  ensurePool(() => draw(false));
  parts.scores.replaceChildren(...OBJECTIVES.map(([o, name, cls]) => {
    const ev = o === 'full' ? e : judges[o].evaluate(cam);
    const card = el('div', 'score');
    const top = el('div', 'key');
    top.append(el('span', `dot ${cls}`), el('span', '', ui[name]));
    card.append(top, el('div', 'value', ev.ok ? ev.total.toFixed(3) : '–'),
      el('div', 'rank', !ev.ok ? ui.notScored : pool ? fill(ui.beats, { p: (100 * below(pool[o], ev.total)).toFixed(1) }) : ui.ranking));
    return card;
  }));
  // a rejected camera has no terms: the rows of the last scored one stay, empty
  if (e.ok) shownTerms = TERMS.filter((t) => e.terms[t] !== undefined);
  parts.terms.replaceChildren(...shownTerms.map((t) => {
    const row = el('div', 'term'), bar = el('div', 'meter'), inner = el('span');
    inner.style.width = `${Math.max(0, Math.min(1, e.ok ? e.terms[t]! : 0)) * 100}%`;
    bar.append(inner);
    row.append(el('code', '', t), bar, el('span', 'v', e.ok ? e.terms[t]!.toFixed(2) : '–'));
    return row;
  }));
  parts.info.textContent = e.ok ? fill(ui.info, { pitch: deg(pitch(frame(cam))).toFixed(0), size: (e.info.subject_size ?? 0).toFixed(2), face: (e.info.face_angle ?? 0).toFixed(0) }) : '';
  parts.note.textContent = note;
  drawPlan(cam);
}

function paint(cam: Cam, scale: number) {
  if (!parts) return;
  const img = preview(world, cam, scale), c = parts.canvas;
  if (c.width !== img.width || c.height !== img.height) { c.width = img.width; c.height = img.height; }
  c.style.aspectRatio = `${SIZE[cam.aspect].w} / ${SIZE[cam.aspect].h}`;
  const ctx = c.getContext('2d')!, data = ctx.createImageData(img.width, img.height), n = img.width * img.height;
  for (let i = 0; i < n; i++) {
    data.data[i * 4] = img.pixels[i * 3]; data.data[i * 4 + 1] = img.pixels[i * 3 + 1]; data.data[i * 4 + 2] = img.pixels[i * 3 + 2]; data.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
}

// ---- the plan: the people and the set from above, the camera and what it sees
/** metres across the plan, and its centre: fixed while a drag lasts */
let planView = { cx: 0, cz: 0, span: 8 }, dragging = false;
const ACTOR = ['#dc3c3c', '#3c6ee6', '#3caa5a', '#e69628', '#9650c8', '#28b4be'];

function fitPlan(cam: Cam) {
  const xs = [cam.pos[0], cam.target[0]], zs = [cam.pos[2], cam.target[2]];
  for (const a of world.solved.actors.values()) { xs.push(a.head[0]); zs.push(a.head[2]); }
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  planView = { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, span: Math.max(4, Math.max(x1 - x0, z1 - z0) * 1.35) };
}
function drawPlan(cam: Cam) {
  if (!parts) return;
  if (!dragging) fitPlan(cam);
  const c = parts.plan, ctx = c.getContext('2d')!, W = c.width, k = W / planView.span;
  const X = (x: number) => W / 2 + (x - planView.cx) * k, Y = (z: number) => W / 2 + (z - planView.cz) * k;
  const css = getComputedStyle(c), ink = css.getPropertyValue('--text-2').trim() || '#666', line = css.getPropertyValue('--line').trim() || '#ddd';
  ctx.clearRect(0, 0, W, W);
  const room = world.world.room;
  if (room) { ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.strokeRect(X(-room.hx), Y(-room.hz), 2 * room.hx * k, 2 * room.hz * k); }
  // the set: every box of the world that stands on the ground and is not a person
  const people = new Set(world.solved.actors.keys());
  ctx.fillStyle = line;
  for (const p of world.world.prims) {
    if (p.kind !== 'box' || people.has(p.owner) || p.half[1] < 0.15 || p.half[0] > 40 || p.half[2] > 40) continue;
    ctx.save(); ctx.translate(X(p.c[0]), Y(p.c[2])); ctx.rotate(-p.yaw); ctx.fillRect(-p.half[0] * k, -p.half[2] * k, 2 * p.half[0] * k, 2 * p.half[2] * k); ctx.restore();
  }
  // what the camera sees: its horizontal field of view
  const f = frame(cam), half = Math.atan(1 / (2 * f.k * f.ar)), dir = Math.atan2(cam.target[0] - cam.pos[0], cam.target[2] - cam.pos[2]), far = planView.span;
  ctx.fillStyle = 'rgba(37, 125, 224, 0.13)';
  ctx.beginPath(); ctx.moveTo(X(cam.pos[0]), Y(cam.pos[2]));
  for (const a of [dir - half, dir + half]) ctx.lineTo(X(cam.pos[0] + Math.sin(a) * far), Y(cam.pos[2] + Math.cos(a) * far));
  ctx.closePath(); ctx.fill();
  let i = 0;
  for (const a of world.solved.actors.values()) {
    const nose = a.points[KP.nose], d = Math.hypot(nose[0] - a.head[0], nose[2] - a.head[2]) || 1;
    ctx.fillStyle = ctx.strokeStyle = ACTOR[i++ % ACTOR.length];
    ctx.beginPath(); ctx.arc(X(a.head[0]), Y(a.head[2]), Math.max(5, 0.22 * k), 0, Math.PI * 2); ctx.fill();
    // which way they face
    ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(X(a.head[0]), Y(a.head[2]));
    ctx.lineTo(X(a.head[0] + (nose[0] - a.head[0]) / d * 0.55), Y(a.head[2] + (nose[2] - a.head[2]) / d * 0.55)); ctx.stroke();
  }
  ctx.fillStyle = css.getPropertyValue('--text').trim() || '#000';
  ctx.beginPath(); ctx.arc(X(cam.pos[0]), Y(cam.pos[2]), 7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = css.getPropertyValue('--surface').trim() || '#fff'; ctx.lineWidth = 2; ctx.stroke();
}
function dragOn(c: HTMLCanvasElement) {
  const at = (e: PointerEvent) => { const b = c.getBoundingClientRect(), k = planView.span / b.width; return [planView.cx + (e.clientX - b.left - b.width / 2) * k, planView.cz + (e.clientY - b.top - b.height / 2) * k]; };
  const move = (e: PointerEvent) => {
    const [x, z] = at(e), dx = x - rig.ax, dz = z - rig.az;
    rig.around = Math.atan2(dx, dz); rig.dist = Math.max(0.4, Math.hypot(dx, dz));
    note = '';
    draw(true);
  };
  c.addEventListener('pointerdown', (e) => { dragging = true; c.setPointerCapture(e.pointerId); move(e); });
  c.addEventListener('pointermove', (e) => { if (dragging) move(e); });
  const end = () => { if (dragging) { dragging = false; draw(false); } };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
}

// ---------------------------------------------------------------- wiring: the page tells which language is on show
function place() {
  const l = document.querySelector<HTMLElement>('main > article:not([hidden])');
  const box = l?.querySelector<HTMLElement>('[data-demo]');
  if (!l || !box) return;
  lang = (l.dataset.lang as Lang) ?? 'en';
  if (!world) load();
  mount(box);
}
let started = false;
document.addEventListener('fs:lang', () => { if (started) place(); });
// the stage is built when the reader gets near it, not on load
const first = document.querySelector('[data-demo]');
if (first) {
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); started = true; place(); } }, { rootMargin: '600px' });
  for (const b of document.querySelectorAll('[data-demo]')) io.observe(b);
}
