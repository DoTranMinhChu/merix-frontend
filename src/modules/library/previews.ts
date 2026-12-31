/**
 * Chín chỉ báo có sẵn ở đầu thư viện: hình nhỏ của mỗi cái vẽ từ giá bốn tháng gần nhất của một mã. Chạy ở
 * máy chủ, bằng chính công thức mà biểu đồ dùng, nên hình ở đây và đường trên biểu đồ là một.
 */
import { compile, run, type CompiledProgram, type RunOutcome } from '@merix/formula';
import { apiGet, SSR_BUDGET_MS } from '@core/api/client';
import type { MarketBoard } from '@core/api/marketBoard';
import type { ChartBarDto, ChartBars } from '@core/api/types';
import { builtinById, type BuiltinId } from '../../terminal/indicators/registry';
import type { Category } from '../../library/types';

/** Bốn tháng. */
const SHOWN = 84;
/** Đủ dài để EMA 26 ở phiên đầu của hình đã ổn định. */
const LOADED = 250;
const HOUR = 3_600_000;
/** Số mã giữ hình; người xem gõ mã nào cũng được. */
const KEPT = 100;

/** Mã của các hình khi người xem chưa chọn: khối lượng lớn nhất phiên gần nhất. */
export const busiest = (board: MarketBoard | null): string =>
    board?.items.reduce<MarketBoard['items'][number] | null>(
        (top, item) => ((item.volume ?? 0) > (top?.volume ?? 0) ? item : top),
        null,
    )?.symbol ?? 'FPT';

interface Tile {
    readonly id:
        'ma' | 'ema' | 'donchian' | 'bbands' | 'atr' | 'rsi' | 'macd' | 'stochastic' | 'volume';
    /** Phần sau `#indicator=`: id chỉ báo dựng sẵn, `:<độ dài>` khi khác mặc định, cách nhau dấu phẩy. */
    readonly link: string;
    /** Tên khác mà người dùng gõ khi tìm, đã bỏ dấu; tên và nhóm trên ô thì không cần nhắc lại. */
    readonly also: string;
    /** Thiếu là công thức của chính chỉ báo trong `link`. */
    readonly source?: string;
    /** Khoảng cố định của khung dưới; thiếu thì vừa với dữ liệu. */
    readonly range?: readonly [number, number];
}

export const TILES: readonly Tile[] = [
    {
        id: 'ma',
        link: 'sma:20,sma:50',
        also: 'sma sma20 sma50 ma20 ma50 duong trung binh dong simple moving average',
        source: 'indicator("MA", overlay = true)\nplot(sma(close, 20))\nplot(sma(close, 50))\n',
    },
    {
        id: 'ema',
        link: 'ema:12,ema:26',
        also: 'ema12 ema26 duong trung binh ham mu exponential moving average',
        source: 'indicator("EMA", overlay = true)\nplot(ema(close, 12))\nplot(ema(close, 26))\n',
    },
    { id: 'donchian', link: 'donchian', also: 'donchian channels' },
    { id: 'bbands', link: 'bbands', also: 'bb bollinger bands' },
    { id: 'atr', link: 'atr', also: 'bien do thuc trung binh average true range' },
    {
        id: 'rsi',
        link: 'rsi',
        also: 'chi so suc manh tuong doi relative strength index',
        range: [0, 100],
    },
    { id: 'macd', link: 'macd', also: 'moving average convergence divergence' },
    { id: 'stochastic', link: 'stochastic', also: 'dao dong oscillator', range: [0, 100] },
    {
        id: 'volume',
        link: 'volumeMa',
        also: 'volume ma khoi luong giao dich',
        // Cột khối lượng có sẵn ở khung khối lượng của biểu đồ; `volumeMa` chỉ là đường.
        source:
            'indicator("Volume", overlay = false)\n' +
            'plot(volume, style = "columns")\nplot(sma(volume, 20))\n',
    },
];

/** Nhóm lấy từ trình duyệt chỉ báo của biểu đồ, để một chỉ báo có một tên nhóm ở cả hai nơi. */
export const tileCategory = (tile: Tile): Category =>
    builtinById(tile.link.split(/[:,]/)[0]!)!.category.toUpperCase() as Category;

/** Một nét của hình; kiểu nét ở `library.css`, lớp `pv-<kind>`. */
export interface Stroke {
    readonly kind: 'price' | 'one' | 'two' | 'band' | 'bars' | 'level';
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

type Pictures = Map<string, Stroke[]>;
const kept = new Map<string, { at: number; pictures: Pictures }>();

/**
 * Hình của từng chỉ báo trên một mã; `null` là không có mã này hay nó chưa đủ giá. Lần này không lấy được
 * giá thì giữ hình trước; chưa có lần nào thì rỗng.
 */
export async function previews(symbol: string, clientIp: string): Promise<Pictures | null> {
    const known = kept.get(symbol);
    if (known && Date.now() - known.at < HOUR) return known.pictures;
    const res = await apiGet<ChartBars | null>(
        `/api/v1/chart/${encodeURIComponent(symbol)}/bars?limit=${LOADED}`,
        SSR_BUDGET_MS.optional,
        clientIp,
    );
    if (res.kind === 'error' && res.status === 404) return null;
    const bars = res.kind === 'ok' ? res.data?.bars : null;
    if (!Array.isArray(bars)) return known?.pictures ?? new Map();
    if (bars.length < 2) return null;
    const pictures = drawAll(bars);
    kept.delete(symbol);
    if (kept.size >= KEPT) kept.delete(kept.keys().next().value!);
    kept.set(symbol, { at: Date.now(), pictures });
    return pictures;
}
