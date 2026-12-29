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

    it('matches without overlapping, left to right', () => {
        expect(findAll('aaaa', 'aa', {})).toEqual([
            { start: 0, end: 2 },
            { start: 2, end: 4 },
        ]);
        expect(replaceAll('aaab', 'aa', '', {})).toBe('ab');
        expect(replaceAll('// ----\nx = 1', '--', '=', {})).toBe('// ==\nx = 1');
    });

    it('takes the replacement literally', () => {
        expect(replaceAll('a a', 'a', '$& $1 $$', {})).toBe('$& $1 $$ $& $1 $$');
    });

    it('treats Vietnamese letters, digits and marks as part of a word', () => {
        for (const source of ['trị', 'trị'.normalize('NFD'), 'đtr', 'tr²']) {
            expect(findAll(source, 'tr', { wholeWord: true }), source).toEqual([]);
        }
        expect(findAll('😀tr 𝐀', 'tr', { wholeWord: true })).toEqual([{ start: 2, end: 4 }]);
    });

    it('matches composed against decomposed marks, with offsets in the original text', () => {
        for (const [form, other] of [
            ['NFD', 'NFC'],
            ['NFC', 'NFD'],
        ] as const) {
            const word = 'Giá trị'.normalize(form);
            const source = `// 😀 ${word} nhé\nx = 1`;
            const [match] = findAll(source, 'giá trị'.normalize(other), {});
            expect(source.slice(match!.start, match!.end), form).toBe(word);
        }
        // Bàn phím Windows gõ chữ có mũ liền, dấu thanh rời.
        const mixed = 'Viê\u0323t';
        expect(findAll(mixed, 'Việt', {})).toEqual([{ start: 0, end: mixed.length }]);
    });

    it('never matches the base letter of a marked one', () => {
        expect(findAll('á'.normalize('NFD'), 'a', {})).toEqual([]);
    });
});
