/**
 * Chín chỉ báo có sẵn ở đầu thư viện: hình nhỏ của mỗi cái vẽ từ giá FPT bốn tháng gần nhất. Chạy ở
 * máy chủ, bằng chính công thức mà biểu đồ dùng, nên hình ở đây và đường trên biểu đồ là một.
 */
import { compile, run, type CompiledProgram, type RunOutcome } from '@merix/formula';
import { cachedApiGet } from '@core/api/cache';
import { SSR_BUDGET_MS } from '@core/api/client';
import type { ChartBarDto, ChartBars } from '@core/api/types';
import { builtinById, type BuiltinId } from '../../terminal/indicators/registry';
import type { Category } from '../../library/types';

export const PREVIEW_SYMBOL = 'FPT';
/** Bốn tháng. */
const SHOWN = 84;
/** Đủ dài để EMA 26 ở phiên đầu của hình đã ổn định. */
const LOADED = 250;
const HOUR = 3_600_000;

interface Tile {
    readonly id:
        'ma' | 'ema' | 'donchian' | 'bbands' | 'atr' | 'rsi' | 'macd' | 'stochastic' | 'volume';
    readonly category: Category;
    /** Phần sau `#indicator=`: id chỉ báo dựng sẵn, `:<độ dài>` khi khác mặc định, cách nhau dấu phẩy. */
    readonly link: string;
    /** Thiếu là công thức của chính chỉ báo trong `link`. */
    readonly source?: string;
    /** Khoảng cố định của khung dưới; thiếu thì vừa với dữ liệu. */
    readonly range?: readonly [number, number];
}

const cross = (when: string, shape: string) =>
    `plotShape(${when}(fast, slow), shape = "${shape}", location = "atPrice", price = fast)`;

export const TILES: readonly Tile[] = [
    {
        id: 'ma',
        category: 'TREND',
        link: 'sma:20,sma:50',
        source: 'indicator("MA", overlay = true)\nplot(sma(close, 20))\nplot(sma(close, 50))\n',
    },
    {
        id: 'ema',
        category: 'TREND',
        link: 'ema:12,ema:26',
        source:
            'indicator("EMA", overlay = true)\nfast = ema(close, 12)\nslow = ema(close, 26)\n' +
            `plot(fast)\nplot(slow)\n${cross('crossover', 'circle')}\n${cross('crossunder', 'diamond')}\n`,
    },
    { id: 'donchian', category: 'TREND', link: 'donchian' },
    { id: 'bbands', category: 'VOLATILITY', link: 'bbands' },
    { id: 'atr', category: 'VOLATILITY', link: 'atr' },
    { id: 'rsi', category: 'MOMENTUM', link: 'rsi', range: [0, 100] },
    { id: 'macd', category: 'MOMENTUM', link: 'macd' },
    { id: 'stochastic', category: 'MOMENTUM', link: 'stochastic', range: [0, 100] },
    {
        id: 'volume',
        category: 'VOLUME',
        link: 'volumeMa',
        source:
            'indicator("Volume", overlay = false)\n' +
            'plot(volume / ref(sma(volume, 20), 1), style = "columns")\nhline(1)\nhline(2)\n',
    },
];

/** Một nét của hình; kiểu nét ở `library.css`, lớp `pv-<kind>`. */
export interface Stroke {
    readonly kind: 'price' | 'one' | 'two' | 'band' | 'bars' | 'level' | 'up' | 'down' | 'hole';
    readonly d: string;
}

export const VIEW = { width: SHOWN * 10, height: 400 } as const;

type Values = readonly (number | null)[];
const x = (i: number) => i * 10 + 5;

function line(values: Values, y: (v: number) => number): string {
    let d = '';
    let pen = 'M';
    values.forEach((v, i) => {
        if (v !== null) d += `${pen}${x(i)} ${y(v)}`;
        pen = v === null ? 'M' : 'L';
    });
    return d;
}

function scale(values: readonly number[], top: number, bottom: number) {
    const low = Math.min(...values);
    const span = Math.max(...values) - low || 1;
    return (v: number) => Math.round(bottom - ((v - low) / span) * (bottom - top));
}

