import { describe, expect, it } from 'vitest';
import type { Drawing } from '@merix/chart';
import { sessionTime } from '@merix/market';
import { rebaseDrawings, toSegments } from './rebase';

const style = {
    color: '#60A5FA',
    lineWidth: 1.5,
    lineStyle: 'solid',
    opacity: 1,
    fill: true,
    fontSize: 12,
} as const;

function line(id: string, ...anchors: [string, number][]): Drawing {
    return {
        id,
        kind: 'trendline',
        anchors: anchors.map(([date, price]) => ({ time: sessionTime(date), price })),
        style,
        locked: false,
        visible: true,
    };
}

const prices = (d: Drawing) => d.anchors.map((a) => a.price);

describe('rebaseDrawings', () => {
    it('multiplies anchors inside a segment only', () => {
        const segments = toSegments([{ from: '2026-01-05', to: '2026-01-09', factor: 0.95 }]);
        const [a, b] = rebaseDrawings(
            [
                line('d-1', ['2026-01-05', 100], ['2026-01-09', 200]),
                line('d-2', ['2026-01-12', 100], ['2027-03-01', 200]),
            ],
            segments,
        );
        expect(prices(a!)).toEqual([95, 190]);
        expect(prices(b!)).toEqual([100, 200]);
    });

    it('weekend inside a segment counts', () => {
        const segments = toSegments([{ from: '2026-01-02', to: '2026-01-05', factor: 0.5 }]);
        const [a] = rebaseDrawings([line('d-1', ['2026-01-03', 10], ['2026-01-06', 10])], segments);
        expect(prices(a!)).toEqual([5, 10]);
    });

    it('a weekend follows the Friday before it, between two segments and after the last', () => {
        // Hai lần chia: phiên trước 12/01 nhân 0,5, phiên 12/01–16/01 nhân 0,8. Thứ Bảy, Chủ Nhật
        // không có phiên, giá hiệu lực là của thứ Sáu trước đó.
        const segments = toSegments([
            { from: '2026-01-05', to: '2026-01-09', factor: 0.5 },
            { from: '2026-01-12', to: '2026-01-16', factor: 0.8 },
        ]);
        const [a] = rebaseDrawings(
            [
                line(
                    'd-1',
                    ['2026-01-10', 10],
                    ['2026-01-11', 10],
                    ['2026-01-17', 10],
                    ['2026-01-19', 10],
                ),
            ],
            segments,
        );
        // Thứ Hai 19/01 sau đoạn cuối là phiên không đổi giá.
        expect(prices(a!)).toEqual([5, 5, 8, 10]);
    });

    it('an unchanged session between two segments keeps its price, as the backend series does', () => {
        // Như test của `adjustment_segments`: phiên thứ Sáu 09/01 có f ≈ 1 nên cắt đoạn và không
        // nằm trong đoạn nào; giá của nó trong chuỗi backend coi như không đổi.
        const segments = toSegments([
            { from: '2026-01-05', to: '2026-01-08', factor: 0.5 },
            { from: '2026-01-12', to: '2026-01-16', factor: 0.8 },
        ]);
        const [a] = rebaseDrawings(
            [line('d-1', ['2026-01-09', 10], ['2026-01-10', 10], ['2026-01-08', 10])],
            segments,
        );
        // Thứ Bảy 10/01 theo thứ Sáu 09/01; thứ Năm 08/01 trong đoạn đầu.
        expect(prices(a!)).toEqual([10, 10, 5]);
    });

    it('pattern bars follow the first anchor', () => {
        const segments = toSegments([{ from: '2026-01-05', to: '2026-01-09', factor: 0.5 }]);
        const pattern: Drawing = {
            ...line('d-1', ['2026-01-05', 10], ['2026-01-12', 20]),
            kind: 'barsPattern',
            pattern: [{ open: 10, high: 12, low: 8, close: 11 }],
        };
        const [a] = rebaseDrawings([pattern], segments);
        expect(prices(a!)).toEqual([5, 20]);
        expect(a!.pattern).toEqual([{ open: 5, high: 6, low: 4, close: 5.5 }]);
    });

    it('levels are untouched', () => {
        const segments = toSegments([{ from: '2026-01-05', to: '2026-01-09', factor: 0.5 }]);
        const fib: Drawing = {
            ...line('d-1', ['2026-01-05', 10], ['2026-01-06', 20]),
            kind: 'fib',
            text: 'giữ',
            groupId: 'g-1',
            levels: [{ ratio: 0.618, visible: true }],
        };
        const [a] = rebaseDrawings([fib], segments);
        expect(a).toEqual({
            ...fib,
            anchors: fib.anchors.map((x) => ({ ...x, price: x.price / 2 })),
        });
    });

    it('overlapping segments multiply', () => {
        const segments = toSegments([
            { from: '2026-01-01', to: '2026-01-09', factor: 0.5 },
            { from: '2026-01-05', to: '2026-01-20', factor: 0.5 },
        ]);
        const [a] = rebaseDrawings([line('d-1', ['2026-01-06', 8], ['2026-01-15', 8])], segments);
        expect(prices(a!)).toEqual([2, 4]);
    });

    it('a broken factor or date is refused', () => {
        expect(() => toSegments([{ from: '2026-01-01', to: '2026-01-09', factor: 0 }])).toThrow();
        expect(() => toSegments([{ from: 'x', to: '2026-01-09', factor: 1 }])).toThrow();
    });
});
