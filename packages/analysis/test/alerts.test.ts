import { describe, expect, it } from 'vitest';
import type { Bar } from '@merix/chart';
import { aggregateBars, sessionDate, sessionTime } from '@merix/market';
import { BarSeriesStore } from '../../chart/src/data/series-store.js';
import { createProjection } from '../../chart/src/drawings/projection.js';
import { PriceScale } from '../../chart/src/scales/price-scale.js';
import { TimeScale } from '../../chart/src/scales/time-scale.js';
import {
    alertGeometry,
    conditionFiredAt,
    firedAt,
    lineLevels,
    type AlertCondition,
    type LineGeometry,
} from '../src/index.js';

const DAY = 86_400_000;

type Anchors = LineGeometry['anchors'];

function barAt(time: number, close = 50): Bar {
    return { time, open: close, high: close + 1, low: close - 1, close, volume: 1, isClosed: true };
}

const daysOf = (count: number): Bar[] =>
    Array.from({ length: count }, (_v, index) => barAt(index * DAY));

/** Các ngày làm việc từ `from` tới `to`, bỏ kỳ nghỉ Tết 16–20/02/2026. */
function sessions2026(from: string, to: string): Bar[] {
    const bars: Bar[] = [];
    for (let time = Date.parse(from); time <= Date.parse(to); time += DAY) {
        const date = new Date(time).toISOString().slice(0, 10);
        const weekend = [0, 6].includes(new Date(time).getUTCDay());
        if (!weekend && (date < '2026-02-16' || date > '2026-02-20'))
            bars.push(barAt(sessionTime(date)));
    }
    return bars;
}

const sloped = (anchors: Anchors, log = false): LineGeometry => ({ anchors, flat: false, log });

const on = (date: string, price: number) => ({ time: sessionTime(date), price });

/** Giá của đường tại từng nến, đọc từ điểm ảnh mà biểu đồ thật vẽ ra. */
function drawnLevels(anchors: Anchors, bars: readonly Bar[], log: boolean): number[] {
    const store = new BarSeriesStore();
    store.setData(bars);
    const timeScale = new TimeScale();
    timeScale.setWidth(1_000);
    timeScale.setVisibleLogicalRange({ from: 0, to: bars.length });
    const priceScale = new PriceScale();
    priceScale.setHeight(500);
    priceScale.setManualRange(10, 200);
    if (log) priceScale.setMode('logarithmic');
    const rect = { x: 30, y: 20, width: 1_000, height: 500 };
    const chart = createProjection({ store, timeScale, priceScale, rect });

    const [from, to] = anchors.map(({ time, price }) => ({
        x: chart.timeToX(time),
        y: chart.priceToY(price),
    })) as [{ x: number; y: number }, { x: number; y: number }];
    return bars.map(({ time }) => {
        const share = (chart.timeToX(time) - from.x) / (to.x - from.x);
        return chart.yToPrice(from.y + share * (to.y - from.y));
    });
}

function expectAsDrawn(geometry: LineGeometry, bars: readonly Bar[], firstBar: number): void {
    const levels = lineLevels(geometry, bars);
    const drawn = drawnLevels(geometry.anchors, bars, geometry.log);
    expect(levels).toHaveLength(bars.length);
    levels.forEach((level, index) => {
        if (index < firstBar) expect(level, `bar ${index}`).toBeNull();
        else expect(level, `bar ${index}`).toBeCloseTo(drawn[index]!, 6);
    });
}

