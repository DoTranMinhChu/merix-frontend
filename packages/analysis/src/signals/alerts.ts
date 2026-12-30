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

const SLOPED_KINDS: ReadonlySet<string> = new Set([
    'trendline',
    'ray',
    'extended',
    'infoLine',
    'trendAngle',
]);

type Anchor = LineGeometry['anchors'][number];

function isPlaced(anchor: Anchor | undefined): anchor is Anchor {
    return anchor !== undefined && Number.isFinite(anchor.time) && Number.isFinite(anchor.price);
}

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
    // Điểm đặt giữa hai nến có giờ lẻ tới phần nghìn mili giây; máy chủ chỉ nhận mili giây nguyên.
    const [from, to] = drawing.anchors.map((each) => ({ ...each, time: Math.round(each.time) }));
    if (!isPlaced(from)) return null;
    if (drawing.kind === 'horizontal' || drawing.kind === 'horizontalRay') {
        if (!(from.price > 0)) return null;
        if (drawing.kind === 'horizontal') return { anchors: [from], flat: true, log };
        // Đường xiên có độ dốc 0, để không có mức trước chỗ tia bắt đầu. Điểm thứ hai chỉ cách một
        // mili giây: cùng phiên thì hai điểm luôn được điều chỉnh giá cùng hệ số.
        return { anchors: [from, { ...from, time: from.time + 1 }], flat: false, log: false };
    }
    if (!SLOPED_KINDS.has(drawing.kind) || !isPlaced(to) || from.time === to.time) return null;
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
 * Chỉ số của mọi phiên mà điều kiện xảy ra, theo thứ tự; chỉ gồm phiên sau cả `after` (phiên cuối
 * đã xét) lẫn `armed` (phiên cuối đã đóng lúc đặt cảnh báo). Phiên nào đã báo thì suy ra từ các nến
 * kể từ `armed`, nên xét từng phiên một hay cả đoạn cùng lúc đều ra cùng kết quả.
 *
 * - Mỗi phiên so với phiên gần nhất trước đó **có số**: khoảng trống không báo gì.
 * - `ABOVE`, `BELOW` báo khi bắt đầu đúng; đang đúng ở phiên đầu tiên sau khi đặt cũng báo.
 * - `CROSS*` cần một phiên trước đó. Chạm mức là cắt, theo hướng giá đi tới, và chỉ báo một lần: đi
 *   tiếp sang bên kia hay quay lại bên cũ sau khi chạm đều không báo. Đã quay lại rồi chạm nữa thì
 *   là một lần cắt mới.
 * - Đặt đúng ở mức thì đứng yên không báo; phiên đầu tiên rời mức là cắt, theo hướng nó rời, bất kể
 *   trước khi đặt giá ở phía nào.
 * - `armed` là −1 khi phiên đặt nằm trước các nến được gửi: nến đầu tiên coi như phiên đầu tiên sau
 *   khi đặt. Với `CROSS*` nó chỉ cho biết giá ở phía nào; với `ABOVE`, `BELOW` thì đang đúng ở đó là
 *   đã báo ở đó.
 */
export function firedAt(
    value: readonly (number | null)[],
    level: readonly (number | null)[],
    condition: AlertCondition,
    after: number,
    armed: number,
): readonly number[] {
    if (value.length !== level.length)
        throw new RangeError('value and level must have one entry per bar');

    const fires: number[] = [];
    /** Phía của phiên có số gần nhất. */
    let before: number | null = null;
    /** Giá đang ở mức sau một lần chạm kể từ lúc đặt: lần cắt ấy đã được báo. */
    let touched = false;
    /** `ABOVE`, `BELOW` đang đúng kể từ lúc đặt. */
    let held = false;
    for (let index = 0; index < value.length; index += 1) {
        const now = sideOf(value[index]!, level[index]!);
        if (now === null) continue;
        if (index > armed) {
            const holds = condition === 'ABOVE' ? now > 0 : condition === 'BELOW' && now < 0;
            const crosses = before !== null && !touched && crossed(condition, before, now);
            if (index > after && ((holds && !held) || crosses)) fires.push(index);
            held = holds;
            touched = now === 0 && (touched || (before !== null && before !== 0));
        }
        before = now;
    }
    return fires;
}

function crossed(condition: AlertCondition, before: number, now: number): boolean {
    if (condition === 'CROSS') return now !== before;
    if (condition === 'CROSS_UP') return now > before;
    return condition === 'CROSS_DOWN' && now < before;
}

/**
 * Chỉ số của mọi phiên mà điều kiện của công thức xảy ra, cùng luật với `ABOVE`: báo khi bắt đầu
 * đúng, và đang đúng ở phiên đầu tiên sau khi đặt cũng báo.
 *
 * Công thức trả `false` khi không có giá trị, nên khác với `ABOVE` trên một đường: đúng, một phiên
 * không có giá trị, rồi lại đúng thì báo lần nữa.
 */
export function conditionFiredAt(
    filter: readonly boolean[],
    after: number,
    armed: number,
): readonly number[] {
    return firedAt(
        filter.map(Number),
        filter.map(() => 0.5),
        'ABOVE',
        after,
        armed,
    );
}
