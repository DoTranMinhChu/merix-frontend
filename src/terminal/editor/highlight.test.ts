import { tokenize } from '@merix/formula';
import { describe, expect, it } from 'vitest';
import { highlight } from './highlight';

const joined = (source: string) =>
    highlight(source)
        .map((span) => span.text)
        .join('');

/** Lượt nhanh nhất trong tối đa năm lượt: máy bận làm chậm vài lượt, không làm chậm cả năm. */
function bestOfFive(run: () => void): number {
    let best = Infinity;
    for (let round = 0; round < 5 && best >= 100; round += 1) {
        const start = performance.now();
        run();
        best = Math.min(best, performance.now() - start);
    }
    return best;
}

/** Trần số lỗi của bộ tách từ (task 2); chưa có thì mỗi ký tự lạ phải đọc lại cả mã nguồn. */
const capped = tokenize('?'.repeat(201)).diagnostics.length <= 200;

describe('highlight', () => {
    it('highlight covers every character once', () => {
        for (const source of [
            '',
            'indicator("a // b", overlay = true)\r\n\r\n// note\nx = close[1] + 1_000 /* c */',
            'x = "unterminated\ny = 1.2.3 ? $\nimport a@1.0.0 as b\n/* never closed',
        ]) {
            expect(joined(source)).toBe(source);
        }
    });

    it('colours what the lexer says each piece is', () => {
        expect(highlight('if x > 1 // ok').map((s) => [s.text, s.className])).toEqual([
            ['if', 'tok-keyword'],
            [' ', 'tok-plain'],
            ['x', 'tok-identifier'],
            [' ', 'tok-plain'],
            ['>', 'tok-operator'],
            [' ', 'tok-plain'],
            ['1', 'tok-number'],
            [' ', 'tok-plain'],
            ['// ok', 'tok-comment'],
        ]);
    });

    it('finishes 64 KB of brackets in under 100 ms', () => {
        const source = '('.repeat(65_536);
        let spans = 0;
        expect(bestOfFive(() => (spans = highlight(source).length))).toBeLessThan(100);
        expect(spans).toBe(65_536);
    });

    // Tự bật khi trần lỗi của task 2 được gộp vào.
    it.skipIf(!capped)('finishes 64 KB of junk quickly', () => {
        const source = '?'.repeat(65_536);
        const start = performance.now();
        expect(joined(source)).toBe(source);
        expect(performance.now() - start).toBeLessThan(2000);
    });
});
