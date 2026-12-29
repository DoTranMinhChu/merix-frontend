import type { Bar } from '@merix/chart';

export type AlertCondition = 'CROSS' | 'CROSS_UP' | 'CROSS_DOWN' | 'ABOVE' | 'BELOW';

export interface LineGeometry {
    /** Đường ngang chỉ cần một điểm; đường xiên cần hai, điểm sớm hơn đứng trước. */
    readonly anchors: readonly { readonly time: number; readonly price: number }[];
    readonly flat: boolean;
    /** Thang giá của biểu đồ lúc đặt là logarit: đường thẳng trên màn hình là thẳng theo log giá. */
    readonly log: boolean;
}

/**
 * Số thứ tự nến (có phần lẻ) của một mốc giờ, cùng phép tính với `timeToIndex` của biểu đồ: giữa
 * hai nến thì nội suy, ngoài hai đầu thì theo bước trung bình.
 *
 * Nến gộp được tính theo `time`, tức phiên đầu của nó, vì biểu đồ đặt nến ở đó: điểm neo ở thứ Năm
 * nằm giữa nến tuần ấy và nến tuần sau, dù giá đóng cửa của nến là của thứ Sáu.
 */
function positionOf(time: number, bars: readonly Bar[]): number {
    const found = bars.findIndex((bar) => bar.time >= time);
    const index = found === -1 ? bars.length : found;
    const at = bars[index];
    if (at?.time === time) return index;

    const previous = bars[index - 1];
    if (previous !== undefined && at !== undefined)
        return index - 1 + (time - previous.time) / (at.time - previous.time);

    if (bars.length < 2) return index;
    const first = bars[0]!.time;
    const last = bars.at(-1)!.time;
    const step = (last - first) / (bars.length - 1);
    return time < first ? (time - first) / step : bars.length - 1 + (time - last) / step;
}

/**
 * Giá của đường tại từng nến, đúng chỗ biểu đồ vẽ nó khi có cùng các nến ấy.
 *
 * Đường xiên kéo dài sang phải của điểm neo sau và là `null` trước điểm neo đầu; đường thẳng đứng
 * hay có điểm sau nằm bên trái là `null` ở mọi nến. Đường ngang có một mức ở mọi nến.
 */
export function lineLevels(geometry: LineGeometry, bars: readonly Bar[]): (number | null)[] {
    const [from, to] = geometry.anchors;
    if (from === undefined) return bars.map(() => null);
    if (geometry.flat) return bars.map(() => from.price);
    if (to === undefined) return bars.map(() => null);

    const start = positionOf(from.time, bars);
    const span = positionOf(to.time, bars) - start;
    const scale = geometry.log ? Math.log : (price: number) => price;
    const price = geometry.log ? Math.exp : (scaled: number) => scaled;
    const base = scale(from.price);
    const rise = scale(to.price) - base;
    return bars.map((_bar, index) => {
        if (!(span > 0) || index < start) return null;
        const level = price(base + ((index - start) / span) * rise);
        return Number.isFinite(level) ? level : null;
    });
}

const FLAT_KINDS: ReadonlySet<string> = new Set(['horizontal', 'horizontalRay']);
const SLOPED_KINDS: ReadonlySet<string> = new Set([
    'trendline',
    'ray',
    'extended',
    'infoLine',
    'trendAngle',
]);

/**
 * Đường mà cảnh báo trên một hình vẽ theo dõi, hoặc `null` khi hình không có đúng một mức giá ở
 * các phiên sau này: cảnh báo trên nó sẽ nằm đó mà không bao giờ báo.
 *
 * `log`: thang giá đang thật sự vẽ theo logarit (`effectiveMode()`), không phải chế độ được chọn.
 */
