/**
 * Dựa trên broker_intelligence `frontend/test/drawing-name.test.ts` (`750b1eb`); đã sửa: danh sách
 * kind lấy từ `DRAWING_KINDS` của engine, catalog terminal thay catalog BI, `drawingLabel` không
 * nhận mã (giá MERIX luôn hai chữ số lẻ), thêm ca `tool.forecast`.
 */
import { describe, expect, it } from 'vitest';
import { DRAWING_KINDS, type Drawing } from '@merix/chart';
import { terminalT, vi, type TerminalKey } from '../i18n';
import { en } from '../i18n/en';
import { drawingName } from './names';
import { drawingLabel } from './label';

const kinds = DRAWING_KINDS;

describe('the name a drawing goes by', () => {
    it('is a word, never a key, for every kind in every language', () => {
        expect(kinds.length).toBeGreaterThan(40);
        for (const locale of ['en', 'vi'] as const) {
            for (const kind of kinds) {
                const name = drawingName(kind, locale);
                expect(name, `${locale} ${kind}`).not.toMatch(/^(drawing|tool)\./);
            }
        }
    });

    it('keeps the names drawings already had', () => {
        expect(drawingName('fib', 'en')).toBe('Fib retracement');
        expect(drawingName('note', 'en')).toBe('Note');
        expect(drawingName('note', 'vi')).toBe('Ghi chú');
    });

    it('calls the target tool a price target, never a forecast', () => {
        expect(vi['tool.forecast']).toBe('Mục tiêu giá');
        expect(en['tool.forecast']).toBe('Price target');
        expect(drawingName('forecast', 'vi')).toBe('Mục tiêu giá');
        expect(drawingName('forecast', 'en')).toBe('Price target');
    });
});

/** A drawing as the store would hold it, with only what a label reads. */
function drawing(kind: Drawing['kind'], prices: number[], extra: Partial<Drawing> = {}): Drawing {
    return {
        id: 'd1',
        kind,
        anchors: prices.map((price, index) => ({
            time: 1_700_000_000_000 + index * 60_000,
            price,
        })),
        style: {
            color: '#fff',
            lineWidth: 1,
            lineStyle: 'solid',
            opacity: 1,
            fill: false,
            fontSize: 12,
        },
        locked: false,
        visible: true,
        ...extra,
    };
}

describe("the drawing tools' names", () => {
    it('are told apart in every language: no two tools share one (WP-16)', () => {
        // "Ghi chú" once named both the Note and the Text note, so a reader could
        // not tell which of the two menu items they were about to pick.
        for (const locale of ['en', 'vi'] as const) {
            const t = terminalT(locale);
            const names = new Map<string, string>();
            for (const kind of kinds) {
                const key = `tool.${kind}`;
                if (!(key in vi)) continue;
                const name = t(key as TerminalKey);
                expect(names.get(name), `${locale}: tool.${kind} and tool.${names.get(name)}`).toBe(
                    undefined,
                );
                names.set(name, kind);
            }
        }
    });
});

describe('what the object tree calls a drawing (K-87)', () => {
    it('says what a line runs between, at two decimals', () => {
        expect(drawingLabel(drawing('trendline', [1292.78, 1310.2]), 'en')).toBe(
            'Trend line · 1,292.78 → 1,310.20',
        );
        expect(drawingLabel(drawing('trendline', [1292.78, 1310.2]), 'vi')).toBe(
            'Đường xu hướng · 1.292,78 → 1.310,20',
        );
    });

    it('rounds a point placed by hand to two decimals (WP-16)', () => {
        // A finger's point lands between ticks: "86.46456831" is not a price anyone set.
        expect(drawingLabel(drawing('path', [86.46456831, 86.4645123]), 'en')).toBe(
            'Path · 86.46 → 86.46',
        );
    });

    it('gives a fib its range, by its own name', () => {
        expect(drawingLabel(drawing('fib', [1200, 1300]), 'en')).toBe(
            'Fib retracement · 1,200.00 → 1,300.00',
        );
    });

    it('gives a one-point level its price, and a vertical line only its name', () => {
        expect(drawingLabel(drawing('horizontal', [1250.5]), 'en')).toBe(
            'Horizontal line · 1,250.50',
        );
        expect(drawingLabel(drawing('vertical', [1250.5]), 'en')).toBe('Vertical line');
    });

    it('calls a note by what it says, and an empty one by its kind', () => {
        expect(drawingLabel(drawing('text', [1250], { text: 'Breakout' }), 'en')).toBe('Breakout');
        expect(drawingLabel(drawing('text', [1250]), 'en')).toBe('Text note');
    });

    it("puts the analyst's own name first of all", () => {
        expect(drawingLabel(drawing('trendline', [1, 2], { name: 'Support' }), 'en')).toBe(
            'Support',
        );
    });

    it('is never a key, in either language', () => {
        for (const locale of ['en', 'vi'] as const) {
            expect(drawingLabel(drawing('fib', [1, 2]), locale)).not.toMatch(/(tool|drawing)\./);
        }
    });
});
