/**
 * Liên kết chia sẻ `#view=1.<base64url(JSON)>`: bố cục, ô đang chọn, các ô đang hiện và khoảng thời
 * gian; không có hình vẽ. Viết lại quanh `IndicatorInstance` theo ý của broker_intelligence
 * `workspace/share.ts` (`750b1eb`). Ô được đọc lại bằng chính `readSlot` của kho, nên không có bộ
 * kiểm thứ hai để lệch.
 */
import { newInstance, type IndicatorInstance } from '../indicators/instance';
import {
    DEFAULT_WORKSPACE,
    LAYOUTS,
    MAX_COMPARE,
    readSlot,
    SLOTS_PER_LAYOUT,
    SYMBOL_PATTERN,
    WORKSPACE_VERSION,
    type ChartSlot,
    type LayoutId,
    type TerminalWorkspace,
} from './storage';

export const MAX_VIEW_LINK = 8000;
/**
 * Hash dài nhất được giải mã. `encodeView` không vượt `MAX_VIEW_LINK` (8000 ký tự): bốn ô đủ mọi
 * trường mà dài hơn thì bỏ kiểu rồi bỏ ô; chỉ liên kết một ô đã bỏ kiểu không bị kẹp, và 12 chỉ báo
 * chỉ có tham số cũng chưa tới 5000. Gấp bốn cho chắc; dài hơn là liên kết dựng tay.
 */
const MAX_VIEW_HASH = 4 * MAX_VIEW_LINK;
const PREFIX = '#view=1.';

export interface ViewRange {
    readonly from: number;
    readonly to: number;
}

/** Mọi ô mặc định giống nhau ngoài mã. */
const DEFAULT_SLOT = DEFAULT_WORKSPACE.slots[0]!;

/** Id trong liên kết là `${defId}:${vị trí}`: ngắn, và so được với mặc định. */
const byPosition = (list: readonly IndicatorInstance[]) =>
    list.map((each, at) => ({ ...each, id: `${each.defId}:${at}` }));

/** `value` nếu khác mặc định, không thì `undefined` (JSON.stringify bỏ trường). */
const changed = <T>(value: T, fallback: T): T | undefined =>
    JSON.stringify(value) === JSON.stringify(fallback) ? undefined : value;

/** Bản nháp chỉ có trên máy đã viết nó: máy khác mở liên kết sẽ không bao giờ tìm thấy. */
const isDraft = (each: IndicatorInstance) => each.defId.startsWith('custom:');
const shareable = (list: readonly IndicatorInstance[]) => list.filter((each) => !isDraft(each));

function packSlot(slot: ChartSlot, lean: boolean) {
    let indicators: IndicatorInstance[] = byPosition(shareable(slot.indicators));
    if (lean)
        indicators = indicators.map(
            ({ plots: _p, levels: _l, fills: _f, colors: _c, ...rest }) => rest,
        );
    return {
        y: slot.symbol,
        t: changed(slot.timeframe, DEFAULT_SLOT.timeframe),
        k: changed(slot.seriesType, DEFAULT_SLOT.seriesType),
        c: changed(slot.chartType, DEFAULT_SLOT.chartType),
        p: changed(slot.chartTypeParams, DEFAULT_SLOT.chartTypeParams),
        g: changed(slot.realPrices, DEFAULT_SLOT.realPrices),
        sc: changed(slot.scale, DEFAULT_SLOT.scale),
        i: changed(indicators, byPosition(DEFAULT_SLOT.indicators)),
        cm: slot.compare.length > 0 ? slot.compare.map((each) => each.symbol) : undefined,
        // Mã so sánh đang ẩn; liên kết cũ không có trường này thì mọi mã đều hiện.
        ch: slot.compare.some((each) => each.hidden)
            ? slot.compare.filter((each) => each.hidden).map((each) => each.symbol)
            : undefined,
        // Thang trả lại khi gỡ mã so sánh cuối; liên kết cũ không có trường này thì về tuyến tính.
        sb: slot.scaleBeforeCompare ?? undefined,
    };
}

