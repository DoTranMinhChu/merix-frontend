// Chép từ broker_intelligence `frontend/test/editor-tools.test.ts` (`750b1eb`); ca thêm ở cuối là của MERIX.
import { describe, expect, it } from 'vitest';
import { findAll, replaceAll, replaceOne } from './find';

describe('find and replace', () => {
    const source = 'a = close\nb = close\nc = open';

    it('finds every match', () => {
        expect(findAll(source, 'close', {})).toHaveLength(2);
    });

    it('reports where each one is', () => {
        expect(findAll(source, 'close', {})[0]).toEqual({ start: 4, end: 9 });
    });

    it('ignores case when asked', () => {
        expect(findAll(source, 'CLOSE', { caseSensitive: false })).toHaveLength(2);
        expect(findAll(source, 'CLOSE', { caseSensitive: true })).toHaveLength(0);
    });

    it('matches whole words when asked', () => {
        expect(findAll('closeEnough = 1', 'close', { wholeWord: true })).toHaveLength(0);
        expect(findAll('closeEnough = 1', 'close', {})).toHaveLength(1);
    });

    it('finds nothing for an empty needle', () => {
        expect(findAll(source, '', {})).toEqual([]);
    });

    it('replaces one, leaving the rest', () => {
        expect(replaceOne(source, { start: 4, end: 9 }, 'open')).toBe(
            'a = open\nb = close\nc = open',
        );
    });

    it('replaces all of them', () => {
        expect(replaceAll(source, 'close', 'high', {})).toBe('a = high\nb = high\nc = open');
    });

    it('replaces nothing when there is nothing to replace', () => {
        expect(replaceAll(source, 'zzz', 'x', {})).toBe(source);
    });

    it('does not re-match what it just wrote', () => {
        // Replacing `a` with `aa` must terminate.
        expect(replaceAll('a a', 'a', 'aa', {})).toBe('aa aa');
    });

    it('keeps offsets when lower-casing would lengthen a character', () => {
        expect(replaceAll('// İ\nclose', 'CLOSE', 'open', {})).toBe('// İ\nopen');
    });
});
