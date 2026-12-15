// The research report exists in three languages (docs/RESEARCH*.md). Two things keep them from drifting apart:
//   - the held-out results (docs/data/heldout.json) are written once and the result tables of all three reports are
//     generated from them, between <!-- gen:NAME --> and <!-- /gen --> markers;
//   - parity(): the three files must have the same structure (blocks, headings, figures, formulas, tables) and the
//     same numbers in every block, so a change made in one language and forgotten in another fails the tests.
// `node scripts/docs.ts` rewrites the generated blocks; `--check` only reports. tests/docs.test.ts runs both checks.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Lang = 'en' | 'zh' | 'ja';
export const REPORTS: Record<Lang, string> = { en: 'docs/RESEARCH.md', zh: 'docs/RESEARCH_CH.md', ja: 'docs/RESEARCH_JP.md' };
export const LANGS = Object.keys(REPORTS) as Lang[];

interface Episode {
  id: string;
  title: Record<Lang, string>; studio: Record<Lang, string>;
  /** the commit the scorer was frozen at when the episode was scored */
  commit: string;
  shots: number;
  /** shots whose director's camera is in the top 5% of the candidates, by objective */
  top5: { frameseeker: number; liu: number; thirds: number };
  top3: number;
  /** median percentile of the director's camera, by objective */
  median: { frameseeker: number; liu: number; thirds: number };
  /**
   * every shot: the sampled frame's number (one every 10 s), the scene's rough shot type as annotated, and the
   * percentile (0–100) of the director's camera by each objective; null where the per-shot result was not kept
   */
  results: { frame: number; intent: string; frameseeker: number; liu: number | null; thirds: number | null }[];
}
export interface HeldOut { episodes: Episode[] }
export const heldOut = (): HeldOut => JSON.parse(readFileSync(resolve('docs/data/heldout.json'), 'utf8'));

// ---------------------------------------------------------------- generated blocks

