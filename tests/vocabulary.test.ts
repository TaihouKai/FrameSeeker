import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { conveyVocabulary, DEVICES, KINDS, label, STORYBOARD_PROMPT, type Convey } from '../src/intent/index.ts';
import { involved, partOf, readConvey } from '../src/intent/types.ts';
import type { Scene } from '../src/scene/index.ts';

const scene = JSON.parse(readFileSync('scenes/classroom-talk.json', 'utf8')) as Scene;

describe('the intent vocabulary: each kind written once', () => {
  it('VO1 every kind has its devices, each with a source; the LLM is shown every kind', () => {
    for (const k of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
      expect(DEVICES[k].length, k).toBeGreaterThan(0);
      for (const d of DEVICES[k]) expect(d.source.length, d.name).toBeGreaterThan(3);
      expect(conveyVocabulary()).toContain(`{"what":"${k}"`);
    }
    expect(STORYBOARD_PROMPT(2)).toContain(conveyVocabulary());
  });

  it('VO2 an answer is read by its kind\'s arguments: ids the scene has, a body part, "gaze"; only its own fields kept', () => {
    expect(readConvey({ what: 'face', who: 'a', extra: 1 }, scene)).toEqual({ what: 'face', who: 'a' });
    expect(readConvey({ what: 'face', who: 'nobody' }, scene)).toBeNull();
    expect(readConvey({ what: 'dutch', who: 'a' }, scene)).toBeNull();
    expect(readConvey({ what: 'sees', who: 'a', target: 'gaze' }, scene)).toEqual({ what: 'sees', who: 'a', target: 'gaze' });
    expect(readConvey({ what: 'power', who: 'a', over: null }, scene)).toEqual({ what: 'power', who: 'a' });
    expect(readConvey({ what: 'detail', who: 'a', part: 'elbow' }, scene)).toBeNull();
    expect(readConvey({ what: 'together', who: [] }, scene)).toBeNull();
  });

  it('VO3 labels, what a thing needs in frame and the part of an insert come from the arguments', () => {
    const d: Convey = { what: 'detail', who: 'a', part: 'right_foot' };
    expect(label(d)).toBe('detail(a, right_foot)');
    expect(involved(d)).toEqual(['a']);
    expect(partOf(d)).toBe('right_foot');
    const s: Convey = { what: 'sees', who: 'a', target: 'gaze' };
    expect(label(s)).toBe('sees(a, gaze)');
    expect(involved(s)).toEqual(['a']);
    expect(involved({ what: 'together', who: ['a', 'b'] })).toEqual(['a', 'b']);
    expect(label({ what: 'power', who: 'a' })).toBe('power(a)');
  });
});