describe('lineLevels', () => {
    const anchors = [
        { time: 0, price: 100 },
        { time: 10 * DAY, price: 200 },
    ];

    it('reads the price along the line', () => {
        expect(lineLevels(sloped(anchors), daysOf(11))[5]).toBe(150);
    });

    it('extends the line past its last anchor', () => {
        expect(lineLevels(sloped(anchors), daysOf(21))[20]).toBe(300);
    });

    it('gives nothing for a line with one anchor or none', () => {
        expect(lineLevels(sloped([anchors[0]!]), daysOf(2))).toEqual([null, null]);
        expect(lineLevels(sloped([]), daysOf(2))).toEqual([null, null]);
        expect(lineLevels({ anchors: [], flat: true, log: false }, daysOf(2))).toEqual([
            null,
            null,
        ]);
    });

    it('gives nothing for two anchors at the same moment', () => {
        const vertical = sloped([anchors[0]!, { time: 0, price: 200 }]);
        expect(lineLevels(vertical, daysOf(2))).toEqual([null, null]);
    });

    it('a flat line has one level everywhere, wherever it was anchored', () => {
        const flat = { anchors: [{ time: 50 * DAY, price: 42.05 }], flat: true, log: true };
        expect(lineLevels(flat, daysOf(3))).toEqual([42.05, 42.05, 42.05]);
    });

    it('a sloped line after Tet sits where the chart draws it', () => {
        const bars = sessions2026('2026-02-02', '2026-03-13');
        const line = sloped([on('2026-02-10', 50), on('2026-02-13', 53)]);
        const after = bars.findIndex((bar) => bar.time === sessionTime('2026-02-23'));

        // Phiên liền sau 13/02 là 23/02: thêm một bước, không phải mười ngày lịch.
        expect(lineLevels(line, bars)[after]).toBeCloseTo(54, 9);
        expectAsDrawn(line, bars, 6);
    });

    it('anchors off the bars sit where the chart puts them', () => {
        const bars = sessions2026('2026-02-02', '2026-03-13');
        // Giữa kỳ nghỉ, ở khoảng trống bên phải nến cuối, và trước nến đầu.
        expectAsDrawn(sloped([on('2026-02-18', 50), on('2026-03-01', 60)]), bars, 10);
        expectAsDrawn(sloped([on('2026-02-10', 50), on('2026-04-20', 60)]), bars, 6);
        expectAsDrawn(sloped([on('2025-12-01', 50), on('2026-02-11', 60)]), bars, 0);
    });

    it('a line on a log scale is straight in log space', () => {
        const levels = lineLevels(
            sloped(
                [
                    { time: 0, price: 20 },
                    { time: 2 * DAY, price: 80 },
                ],
                true,
            ),
            daysOf(4),
        );
        [20, 40, 80, 160].forEach((price, index) => expect(levels[index]).toBeCloseTo(price, 9));

        const bars = sessions2026('2026-02-02', '2026-03-13');
        expectAsDrawn(sloped([on('2026-02-04', 40), on('2026-02-25', 60)], true), bars, 2);
    });

    it('a price without a logarithm gives nothing, not NaN', () => {
        const levels = lineLevels(sloped([{ time: 0, price: 0 }, anchors[1]!], true), daysOf(3));
        expect(levels).toEqual([null, null, null]);
    });

    it.each(['1W', '1M', '3D'])(
        'on grouped %s bars the line sits where the chart draws it',
        (tf) => {
            const bars = aggregateBars(sessions2026('2025-06-02', '2026-04-15'), tf);
            // Điểm neo đặt trên nến ngày rơi vào giữa một nến gộp; điểm sau nằm trong nến gộp cuối.
            const anchorsInside = [on('2025-09-04', 50), on('2026-04-15', 60)];
            const firstBar = bars.findIndex((bar) => bar.time >= anchorsInside[0]!.time);
            expectAsDrawn(sloped(anchorsInside), bars, firstBar);
        },
    );
});