const T = {
  en: {
    open: ' (', close: ')', sep: ', ',
    summaryHead: (n: number, k: number) => `| Director's camera in the top 5% | All held-out (${n} episodes) | Latest held-out run (${k} episodes, new series and studios) |`,
    fs: '**FrameSeeker\'s scorer**', shots: ' shots',
    liu: 'Liu et al. 2010\'s composition score, same constraints, same cameras', thirds: 'Rule of thirds alone, same constraints, same cameras', chance: 'Chance',
    episodeHead: '| Held-out episode | Studio | Scorer frozen at | FrameSeeker: top 5% | Liu et al.: top 5% | Thirds: top 5% | FrameSeeker: top 3 |',
    total: 'Total',
    medians: (f: string, l: string, t: string) => `The baselines were computed with each frozen commit's own code, on the same cameras. Median percentile per episode, in the table's order: FrameSeeker ${f}%, Liu et al. ${l}%, thirds ${t}%.`,
  },
  zh: {
    open: '（', close: '）', sep: '，',
    summaryHead: (n: number, k: number) => `| 导演机位进入前 5% | 全部留出集（${n} 集） | 最近一次留出（${k} 集，新系列、新工作室） |`,
    fs: '**FrameSeeker 的评分器**', shots: ' 个镜头',
    liu: 'Liu 等 2010 的构图分数，相同约束、相同机位', thirds: '仅三分法，相同约束、相同机位', chance: '随机',
    episodeHead: '| 留出集 | 工作室 | 评分器冻结于 | FrameSeeker：前 5% | Liu 等：前 5% | 三分法：前 5% | FrameSeeker：前 3 |',
    total: '合计',
    medians: (f: string, l: string, t: string) => `基线都用各自冻结 commit 的代码在相同机位上计算。按表中顺序，各集的百分位中位数：FrameSeeker ${f}%，Liu 等 ${l}%，三分法 ${t}%。`,
  },
  ja: {
    open: '（', close: '）', sep: '、',
    summaryHead: (n: number, k: number) => `| 演出家のカメラが上位 5% に入る | ホールドアウト全体（${n} 話） | 最新のホールドアウト（${k} 話、新しいシリーズとスタジオ） |`,
    fs: '**FrameSeeker のスコアラー**', shots: ' ショット',
    liu: 'Liu ら 2010 の構図スコア、同じ制約、同じカメラ', thirds: '三分割法のみ、同じ制約、同じカメラ', chance: '偶然',
    episodeHead: '| ホールドアウトの話 | スタジオ | スコアラーの凍結コミット | FrameSeeker：上位 5% | Liu ら：上位 5% | 三分割法：上位 5% | FrameSeeker：上位 3 |',
    total: '合計',
    medians: (f: string, l: string, t: string) => `ベースラインは、それぞれの凍結コミット自身のコードで、同じカメラについて計算した。話ごとのパーセンタイル中央値は、表の順に：FrameSeeker ${f}%、Liu ら ${l}%、三分割法 ${t}%。`,
  },
} satisfies Record<Lang, unknown>;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** the generated blocks of one language, by marker name */
export function generated(lang: Lang, data: HeldOut = heldOut()): Record<string, string> {
  const t = T[lang], eps = data.episodes;
  // the latest run: the episodes scored at the last frozen commit
  const latest = eps.filter((e) => e.commit === eps[eps.length - 1].commit);
  const frac = (k: number, n: number, unit = '') => `${k} / ${n}${unit}${t.open}${Math.round((100 * k) / n)}%${t.close}`;
  const of = (set: Episode[], key: keyof Episode['top5'], unit = '') => frac(sum(set.map((e) => e.top5[key])), sum(set.map((e) => e.shots)), unit);
  const summary = [
    t.summaryHead(eps.length, latest.length),
    '|---|---|---|',
    `| ${t.fs} | **${of(eps, 'frameseeker', t.shots)}** | **${of(latest, 'frameseeker')}** |`,
    `| ${t.liu} | ${of(eps, 'liu')} | ${of(latest, 'liu')} |`,
    `| ${t.thirds} | ${of(eps, 'thirds')} | ${of(latest, 'thirds')} |`,
    `| ${t.chance} | 5% | 5% |`,
  ];
  const n = sum(eps.map((e) => e.shots));
  const episodes = [
    t.episodeHead,
    '|---|---|---|---|---|---|---|',
    ...eps.map((e) => `| ${e.title[lang]} | ${e.studio[lang]} | \`${e.commit}\` | ${e.top5.frameseeker} / ${e.shots} | ${e.top5.liu} / ${e.shots} | ${e.top5.thirds} / ${e.shots} | ${e.top3} / ${e.shots} |`),
    `| **${t.total}** | | | **${of(eps, 'frameseeker')}** | **${of(eps, 'liu')}** | **${of(eps, 'thirds')}** | ${sum(eps.map((e) => e.top3))} / ${n} |`,
  ];
  const med = (key: keyof Episode['median']) => eps.map((e) => e.median[key]).join(' / ');
  return {
    'heldout-summary': summary.join('\n'),
    'heldout-episodes': episodes.join('\n'),
    'heldout-medians': t.medians(med('frameseeker'), med('liu'), med('thirds')),
  };
}

const MARK = /<!-- gen:([\w-]+) -->\n[\s\S]*?\n<!-- \/gen -->/g;

/** the report with its generated blocks rewritten from the data; throws on a marker no block answers to */
export function regenerate(text: string, lang: Lang, data: HeldOut = heldOut()): string {
  const blocks = generated(lang, data);
  const seen = new Set<string>();
  const out = text.replace(MARK, (_, name: string) => {
    if (!(name in blocks)) throw new Error(`${REPORTS[lang]}: no generated block named "${name}"`);
    seen.add(name);
    return `<!-- gen:${name} -->\n${blocks[name]}\n<!-- /gen -->`;
  });
  const missing = Object.keys(blocks).filter((b) => !seen.has(b));
  if (missing.length) throw new Error(`${REPORTS[lang]}: no marker for ${missing.join(', ')}`);
  return out;
}

// ---------------------------------------------------------------- parity between the languages

export interface Block { kind: 'heading' | 'table' | 'list' | 'code' | 'math' | 'html' | 'para'; line: number; text: string }

