// The reading page (GitHub Pages): the three research reports as one HTML page with a language switch.
// The Markdown files stay the source; this is a build product, written to site/ and never committed.
//   node scripts/site.ts     → site/index.html, the figures, KaTeX's styles and fonts, Mermaid
// What the page adds to the Markdown: a language switch that keeps the reader's place, a table of contents that
// follows the reading, and the held-out results as a chart (from docs/data/heldout.json).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import MarkdownIt from 'markdown-it';
import katex from '@vscode/markdown-it-katex';
import { build } from 'esbuild';
import { LANGS, REPORTS, heldOut, readReports, type Lang } from './docs.ts';

const REPO = 'https://github.com/TaihouKai/FrameSeeker';
const OUT = resolve('site');
const HTML_LANG: Record<Lang, string> = { en: 'en', zh: 'zh-Hans', ja: 'ja' };
const NAME: Record<Lang, string> = { en: 'English', zh: '中文', ja: '日本語' };

/** the words of the page itself (not of the report), by language */
const UI: Record<Lang, Record<string, string>> = {
  en: {
    shotsTitle: 'Every held-out shot', shotsNote: 'One dot a shot: the percentile of the director\'s camera among the random valid cameras. The shaded band is the top 5%, counted at the right; the scale is stretched above 90%, where most shots are.',
    objective: 'Scored by', kind: 'Shots', kind_all: 'All', kind_emotion: 'Emotion', kind_scale: 'Scale', kind_action: 'Action', top5zone: 'top 5%',
    notKept: 'per-shot results were not kept for this episode',
    contents: 'Contents', source: 'Source on GitHub', top5: 'In the top 5%', median: 'Median percentile', all: 'All episodes', chance: 'chance',
    chartTitle: 'Where the director\'s camera ranks, by held-out episode', metric: 'Measure',
    top5Note: 'Share of an episode\'s shots whose director\'s camera is in the top 5% of the candidates.',
    medianNote: 'Median percentile of the director\'s camera among the candidates.',
    fs: 'FrameSeeker', liu: 'Liu et al. 2010', thirds: 'Rule of thirds', shots: 'shots',
  },
  zh: {
    shotsTitle: '每一个留出镜头', shotsNote: '一个点是一个镜头：导演机位在随机有效机位中的百分位。阴影带是前 5%，右侧是其中的镜头数；90% 以上的刻度被拉宽了，因为大多数镜头在那里。',
    objective: '评分方式', kind: '镜头', kind_all: '全部', kind_emotion: '情绪', kind_scale: '尺度', kind_action: '动作', top5zone: '前 5%',
    notKept: '这一集没有保存逐镜头结果',
    contents: '目录', source: 'GitHub 上的源码', top5: '进入前 5%', median: '百分位中位数', all: '全部各集', chance: '随机',
    chartTitle: '导演机位的排名，按留出集', metric: '指标',
    top5Note: '一集的镜头中，导演机位排进候选机位前 5% 的比例。',
    medianNote: '导演机位在候选机位中的百分位中位数。',
    fs: 'FrameSeeker', liu: 'Liu 等 2010', thirds: '三分法', shots: '个镜头',
  },
  ja: {
    shotsTitle: 'ホールドアウトの全ショット', shotsNote: '点ひとつがショットひとつ：有効なランダムカメラのなかでの演出家のカメラのパーセンタイル。網かけの帯が上位 5% で、右の数はそこに入ったショット数。ほとんどのショットが集まる 90% より上は目盛りを広げてある。',
    objective: 'スコア', kind: 'ショット', kind_all: 'すべて', kind_emotion: '感情', kind_scale: 'スケール', kind_action: 'アクション', top5zone: '上位 5%',
    notKept: 'この話のショットごとの結果は残っていない',
    contents: '目次', source: 'GitHub のソース', top5: '上位 5% に入る', median: 'パーセンタイル中央値', all: '全話', chance: '偶然',
    chartTitle: '演出家のカメラの順位（ホールドアウトの話ごと）', metric: '指標',
    top5Note: '各話のショットのうち、演出家のカメラが候補の上位 5% に入った割合。',
    medianNote: '候補のなかでの演出家のカメラのパーセンタイルの中央値。',
    fs: 'FrameSeeker', liu: 'Liu ら 2010', thirds: '三分割法', shots: 'ショット',
  },
};