describe('alertGeometry', () => {
    const forward = [
        { time: 0, price: 100 },
        { time: DAY, price: 110 },
    ];
    const backward = [...forward].reverse();

    it('a sloped line, as drawn', () => {
        for (const kind of ['trendline', 'ray', 'extended', 'infoLine', 'trendAngle'])
            expect(alertGeometry({ kind, anchors: forward }, true), kind).toEqual({
                anchors: forward,
                flat: false,
                log: true,
            });
    });

    it('a horizontal line, as a flat one', () => {
        const anchors = [{ time: 5, price: 42 }];
        const geometry = alertGeometry({ kind: 'horizontal', anchors }, false)!;
        expect(geometry).toEqual({ anchors, flat: true, log: false });
        expect(lineLevels(geometry, daysOf(3))).toEqual([42, 42, 42]);
    });

    it('a horizontal ray has no level before it begins', () => {
        const ray = (time: number, log = false) =>
            alertGeometry({ kind: 'horizontalRay', anchors: [{ time, price: 42.05 }] }, log)!;
        for (const log of [false, true]) {
            expect(lineLevels(ray(DAY, log), daysOf(4))).toEqual([null, 42.05, 42.05, 42.05]);
            // Đặt ở khoảng trống bên phải: chưa có mức cho tới phiên nó bắt đầu.
            expect(lineLevels(ray(3.5 * DAY, log), daysOf(3))).toEqual([null, null, null]);
            expect(lineLevels(ray(3.5 * DAY, log), daysOf(5))).toEqual([
                null,
                null,
                null,
                null,
                42.05,
            ]);
        }
        // Giá được điều chỉnh theo phiên của từng điểm neo: cùng phiên thì tia vẫn nằm ngang.
        const { anchors } = ray(sessionTime('2026-02-13'));
        expect(new Set(anchors.map(({ time }) => sessionDate(time)))).toEqual(
            new Set(['2026-02-13']),
        );
    });

    it('anchors placed freely are sent in whole milliseconds', () => {
        const free = [
            { time: 1787491440211.8503, price: 50.86555559623296 },
            { time: 1794204720282.4673, price: 50.9 },
        ];
        for (const kind of ['trendline', 'horizontal', 'horizontalRay'])
            for (const { time } of alertGeometry({ kind, anchors: free }, false)!.anchors)
                expect(Number.isInteger(time), kind).toBe(true);
    });

    it('numbers that can never fire are refused', () => {
        const bad = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
        for (const kind of ['horizontal', 'horizontalRay', 'trendline', 'ray', 'extended'])
            for (const value of bad)
                for (const broken of [
                    { time: value, price: 100 },
                    { time: 0, price: value },
                ]) {
                    const first = { kind, anchors: [broken, forward[1]!] };
                    expect(alertGeometry(first, false), `${kind} ${value}`).toBeNull();
                    if (kind.startsWith('horizontal')) continue;
                    const second = { kind, anchors: [forward[0]!, broken] };
                    expect(alertGeometry(second, false), `${kind} ${value}`).toBeNull();
                }
        for (const kind of ['horizontal', 'horizontalRay'])
            for (const price of [0, -5])
                expect(alertGeometry({ kind, anchors: [{ time: 0, price }] }, false)).toBeNull();
    });

    it('not a shape, a vertical line or a drawing that lost its anchors', () => {
        expect(alertGeometry({ kind: 'rectangle', anchors: forward }, false)).toBeNull();
        expect(alertGeometry({ kind: 'vertical', anchors: [forward[0]!] }, false)).toBeNull();
        expect(alertGeometry({ kind: 'trendline', anchors: [forward[0]!] }, false)).toBeNull();
        expect(alertGeometry({ kind: 'horizontal', anchors: [] }, false)).toBeNull();
        const upright = [forward[0]!, { time: 0, price: 110 }];
        expect(alertGeometry({ kind: 'trendline', anchors: upright }, false)).toBeNull();
    });

    it('a line drawn from right to left cannot be watched', () => {
        // Tia đi về quá khứ: không phiên nào sau này chạm được nó.
        expect(alertGeometry({ kind: 'ray', anchors: backward }, false)).toBeNull();
        expect(lineLevels(sloped(backward), daysOf(3))).toEqual([null, null, null]);
    });

    it('a trend line is the same line whichever end was drawn first', () => {
        for (const kind of ['trendline', 'extended', 'infoLine', 'trendAngle'])
            expect(alertGeometry({ kind, anchors: backward }, false)?.anchors, kind).toEqual(
                forward,
            );
    });

    it('a line through zero has no place on a log scale', () => {
        const anchors = [{ time: 0, price: -1 }, forward[1]!];
        expect(alertGeometry({ kind: 'trendline', anchors }, true)).toBeNull();
        expect(alertGeometry({ kind: 'trendline', anchors }, false)).not.toBeNull();
    });
});

