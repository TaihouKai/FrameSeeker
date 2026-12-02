// node scripts/build-bin.ts [target ...]   (needs Bun on PATH: https://bun.sh)
// Compiles the pipeline's command (src/cli/run.ts) into one self-contained executable per platform, with Bun: the
// person running it needs neither Node nor Bun. Writes dist/frameseeker-<version>-<os>-<arch>[.exe] and SHA256SUMS
// (the ComfyUI nodes check a download against it). Without targets, all of TARGETS.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VERSION } from '../src/version.ts';

/** Bun's target → our file's platform name (os-arch, as the ComfyUI nodes compute it). musl: Alpine and other musl Linux. */
export const TARGETS: Record<string, string> = {
  'bun-windows-x64': 'windows-x64',
  'bun-windows-arm64': 'windows-arm64',
  'bun-linux-x64': 'linux-x64',
  'bun-linux-arm64': 'linux-arm64',
  'bun-linux-x64-musl': 'linux-x64-musl',
  'bun-linux-arm64-musl': 'linux-arm64-musl',
  'bun-darwin-x64': 'macos-x64',
  'bun-darwin-arm64': 'macos-arm64',
};

const wanted = process.argv.slice(2);
const unknown = wanted.filter((t) => !TARGETS[t]);
if (unknown.length) { console.error(`unknown target(s) ${unknown.join(', ')}; known: ${Object.keys(TARGETS).join(', ')}`); process.exit(2); }
const out = 'dist';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const sums: string[] = [];
for (const target of wanted.length ? wanted : Object.keys(TARGETS)) {
  const name = `frameseeker-${VERSION}-${TARGETS[target]}${target.includes('windows') ? '.exe' : ''}`;
  execFileSync('bun', ['build', 'src/cli/run.ts', '--compile', '--minify', `--target=${target}`, '--outfile', join(out, name)], { stdio: 'inherit' });
  sums.push(`${createHash('sha256').update(readFileSync(join(out, name))).digest('hex')}  ${name}`);
  console.log(`  ${name}`);
}
writeFileSync(join(out, 'SHA256SUMS'), sums.join('\n') + '\n');
