import { compile, encodeProgram } from '@merix/formula';
import type { DailyBarsPayload } from '@merix/market';
import chartBars from '../../../../packages/market/test/fixtures/chart-bars.json';
import type { RunProgram } from '../../src/programs';
import type { RunBody } from '../../src/run';

export const CHART_BARS = chartBars as DailyBarsPayload;

/** Một phiên bản đã đăng, đúng dạng `main-service` gửi. */
export function stored(
    id: number,
    source: string,
    over: Partial<Omit<RunProgram, 'id' | 'ir'>> = {},
): RunProgram {
    const { program, diagnostics } = compile(source);
    if (program === null) throw new Error(JSON.stringify(diagnostics));
    return { id, ir: encodeProgram(program.lowered), sealed: false, imports: [], ...over };
}

/** Qua JSON như thật: thứ gì JSON không chở được thì test cũng không thấy. */
export const bodyOf = (over: Partial<RunBody>): RunBody =>
    JSON.parse(
        JSON.stringify({
            root: { programId: 1 },
            programs: [],
            params: {},
            timeframe: '1D',
            bars: CHART_BARS,
            ...over,
        }),
    );

/** `count` phiên bịa, dài hơn mọi mã có thật nếu cần. */
export const longHistory = (count: number): DailyBarsPayload => ({
    unit: 'VND',
    bars: Array.from({ length: count }, (_, i) => {
        const close = 20_000 + 5_000 * Math.sin(i / 37) + (i % 97) * 13.7;
        return {
            date: new Date(Date.UTC(1990, 0, 1 + i)).toISOString().slice(0, 10),
            open: close - 50,
            high: close + 170,
            low: close - 210,
            close,
            volume: 1_000_000 + i,
            ohlcFilled: false,
        };
    }),
});

/** Thân `/scan`, `/alerts`: đầu mục rồi sáu cột của từng mã. Giá API đã lấp thì thành `NaN` như trong DB. */
export function frame(head: object, symbols: Readonly<Record<string, DailyBarsPayload>>): Buffer {
    const blank = Number.NaN;
    const listed = Object.entries(symbols).map(([symbol, { unit, bars }]) => ({
        symbol,
        unit,
        count: bars.length,
    }));
    const json = Buffer.from(JSON.stringify({ programs: [], ...head, symbols: listed }));
    const length = Buffer.alloc(4);
    length.writeUInt32LE(json.length);
    const columns = Object.values(symbols).flatMap(({ bars }) => {
        const price = (field: 'open' | 'high' | 'low') =>
            bars.map((bar) => (bar.ohlcFilled && bar[field] === bar.close ? blank : bar[field]));
        return [
            bars.map((bar) => Date.parse(bar.date) / 86_400_000),
            price('open'),
            price('high'),
            price('low'),
            bars.map((bar) => bar.close),
            bars.map((bar) => bar.volume ?? blank),
        ];
    });
    return Buffer.concat([
        length,
        json,
        ...columns.map((values) => Buffer.from(Float64Array.from(values).buffer)),
    ]);
}