/** Các nét của một hình; `close` và mọi chuỗi trong `out` cùng độ dài. */
export function draw(
    close: readonly number[],
    out: RunOutcome,
    overlay: boolean,
    range?: readonly [number, number],
): Stroke[] {
    const from = Math.max(0, close.length - SHOWN);
    const cut = (values: Values) => values.slice(from);
    const lines = out.plots.filter((p) => p.kind === 'line').map((p) => cut(p.values));
    const bars = out.plots.filter((p) => p.kind !== 'line').map((p) => cut(p.values));
    const fills = out.fills.map((f) => ({ lower: cut(f.lower), upper: cut(f.upper) }));
    // Mức giữa (RSI 50) kẻ chấm trên biểu đồ; hình nhỏ chỉ giữ hai mức phải nhớ.
    const levels = out.levels.filter((l) => l.style.lineStyle !== 'dotted').map((l) => l.level);
    const own = [...lines, ...bars].flat().filter((v) => v !== null);

    const price = cut(close) as number[];
    const y = scale(overlay ? [...price, ...own] : price, 8, overlay ? 392 : 170);
    const under = overlay
        ? y
        : scale(range ?? [...own, ...levels, ...(bars.length > 0 ? [0] : [])], 208, 392);

    const strokes: Stroke[] = [];
    for (const { lower, upper } of fills) {
        // Dải bắt đầu ở phiên đầu tiên có đủ hai mép, và không đứt sau đó.
        const start = upper.findIndex((v, i) => v !== null && lower[i] !== null);
        if (start < 0) continue;
        const edge = (values: Values) =>
            values.slice(start).map((v, i) => `${x(start + i)} ${under(v!)}`);
        strokes.push({
            kind: 'band',
            d: `M${edge(upper).join('L')}L${edge(lower).reverse().join('L')}Z`,
        });
    }
    for (const level of levels)
        strokes.push({ kind: 'level', d: `M0 ${under(level)}H${VIEW.width}` });
    for (const values of bars) {
        const zero = under(0);
        const d = values.map((v, i) => (v === null ? '' : `M${x(i)} ${zero}V${under(v)}`)).join('');
        strokes.push({ kind: 'bars', d });
    }
    strokes.push({ kind: 'price', d: line(price, y) });
    lines.forEach((values, i) => {
        // Ba đường là hai mép và đường giữa: đường giữa kẻ đứt.
        const dashed = i === 1;
        strokes.push({ kind: dashed ? 'two' : 'one', d: line(values, under) });
    });
    for (const { shape, points } of out.shapes)
        for (const { index, price: at } of points)
            if (index >= from && at !== null) {
                // Nét dài 0 với đầu tròn: chấm luôn tròn dù hình bị kéo giãn. Chấm rỗng là hai nét.
                const d = `M${x(index - from)} ${y(at)}h0`;
                if (shape === 'circle') strokes.push({ kind: 'up', d });
                else strokes.push({ kind: 'down', d }, { kind: 'hole', d });
            }
    return strokes;
}

export const tileSource = (tile: Tile): string =>
    tile.source ?? builtinById(tile.link as BuiltinId)!.source!;

const programs = new Map<string, { program: CompiledProgram; overlay: boolean }>();
function programOf(tile: Tile) {
    const known = programs.get(tile.id);
    if (known) return known;
    const { program, declaration } = compile(tileSource(tile));
    if (!program) throw new Error(`the formula of ${tile.id} does not compile`);
    const made = { program, overlay: declaration?.overlay ?? true };
    programs.set(tile.id, made);
    return made;
}

export function drawAll(bars: readonly ChartBarDto[]): Map<string, Stroke[]> {
    const column = (key: 'open' | 'high' | 'low' | 'close') => bars.map((bar) => bar[key]);
    const columns = {
        open: column('open'),
        high: column('high'),
        low: column('low'),
        close: column('close'),
        volume: bars.map((bar) => bar.volume ?? 0),
    };
    return new Map(
        TILES.map((tile) => {
            const { program, overlay } = programOf(tile);
            return [
                tile.id,
                draw(columns.close, run(program, { bars: columns }), overlay, tile.range),
            ];
        }),
    );
}

let last: { bars: readonly ChartBarDto[]; pictures: Map<string, Stroke[]> } | undefined;

/** Hình của từng chỉ báo; rỗng khi chưa lấy được giá, ô vẫn có tên và liên kết. */
export async function previews(clientIp: string): Promise<Map<string, Stroke[]>> {
    const res = await cachedApiGet<ChartBars | null>(
        `/api/v1/chart/${PREVIEW_SYMBOL}/bars?limit=${LOADED}`,
        { timeoutMs: SSR_BUDGET_MS.optional, clientIp, ttlMs: HOUR },
    );
    const bars = res.kind === 'ok' ? res.data?.bars : null;
    if (!Array.isArray(bars) || bars.length < 2) return new Map();
    if (last?.bars !== bars) last = { bars, pictures: drawAll(bars) };
    return last.pictures;
}
