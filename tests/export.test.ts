import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runScene, runStoryboard, type Storyboard } from '../src/pipeline.ts';
import { EXPORT_FORMAT, writeExport, type ExportManifest } from '../src/export.ts';
import { VERSION } from '../src/version.ts';
import { envChat, type Scene } from '../src/scene/index.ts';
import { decodePng } from '../src/shared/png.ts';
import { frame, project } from '../src/camera/index.ts';

const scene = JSON.parse(readFileSync('scenes/classroom-talk.json', 'utf8')) as Scene;
const quick = { n: 400, refine: 4, iters: 8 };
const png = (p: string) => decodePng(readFileSync(p));

describe('export: a run as files any tool can read', () => {
  it('EX1 every shot has its maps and a mask per region, at the size and with the words the manifest gives', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fs-export-'));
    try {
      const r = await runScene(scene, { k: 2, search: quick });
      const m = writeExport(r, dir, { version: VERSION, input: 'classroom-talk.json' });
      const read = JSON.parse(readFileSync(join(dir, 'frameseeker.json'), 'utf8')) as ExportManifest;
      expect(read).toEqual(JSON.parse(JSON.stringify(m)));
      expect(read.format).toBe(EXPORT_FORMAT);
      expect(read.panels).toHaveLength(1);
      expect(read.panels[0].shots.length).toBe(r.panels[0].shots.length);
      for (const s of read.panels[0].shots) {
        const at = join(dir, s.dir);
        for (const f of Object.values(s.files)) {
          const img = png(join(at, f!));
          expect([img.width, img.height]).toEqual([s.width, s.height]);
        }
        expect(png(join(at, s.files.depth)).channels).toBe(1);
        expect(png(join(at, s.files.pose)).channels).toBe(3);
        expect(s.regions.length).toBeGreaterThan(0);
        for (const g of s.regions) {
          const mask = png(join(at, g.mask));
          expect([mask.width, mask.height, mask.channels]).toEqual([s.width, s.height, 1]);
          expect(mask.pixels.some((v) => v > 0)).toBe(true);
          expect(g.box[0]).toBeLessThanOrEqual(g.box[2]);
        }
        // a person's words are the scene's own: look, outfit, expression
        const a = scene.actors[0], ra = s.regions.find((g) => g.id === a.id);
        if (ra) expect(ra.words).toEqual([...a.prompt.look, ...a.prompt.outfit, ...a.prompt.expression]);
        expect(s.people.map((p) => p.id).sort()).toEqual(scene.actors.map((x) => x.id).sort());
        for (const p of s.people) expect(p.joints).toHaveLength(18);
        expect(s.focus).toBe(scene.moment.focus);
      }
      expect(existsSync(join(dir, 'scene.json'))).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('EX2 a strip: one folder per panel, the strip picture, the panel\'s beat and intent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fs-export-'));
    try {
      const board = JSON.parse(readFileSync('storyboards/sprain.json', 'utf8')) as Storyboard;
      const r = await runStoryboard(board, { search: quick });
      const m = writeExport(r, dir, { version: VERSION, input: 'sprain.json' });
      expect(m.panels).toHaveLength(board.panels.length);
      expect(m.strip).toBe('strip.png');
      expect(existsSync(join(dir, 'strip.png'))).toBe(true);
      m.panels.forEach((p, i) => {
        expect(p.panel).toBe(i + 1);
        expect(p.beat).toEqual(board.panels[i].beat ?? null);
        expect(p.shots[0].dir).toBe(`panel-${i + 1}/shot-1`);
        expect(existsSync(join(dir, p.shots[0].dir, 'depth.png'))).toBe(true);
      });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('EX3 the version written into exports is package.json\'s', () => {
    expect(VERSION).toBe(JSON.parse(readFileSync('package.json', 'utf8')).version);
  });

  it('EX4 the LLM comes from the environment; a URL without a model is refused', () => {
    expect(() => envChat({ FRAMESEEKER_LLM_URL: 'http://localhost:1/v1' })).toThrow(/FRAMESEEKER_LLM_MODEL/);
    expect(typeof envChat({ FRAMESEEKER_LLM_URL: 'http://localhost:1/v1/', FRAMESEEKER_LLM_MODEL: 'm' })).toBe('function');
  });

  it('EX5 the 3D layout: valid glTF, a mesh per thing, and each camera sees what the shot sees', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fs-export-'));
    try {
      const r = await runScene(scene, { k: 2, search: quick });
      const m = writeExport(r, dir, { version: VERSION, input: 'classroom-talk.json' });
      expect(m.panels[0].layout).toBe('panel-1/layout.gltf');
      const g = JSON.parse(readFileSync(join(dir, m.panels[0].layout!), 'utf8'));
      expect(g.asset.version).toBe('2.0');
      const bin = Buffer.from(g.buffers[0].uri.split(',')[1], 'base64');
      expect(bin.length).toBe(g.buffers[0].byteLength);
      const names = g.nodes.map((n: { name: string }) => n.name);
      for (const a of scene.actors) expect(names).toContain(a.id);
      // every index points at a vertex of its own mesh, and the positions lie within the bounds given
      for (const mesh of g.meshes) {
        const pr = mesh.primitives[0], pa = g.accessors[pr.attributes.POSITION], ia = g.accessors[pr.indices];
        const pv = g.bufferViews[pa.bufferView], iv = g.bufferViews[ia.bufferView];
        const idx = new Uint32Array(bin.buffer, bin.byteOffset + iv.byteOffset, ia.count);
        expect(Math.max(...idx)).toBeLessThan(pa.count);
        expect(ia.count % 3).toBe(0);
        const pos = new Float32Array(bin.buffer, bin.byteOffset + pv.byteOffset, pa.count * 3);
        for (let i = 0; i < pos.length; i++) { expect(pos[i]).toBeGreaterThanOrEqual(pa.min[i % 3] - 1e-6); expect(pos[i]).toBeLessThanOrEqual(pa.max[i % 3] + 1e-6); }
      }
      // a glTF camera looks along −Z with +Y up: through it, the focus's head lands where FrameSeeker's own projection puts it
      const head = r.panels[0].world.solved.actors.get(scene.moment.focus)!.head;
      for (const [si, s] of r.panels[0].shots.entries()) {
        const node = g.nodes.find((n: { name: string }) => n.name === `shot-${si + 1}`), cam = g.cameras[node.camera].perspective;
        const [x, y, z, w] = node.rotation, d = head.map((v, i) => v - node.translation[i]);
        // rotate d by the inverse quaternion: camera-space coordinates
        const rot = (v: number[], q: number[]) => {
          const [qx, qy, qz, qw] = q, tx = 2 * (qy * v[2] - qz * v[1]), ty = 2 * (qz * v[0] - qx * v[2]), tz = 2 * (qx * v[1] - qy * v[0]);
          return [v[0] + qw * tx + qy * tz - qz * ty, v[1] + qw * ty + qz * tx - qx * tz, v[2] + qw * tz + qx * ty - qy * tx];
        };
        const c = rot(d, [-x, -y, -z, w]), t = Math.tan(cam.yfov / 2);
        const u = 0.5 + c[0] / (-c[2]) / (2 * t * cam.aspectRatio), v = 0.5 - c[1] / (-c[2]) / (2 * t);
        const mine = project(frame(s.shot.cam), head)!;
        expect(u).toBeCloseTo(mine.u, 4);
        expect(v).toBeCloseTo(mine.v, 4);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
