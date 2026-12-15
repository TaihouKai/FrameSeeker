import { describe, expect, it } from 'vitest';
import { LANGS, blocks, generated, heldOut, parity, readReports, regenerate } from '../scripts/docs.ts';

// The research report is written in three languages. These keep them one report (scripts/docs.ts).
describe('docs: the research report in three languages', () => {
  const texts = readReports();

  it('DC1 the result tables are the ones generated from docs/data/heldout.json', () => {
    for (const lang of LANGS) expect(regenerate(texts[lang], lang) === texts[lang], `${lang}: run npm run docs`).toBe(true);
  });

  it('DC2 the three reports have the same structure and the same numbers in every block', () => {
    expect(parity(texts)).toEqual([]);
  });

  it('DC3 a number changed in one language only is found', () => {
    const para = blocks(texts.zh).find((b) => b.kind === 'para' && /\b98%/.test(b.text))!;
    const changed = { ...texts, zh: texts.zh.replace(para.text, para.text.replace('98%', '97%')) };
    expect(parity(changed).join('\n')).toMatch(/numbers differ, 98 only in en, 97 only in zh/);
  });

  it('DC4 a paragraph missing from one language is found', () => {
    const para = blocks(texts.ja).filter((b) => b.kind === 'para')[20];
    expect(parity({ ...texts, ja: texts.ja.replace(para.text, '') }).length).toBeGreaterThan(0);
  });

  it('DC5 the totals follow from the episodes', () => {
    const data = heldOut();
    data.episodes[0].top5.frameseeker += 1;
    const shots = data.episodes.reduce((n, e) => n + e.shots, 0), top = data.episodes.reduce((n, e) => n + e.top5.frameseeker, 0);
    expect(generated('en', data)['heldout-summary']).toContain(`**${top} / ${shots} shots (${Math.round((100 * top) / shots)}%)**`);
  });

  it('DC6 the counts in the tables are the counts of the per-shot results', () => {
    for (const e of heldOut().episodes) {
      expect(e.results.length, e.id).toBe(e.shots);
      for (const k of ['frameseeker', 'liu', 'thirds'] as const) {
        // the first four episodes' per-shot results by Liu et al.'s score were not kept, only their counts
        if (e.results.some((s) => s[k] === null)) continue;
        expect(e.results.filter((s) => s[k]! >= 95).length, `${e.id} ${k}`).toBe(e.top5[k]);
      }
    }
  });
});