function toBase64Url(text: string): string {
    const bytes = new TextEncoder().encode(text);
    return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

/** Ném khi không phải base64url của một chuỗi UTF-8. */
function fromBase64Url(text: string): string {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** `dropped`: số bản nháp không đi theo, tính trên các ô mà liên kết mang theo. */
export function encodeView(
    ws: TerminalWorkspace,
    range: ViewRange | null,
): { link: string; trimmed: 'styles' | 'charts' | false; dropped: number } {
    const drafts = (slots: readonly ChartSlot[]) =>
        slots.reduce((sum, slot) => sum + slot.indicators.filter(isDraft).length, 0);
    const build = (layout: LayoutId, active: number, slots: readonly ChartSlot[], lean: boolean) =>
        PREFIX +
        toBase64Url(
            JSON.stringify({
                l: layout,
                a: active,
                s: slots.map((slot) => packSlot(slot, lean)),
                r: range ? [range.from, range.to] : undefined,
            }),
        );
    const shown = ws.slots.slice(0, SLOTS_PER_LAYOUT[ws.layout]);
    const dropped = drafts(shown);
    let link = build(ws.layout, ws.activeSlot, shown, false);
    if (link.length <= MAX_VIEW_LINK) return { link, trimmed: false, dropped };
    link = build(ws.layout, ws.activeSlot, shown, true);
    // Bố cục một ô thì giữ riêng ô đang chọn không bỏ thêm biểu đồ nào.
    if (link.length <= MAX_VIEW_LINK || shown.length === 1)
        return { link, trimmed: 'styles', dropped };
    const one = [ws.slots[ws.activeSlot]!];
    return { link: build('single', 0, one, true), trimmed: 'charts', dropped: drafts(one) };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

/** Ô của liên kết; `null` khi không phải ô (thiếu mã hợp lệ). Trường hỏng khác về mặc định. */
function unpackSlot(raw: unknown, mine: ChartSlot): ChartSlot | null {
    if (!isObject(raw) || typeof raw.y !== 'string') return null;
    if (!SYMBOL_PATTERN.test(raw.y.trim().toUpperCase())) return null;
    // Cắt về `MAX_COMPARE` trước mọi việc trên từng mục: mảng dài trong liên kết không làm treo trang.
    const hidden = new Set<unknown>(Array.isArray(raw.ch) ? raw.ch.slice(0, MAX_COMPARE) : []);
    const slot = readSlot(
        {
            symbol: raw.y,
            timeframe: raw.t,
            seriesType: raw.k,
            range: mine.range,
            chartType: raw.c,
            chartTypeParams: raw.p,
            realPrices: raw.g,
            scale: raw.sc,
            indicators: raw.i,
            // `readSlot` kiểm mã và chỉ nhận `hidden === true`, như với kho.
            compare: Array.isArray(raw.cm)
                ? raw.cm
                      .slice(0, MAX_COMPARE)
                      .map((symbol) => ({ symbol, hidden: hidden.has(symbol) }))
                : [],
            scaleBeforeCompare: raw.sb,
        },
        DEFAULT_SLOT,
        WORKSPACE_VERSION,
    );
    return {
        ...slot,
        // Bản riêng và id mới cho từng ô: `reconcile` của store gắn phần tử mảng theo tham chiếu.
        indicators: shareable(slot.indicators).map((each) => ({
            ...structuredClone(each),
            id: newInstance(each.defId).id,
        })),
    };
}

/** `null` khi liên kết sai ở bất cứ đâu ngoài các trường bên trong một ô. */
export function decodeView(
    hash: string,
    base: TerminalWorkspace,
): { ws: TerminalWorkspace; range: ViewRange | null } | null {
    if (!hash.startsWith(PREFIX) || hash.length > MAX_VIEW_HASH) return null;
    let doc: unknown;
    try {
        doc = JSON.parse(fromBase64Url(hash.slice(PREFIX.length)), (_key, value: unknown) => {
            // `1e999` đọc thành Infinity: liên kết có số không hữu hạn ở bất cứ đâu là hỏng, kẻo nó
            // tới `goToTime` hay engine.
            if (typeof value === 'number' && !Number.isFinite(value)) throw new RangeError();
            return value;
        });
    } catch {
        return null;
    }
    if (!isObject(doc)) return null;
    const { l, a, s, r } = doc;
    const layout = LAYOUTS.find((each) => each === l);
    // Không nhận ô ngoài bố cục: chúng sẽ lặng lẽ đè các ô đang ẩn của người nhận.
    if (
        layout === undefined ||
        !Array.isArray(s) ||
        s.length < 1 ||
        s.length > SLOTS_PER_LAYOUT[layout]
    )
        return null;
    if (typeof a !== 'number' || !Number.isInteger(a) || a < 0 || a >= SLOTS_PER_LAYOUT[layout])
        return null;
    let range: ViewRange | null = null;
    if (r !== undefined) {
        const [from, to] = Array.isArray(r) ? (r as unknown[]) : [];
        if (typeof from !== 'number' || typeof to !== 'number' || !(from <= to)) return null;
        range = { from, to };
    }
    const slots = [...base.slots];
    for (const [i, raw] of s.entries()) {
        const slot = unpackSlot(raw, slots[i]!);
        if (slot === null) return null;
        slots[i] = slot;
    }
    // Cờ đồng bộ mà chính các ô đang hiện đã trái thì tắt, kẻo lần đổi đầu tiên kéo cả nhóm.
    const shown = slots.slice(0, SLOTS_PER_LAYOUT[layout]);
    const differ = (key: 'symbol' | 'timeframe') =>
        new Set(shown.map((slot) => slot[key])).size > 1;
    const sync = {
        ...base.sync,
        symbol: base.sync.symbol && !differ('symbol'),
        timeframe: base.sync.timeframe && !differ('timeframe'),
    };
    return { ws: { ...base, layout, activeSlot: a, maximizedSlot: null, slots, sync }, range };
}