/** Các phiên báo khi mức đứng yên ở 100, cảnh báo đặt ở phiên `armed`. */
function fired(
    closes: readonly (number | null)[],
    condition: AlertCondition,
    armed = 0,
    after = armed,
): readonly number[] {
    return firedAt(
        closes,
        closes.map(() => 100),
        condition,
        after,
        armed,
    );
}

/** Dãy số giả ngẫu nhiên lặp lại được, trong [0, 1). */
function randomFrom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

describe('firedAt', () => {
    it('crossing goes either way, touching included', () => {
        expect(fired([90, 100], 'CROSS')).toEqual([1]);
        expect(fired([110, 99], 'CROSS')).toEqual([1]);
        expect(fired([101, 105], 'CROSS')).toEqual([]);
    });

    it('crossing up and down each go one way', () => {
        expect(fired([90, 110], 'CROSS_UP')).toEqual([1]);
        expect(fired([110, 90], 'CROSS_UP')).toEqual([]);
        expect(fired([110, 90], 'CROSS_DOWN')).toEqual([1]);
        expect(fired([90, 110], 'CROSS_DOWN')).toEqual([]);
    });

    it('follows a level that moves', () => {
        expect(firedAt([99, 106], [100, 105], 'CROSS_UP', 0, 0)).toEqual([1]);
        expect(firedAt([99, 110], [100, 115], 'CROSS_UP', 0, 0)).toEqual([]);
        // Giá đứng yên, đường đi xuống qua nó.
        expect(firedAt([99, 99], [100, 98], 'CROSS_UP', 0, 0)).toEqual([1]);
    });

    it('touching counts as crossing once', () => {
        expect(fired([90, 100, 110], 'CROSS')).toEqual([1]);
        expect(fired([90, 100, 100, 110], 'CROSS')).toEqual([1]);
        expect(fired([110, 100, 90], 'CROSS_DOWN')).toEqual([1]);
        // Lần chạm đã xét ở lượt trước cũng không được báo lại.
        expect(fired([90, 100, 110], 'CROSS', 0, 1)).toEqual([]);
    });

    it('turning back at the level is not a second crossing, coming again is', () => {
        expect(fired([90, 100, 90], 'CROSS')).toEqual([1]);
        expect(fired([90, 100, 90], 'CROSS_DOWN')).toEqual([]);
        expect(fired([90, 100, 90, 110], 'CROSS_UP')).toEqual([1, 3]);
    });

    it('starting exactly on the level still fires when the price leaves it', () => {
        expect(fired([100, 105], 'CROSS_UP')).toEqual([1]);
        expect(fired([100, 105], 'CROSS_DOWN')).toEqual([]);
        // Trước đó giá ở phía nào cũng vậy: với người đặt, giá đi từ mức ra.
        for (const earlier of [90, 110]) {
            expect(fired([earlier, 100, 105], 'CROSS_UP', 1)).toEqual([2]);
            expect(fired([earlier, 100, 95], 'CROSS_DOWN', 1)).toEqual([2]);
        }
    });

    it('staying on the level it was set on fires nothing until the price leaves', () => {
        for (const earlier of [90, 110]) {
            const closes = [earlier, 100, 100, 100, 105, 106];
            expect(fired(closes, 'CROSS', 1)).toEqual([4]);
            expect(fired(closes, 'CROSS_UP', 1)).toEqual([4]);
            expect(fired(closes, 'CROSS_DOWN', 1)).toEqual([]);
            // Các phiên đứng yên đã được xét ở những lượt trước.
            expect(fired(closes, 'CROSS_UP', 1, 3)).toEqual([4]);
        }
    });

    it('nothing up to the session it was set on can fire', () => {
        expect(fired([90, 110, 90, 95], 'CROSS', 2, 0)).toEqual([]);
        expect(fired([90, 110, 120], 'ABOVE', 1, 0)).toEqual([2]);
    });

    it('set before the bars sent, the first bar is its first session', () => {
        // Cắt: phiên đầu chỉ cho biết giá đang ở phía nào.
        expect(fired([110, 90], 'CROSS', -1)).toEqual([1]);
        expect(fired([100, 105], 'CROSS_UP', -1)).toEqual([1]);
        // Trên, dưới: đang đúng từ phiên đầu, và phiên ấy đã xét thì không báo lại.
        expect(fired([110, 111], 'ABOVE', -1)).toEqual([0]);
        expect(fired([110, 111, 112], 'ABOVE', -1, 1)).toEqual([]);
        expect(fired([110, 90, 112], 'ABOVE', -1, 1)).toEqual([2]);
    });

    it('above fires when it starts to hold, not every day', () => {
        expect(fired([90, 101, 102, 100, 103], 'ABOVE')).toEqual([1, 4]);
        expect(fired([110, 99, 98], 'BELOW')).toEqual([1]);
        expect(fired([100, 100], 'BELOW')).toEqual([]);
    });

    it('above already true fires on the first session', () => {
        expect(fired([110, 111, 112], 'ABOVE')).toEqual([1]);
        expect(fired([110, 111, 112], 'ABOVE', 0, 1)).toEqual([]);
        expect(fired([90, 89], 'BELOW')).toEqual([1]);
        // Phiên đầu là khoảng trống thì phiên đầu tiên có số thay cho nó.
        expect(fired([110, null, 112, 113], 'ABOVE')).toEqual([2]);
        expect(fired([110, null, 112, 113], 'ABOVE', 0, 1)).toEqual([2]);
    });

    it('a crossing needs a session before it, even right after it was set', () => {
        expect(fired([110], 'CROSS', -1)).toEqual([]);
        expect(fired([], 'ABOVE', -1)).toEqual([]);
    });

    it('every session after the last checked one is judged', () => {
        const closes = [90, 110, 90, 110, 100, 100, 90, 90, 101];
        expect(fired(closes, 'CROSS')).toEqual([1, 2, 3, 4, 8]);
        expect(fired(closes, 'CROSS', 0, 2)).toEqual([3, 4, 8]);
    });

    it('sessions judged one by one or all at once fire the same', () => {
        const random = randomFrom(20_261_230);
        const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
        let total = 0;
        for (let round = 0; round < 2_000; round += 1) {
            const length = 1 + Math.floor(random() * 14);
            const value = Array.from({ length }, () => pick([99, 100, 100, 101, null]));
            const level = Array.from({ length }, () => pick([100, 100, 100, 101, null]));
            const armed = Math.floor(random() * (length + 1)) - 1;
            const all = (condition: AlertCondition) =>
                firedAt(value, level, condition, armed, armed);
            const about = JSON.stringify({ value, level, armed });

            for (const condition of [
                'CROSS',
                'CROSS_UP',
                'CROSS_DOWN',
                'ABOVE',
                'BELOW',
            ] as const) {
                const oneByOne: number[] = [];
                for (let last = armed + 1; last < length; last += 1) {
                    const known = [value.slice(0, last + 1), level.slice(0, last + 1)] as const;
                    oneByOne.push(...firedAt(...known, condition, last - 1, armed));
                }
                expect(oneByOne, `${condition} ${about}`).toEqual(all(condition));
                total += oneByOne.length;
            }
            const eitherWay = [...all('CROSS_UP'), ...all('CROSS_DOWN')].sort((a, b) => a - b);
            expect(all('CROSS'), about).toEqual(eitherWay);
        }
        expect(total).toBeGreaterThan(5_000);
    });

    it('a gap in the indicator fires nothing', () => {
        const levels = [100, null, 100, null, 100];
        expect(firedAt([110, 110, 110, 110, 110], levels, 'ABOVE', 2, 0)).toEqual([]);
        expect(firedAt([110, 90, 110, 90, 110], levels, 'CROSS', 0, 0)).toEqual([]);
        expect(firedAt([110, 110], [null, null], 'ABOVE', 0, 0)).toEqual([]);
        expect(firedAt([110, Number.NaN], [100, 100], 'BELOW', 0, 0)).toEqual([]);
        // Giá đi qua mức trong khoảng trống: so với phiên gần nhất có số.
        expect(firedAt([90, 90, 110], levels.slice(0, 3), 'CROSS_UP', 0, 0)).toEqual([2]);
        // Phiên đặt không có số: phía của giá lấy từ phiên có số gần nhất trước nó.
        expect(firedAt([90, 90, 110], levels.slice(0, 3), 'CROSS_UP', 1, 1)).toEqual([2]);
    });

    it('rounding noise is not a move', () => {
        // Đường trung bình của một giá đứng yên lệch giá đó ở chữ số thứ 15.
        const level = [47.05, 47.050000000000004, 47.05, 47.04999999999999];
        const still = level.map(() => 47.05);
        expect(firedAt(still, level, 'CROSS', 0, 0)).toEqual([]);
        expect(firedAt(still, level, 'ABOVE', 0, 0)).toEqual([]);
        // Bước giá nhỏ nhất vẫn là một bước.
        expect(firedAt([47.05, 47.06], [47.05, 47.05], 'CROSS_UP', 0, 0)).toEqual([1]);
    });

    it('values and levels of different lengths are refused', () => {
        expect(() => firedAt([1, 2], [1], 'CROSS', 0, 0)).toThrow(RangeError);
    });
});