/** the report as blocks: runs of lines between blank lines, with fenced code and display math kept whole */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  // the generator's markers are not content: they read as blank lines
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((l) => (/^<!--.*-->$/.test(l.trim()) ? '' : l));
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].trim()) { i++; continue; }
    const start = i, first = lines[i].trim();
    const fence = first.startsWith('```') ? '```' : first.startsWith('$$') ? '$$' : null;
    if (fence) {
      // a one-line $$ … $$ closes itself
      if (!(fence === '$$' && first.length > 2 && first.endsWith('$$'))) { i++; while (i < lines.length && !lines[i].trim().startsWith(fence)) i++; }
      i++;
      out.push({ kind: fence === '$$' ? 'math' : 'code', line: start + 1, text: lines.slice(start, i).join('\n') });
      continue;
    }
    while (i < lines.length && lines[i].trim() && !/^\s*(```|\$\$)/.test(lines[i])) i++;
    const body = lines.slice(start, i).join('\n');
    const kind = /^#{1,6} /.test(first) ? 'heading' : first.startsWith('|') ? 'table' : /^([-*] |\d+\. )/.test(first) ? 'list'
      : /^<(?!!--)/.test(first) ? 'html' : 'para';
    out.push({ kind, line: start + 1, text: body });
  }
  return out;
}

/** what must be the same in every language for one block: its shape, and the numbers in it */
function signature(b: Block): { shape: string; numbers: string[] } {
  const text = b.text;
  const numbers = (text.match(/\d+(?:\.\d+)?/g) ?? []).sort();
  const shape = (() => {
    switch (b.kind) {
      case 'heading': return text.match(/^#+/)![0];
      case 'table': { const rows = text.split('\n'); return `table ${rows.length}x${rows[0].split('|').length - 2}`; }
      case 'list': return `list of ${text.split('\n').filter((l) => /^\s*([-*] |\d+\. )/.test(l)).length}`;
      case 'math': return `math ${text.replace(/\s+/g, ' ')}`;
      case 'code': return `code of ${text.split('\n').length} lines`;
      default: return [b.kind, ...[...text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1])].join(' ');
    }
  })();
  return { shape, numbers };
}

// Each language spells some small numbers out ("ten episodes", 两个, 二つ) and names or numbers its months, so the
// integers up to twelve need not appear the same number of times: there, one language's may be a part of the
// other's (5 against 6 still fails). Every other number must appear exactly as often.
const small = (n: string) => /^\d+$/.test(n) && +n <= 12;
function without(a: string[], b: string[]): string[] { const rest = [...b]; return a.filter((x) => { const i = rest.indexOf(x); if (i < 0) return true; rest.splice(i, 1); return false; }); }
function sameNumbers(a: string[], b: string[]): boolean {
  const onlyA = without(a, b), onlyB = without(b, a);
  return [...onlyA, ...onlyB].every(small) && (onlyA.length === 0 || onlyB.length === 0);
}

/** where the reports differ from the English one, as readable lines; empty when they agree */
export function parity(texts: Record<Lang, string>): string[] {
  const problems: string[] = [];
  const en = blocks(texts.en);
  for (const lang of LANGS.filter((l) => l !== 'en')) {
    const other = blocks(texts[lang]);
    let inStep = true;
    for (let i = 0; i < Math.min(en.length, other.length) && inStep; i++) {
      const a = signature(en[i]), b = signature(other[i]);
      const where = `${REPORTS.en}:${en[i].line} and ${REPORTS[lang]}:${other[i].line}`;
      if (a.shape !== b.shape) problems.push(`${where}: ${a.shape} against ${b.shape}`);
      else if (!sameNumbers(a.numbers, b.numbers)) problems.push(`${where}: numbers differ, ${without(a.numbers, b.numbers).join(' ') || 'none'} only in en, ${without(b.numbers, a.numbers).join(' ') || 'none'} only in ${lang}`);
      // once the kinds disagree the blocks are out of step and everything after would be noise
      inStep = en[i].kind === other[i].kind;
    }
    if (inStep && en.length !== other.length) problems.push(`${REPORTS[lang]} has ${other.length} blocks, ${REPORTS.en} has ${en.length}`);
  }
  return problems;
}

/** the three reports, with \n line ends */
export const readReports = () => Object.fromEntries(LANGS.map((l) => [l, readFileSync(resolve(REPORTS[l]), 'utf8').replace(/\r\n/g, '\n')])) as Record<Lang, string>;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const texts = readReports();
  let stale = 0;
  for (const lang of LANGS) {
    const next = regenerate(texts[lang], lang);
    if (next === texts[lang]) continue;
    stale++;
    if (check) { console.error(`${REPORTS[lang]}: generated tables are out of date (run npm run docs)`); continue; }
    // the files keep the line endings they have
    const crlf = readFileSync(resolve(REPORTS[lang]), 'utf8').includes('\r\n');
    writeFileSync(resolve(REPORTS[lang]), crlf ? next.replace(/\n/g, '\r\n') : next);
    texts[lang] = next;
    console.log(`${REPORTS[lang]}: tables rewritten`);
  }
  const problems = parity(texts);
  for (const p of problems) console.error(p);
  if (problems.length || (check && stale)) process.exit(1);
  console.log(`reports agree: ${blocks(texts.en).length} blocks in ${LANGS.length} languages`);
}