/** GitHub's heading anchors, which the reports' own links use */
const slug = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu, '').replace(/ /g, '-');

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function render(lang: Lang, source: string): string {
  const md = new MarkdownIt({ html: true }).use((katex as any).default ?? katex);

  // headings carry their anchor in data-id; the page gives the language on show the ids (two languages may share one)
  md.renderer.rules.heading_open = (tokens, i, options, _env, self) => {
    tokens[i].attrSet('data-id', slug(tokens[i + 1].content));
    return self.renderToken(tokens, i, options);
  };
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, i, options, env, self) =>
    tokens[i].info.trim() === 'mermaid' ? `<pre class="mermaid">${esc(tokens[i].content)}</pre>\n` : fence(tokens, i, options, env, self);
  md.renderer.rules.table_open = () => '<div class="table"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';
  md.renderer.rules.image = (tokens, i) => {
    const src = tokens[i].attrGet('src')!, alt = esc(tokens[i].content);
    return `<a class="figure" href="${src}"><img src="${src}" alt="${alt}" loading="lazy"></a>`;
  };
  // links: the other languages are this page; other files of the repository are on GitHub
  md.renderer.rules.link_open = (tokens, i, options, _env, self) => {
    const href = String(tokens[i].attrGet('href'));
    const other = LANGS.find((l) => posix.basename(REPORTS[l]) === href);
    if (other) { tokens[i].attrSet('href', `?lang=${other}`); tokens[i].attrSet('data-lang', other); }
    else if (!/^(#|[a-z]+:)/i.test(href)) tokens[i].attrSet('href', `${REPO}/blob/main/${posix.normalize(posix.join('docs', href))}`);
    return self.renderToken(tokens, i, options);
  };

  // the chart goes under the table it draws
  const withChart = source.replace(/(<!-- gen:heldout-episodes -->[\s\S]*?<!-- \/gen -->)/, '$1\n\n<div class="chart" data-chart="heldout"></div>\n\n<div class="chart" data-chart="shots"></div>\n');
  if (withChart === source) throw new Error(`${REPORTS[lang]}: no held-out table to put the chart under`);
  // the scorer to try, at the end of the section that defines it
  const withDemo = withChart.replace(/^### 3\.3 /m, '<div class="chart demo" data-demo></div>\n\n$&');
  if (withDemo === withChart) throw new Error(`${REPORTS[lang]}: no §3.3 to put the scorer before`);
  return md.render(withDemo);
}

const texts = readReports();
const title = (lang: Lang) => texts[lang].match(/^# (.+)$/m)![1];
const articles = LANGS.map((lang) => `<article lang="${HTML_LANG[lang]}" data-lang="${lang}"${lang === 'en' ? '' : ' hidden'}>\n${render(lang, texts[lang])}</article>`).join('\n');

const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title('en'))}</title>
<meta name="description" content="FrameSeeker: a deterministic camera search for story panels, with composition rules measured on films. Technical report in English, Chinese and Japanese.">
<link rel="stylesheet" href="katex/katex.min.css">
<style>
${readFileSync(resolve('scripts/site/page.css'), 'utf8')}
</style>
</head>
<body>
<header class="bar">
  <a class="brand" href="${REPO}">FrameSeeker</a>
  <nav class="langs" aria-label="Language">
    ${LANGS.map((l) => `<a href="?lang=${l}" data-lang="${l}" lang="${HTML_LANG[l]}"${l === 'en' ? ' aria-current="true"' : ''}>${NAME[l]}</a>`).join('\n    ')}
  </nav>
  <a class="source" href="${REPO}" data-ui="source">${UI.en.source}</a>
</header>
<div class="layout">
<nav class="toc" aria-label="Contents"><details open><summary data-ui="contents">${UI.en.contents}</summary><ol></ol></details></nav>
<main>
${articles}
</main>
</div>
<div class="tip" role="status" hidden></div>
<script type="application/json" id="data">${JSON.stringify({ ui: UI, titles: Object.fromEntries(LANGS.map((l) => [l, title(l)])), heldout: heldOut() }).replace(/</g, '\\u003c')}</script>
<script>
${readFileSync(resolve('scripts/site/page.js'), 'utf8')}
</script>
<script src="demo.js" defer></script>
</body>
</html>
`;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(resolve(OUT, 'index.html'), page);
writeFileSync(resolve(OUT, '.nojekyll'), '');
// the figures the reports show, at the paths they use
const figures = new Set(LANGS.flatMap((l) => [...texts[l].matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1])));
for (const f of figures) { mkdirSync(resolve(OUT, posix.dirname(f)), { recursive: true }); cpSync(resolve('docs', f), resolve(OUT, f)); }
mkdirSync(resolve(OUT, 'katex'));
cpSync(resolve('node_modules/katex/dist/katex.min.css'), resolve(OUT, 'katex/katex.min.css'));
cpSync(resolve('node_modules/katex/dist/fonts'), resolve(OUT, 'katex/fonts'), { recursive: true, filter: (f) => !/\.(ttf|woff)$/.test(f) });
cpSync(resolve('node_modules/mermaid/dist/mermaid.min.js'), resolve(OUT, 'mermaid.min.js'));
// the scorer for the page: src/camera and src/scene as they are. The language-model client in src/scene is never
// called there, nor is the PNG writer: the Node functions they import are replaced by ones that do
// nothing (a new one imported under src/ fails this build until it is named here).
const NO_NODE = `export const homedir = () => '', join = () => '', existsSync = () => false, readFileSync = () => '', deflateSync = () => new Uint8Array(), inflateSync = () => new Uint8Array();`;
const demo = await build({
  entryPoints: [resolve('scripts/site/demo.ts')], outfile: resolve(OUT, 'demo.js'), bundle: true, format: 'iife', minify: true, target: 'es2022', metafile: true,
  plugins: [{ name: 'no-node', setup(b) {
    b.onResolve({ filter: /^node:/ }, (a) => ({ path: a.path, namespace: 'no-node' }));
    b.onLoad({ filter: /.*/, namespace: 'no-node' }, () => ({ contents: NO_NODE, loader: 'js' }));
  } }],
});
console.log(`site/demo.js: ${(Object.values(demo.metafile.outputs)[0].bytes / 1024).toFixed(0)} KB`);
console.log(`site/index.html: ${(page.length / 1024).toFixed(0)} KB, ${figures.size} figures`);