describe('conditionFiredAt', () => {
    it('fires when the condition starts to hold, not while it goes on', () => {
        expect(conditionFiredAt([false, true, true, false, true], 0, 0)).toEqual([1, 4]);
        expect(conditionFiredAt([false, false], 0, 0)).toEqual([]);
    });

    it('already true fires on the first session after it was set, then only when it starts again', () => {
        expect(conditionFiredAt([true, true, true, false, true], 0, 0)).toEqual([1, 4]);
        expect(conditionFiredAt([true, true, true, false, true], 1, 0)).toEqual([4]);
        // Đúng ở phiên đặt nhưng hết đúng ngay phiên sau, như một lần cắt: không báo.
        expect(conditionFiredAt([true, false, false], 0, 0)).toEqual([]);
        expect(conditionFiredAt([true, true], -1, -1)).toEqual([0]);
        expect(conditionFiredAt([], -1, -1)).toEqual([]);
    });

    it('answers like the price alert that asks the same question', () => {
        const closes = [110, 111, 112, 113, 99, 105];
        const filter = closes.map((close) => close > 100);
        expect(conditionFiredAt(filter, 0, 0)).toEqual([1, 5]);
        expect(fired(closes, 'ABOVE')).toEqual([1, 5]);
    });

    it('judges only the sessions after the last checked one', () => {
        expect(conditionFiredAt([false, true, false, true], 1, 0)).toEqual([3]);
        expect(conditionFiredAt([false, true], 1, 0)).toEqual([]);
        expect(conditionFiredAt([false, true, true], 0, 1)).toEqual([2]);
    });
});