export function alertGeometry(
    drawing: { readonly kind: string; readonly anchors: LineGeometry['anchors'] },
    log: boolean,
): LineGeometry | null {
    const [from, to] = drawing.anchors;
    if (from === undefined) return null;
    if (FLAT_KINDS.has(drawing.kind)) return { anchors: [from], flat: true, log };
    if (!SLOPED_KINDS.has(drawing.kind) || to === undefined || from.time === to.time) return null;
    if (log && !(from.price > 0 && to.price > 0)) return null;

    if (from.time < to.time) return { anchors: [from, to], flat: false, log };
    // Tia đi mãi về phía điểm thứ hai. Các đường khác vẽ từ đầu nào cũng ra cùng một đường.
    return drawing.kind === 'ray' ? null : { anchors: [to, from], flat: false, log };
}

/** Lệch ít hơn thế là sai số làm tròn, không phải giá khác mức; bước giá nhỏ nhất lớn hơn nhiều. */
const ROUNDING = 1e-9;

/** 1 khi giá trị trên mức, −1 khi dưới, 0 khi đúng bằng, `null` khi thiếu một trong hai. */
function sideOf(value: number | null, level: number | null): number | null {
    if (value === null || level === null) return null;
    const gap = value - level;
    if (!Number.isFinite(gap)) return null;
    return Math.abs(gap) <= ROUNDING * Math.abs(level) ? 0 : Math.sign(gap);
}

/**
 * Chỉ số của mọi phiên sau `after` mà điều kiện xảy ra, theo thứ tự. `after` là phiên cuối đã xét
 * (−1 khi chưa có phiên nào); `first` nói rằng cảnh báo được đặt ở chính phiên ấy, nên phiên
 * `after + 1` là phiên đầu tiên của nó.
 *
 * - Mỗi phiên so với phiên gần nhất trước đó **có số**: khoảng trống không báo gì.
 * - `ABOVE`, `BELOW` báo khi bắt đầu đúng; ở phiên đầu thì đang đúng cũng báo.
 * - `CROSS*` cần một phiên trước đó. Chạm mức là cắt, và chỉ báo một lần: đi tiếp qua mức sau khi
 *   chạm không báo nữa.
 */
export function firedAt(
    value: readonly (number | null)[],
    level: readonly (number | null)[],
    condition: AlertCondition,
    after: number,
    first: boolean,
): readonly number[] {
    if (value.length !== level.length)
        throw new RangeError('value and level must have one entry per bar');

    const fires: number[] = [];
    let before: number | null = null;
    /** Phía của phiên gần nhất khác mức; 0 khi giá chưa từng khác mức. */
    let away = 0;
    for (let index = 0; index < value.length; index += 1) {
        const now = sideOf(value[index]!, level[index]!);
        if (now === null) continue;
        const fresh = first && index === after + 1;
        if (index > after && meets(condition, before, now, away, fresh)) fires.push(index);
        before = now;
        if (now !== 0) away = now;
    }
    return fires;
}

function meets(
    condition: AlertCondition,
    before: number | null,
    now: number,
    away: number,
    fresh: boolean,
): boolean {
    if (condition === 'ABOVE') return now > 0 && (fresh || !(before !== null && before > 0));
    if (condition === 'BELOW') return now < 0 && (fresh || !(before !== null && before < 0));
    if (before === null) return false;

    let start = before;
    if (before === 0 && away !== 0) {
        // Lần chạm trước đã được báo. Riêng cảnh báo vừa đặt đúng ở mức thì chưa: rời mức là báo;
        // còn đứng ở mức thì tính là chạm ngay, vì phiên sau không còn biết đã báo hay chưa.
        if (!fresh) return false;
        if (now === 0) start = away;
    }
    if (condition === 'CROSS_UP') return now > start;
    if (condition === 'CROSS_DOWN') return now < start;
    return now !== start;
}

/** Chỉ số của mọi phiên sau `after` mà điều kiện của công thức bắt đầu đúng. */
export function conditionFiredAt(filter: readonly boolean[], after: number): readonly number[] {
    return filter.flatMap((holds, index) =>
        index > after && holds && filter[index - 1] === false ? [index] : [],
    );
}
