/**
 * Màu nơi gọi đưa vào, lúc vẽ: giữ nguyên, trừ khi nó gần như chìm vào nền đang mở (hình trắng vẽ ở
 * nền tối, xem ở nền sáng). Dữ liệu đã lưu không đổi; đổi nền lại là thấy đúng màu đã chọn.
 */
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

let probe: CanvasRenderingContext2D | null | undefined;

/** Tên màu CSS trong công thức (`white`) thành `#rrggbb`, nhờ trình duyệt đọc giúp. */
function byName(name: string): string {
    probe ??= document.createElement('canvas').getContext('2d');
    if (!probe) return name;
    probe.fillStyle = '#010203';
    probe.fillStyle = name;
    return probe.fillStyle === '#010203' ? name : probe.fillStyle;
}

/** `[r, g, b, đuôi trong suốt]`; `null` với `rgba()`: màu của chủ đề, không phải của người dùng. */
function parse(value: string): [number, number, number, string] | null {
    const color = /^[a-z]+$/.test(value) ? byName(value) : value;
    if (!HEX.test(color)) return null;
    const long = color.length < 6 ? color.replace(/[0-9a-f]/gi, '$&$&') : color;
    const at = (i: number) => parseInt(long.slice(i, i + 2), 16);
    return [at(1), at(3), at(5), long.slice(7)];
}

function luminance([r, g, b]: readonly [number, number, number, ...unknown[]]): number {
    const linear = (v: number) =>
        v <= 10 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Tương phản WCAG của hai màu `#…`, bỏ qua phần trong suốt; màu dạng khác tính là 21. */
export function contrast(a: string, b: string): number {
    const [left, right] = [parse(a), parse(b)];
    return left && right ? ratio(luminance(left), luminance(right)) : 21;
}

const cache = new Map<string, string>();

/**
 * `color` khi tương phản với `background` từ `least` trở lên; không thì cùng sắc màu, đậm hay nhạt
 * dần tới `target`.
 */
export function inkOn(
    color: string,
    background: string,
    least = 1.8,
    target = Math.max(least, 3),
): string {
    const key = color + background + least + target;
    let drawn = cache.get(key);
    if (drawn === undefined) {
        drawn = contrast(color, background) >= least ? color : adjust(color, background, target);
        cache.set(key, drawn);
    }
    return drawn;
}

function adjust(color: string, background: string, target: number): string {
    const [r, g, b, alpha] = parse(color)!;
    const end = contrast('#000000', background) > contrast('#ffffff', background) ? 0 : 255;
    for (let step = 1; ; step += 1) {
        const mix = (v: number) =>
            Math.round(v + ((end - v) * step) / 20)
                .toString(16)
                .padStart(2, '0');
        const next = `#${mix(r)}${mix(g)}${mix(b)}`;
        if (step === 20 || contrast(next, background) >= target) return next + alpha;
    }
}

/** Mọi màu trong một kiểu vẽ, qua `ink`. */
export function inkStyle<T extends object>(style: T, ink: (color: string) => string): T {
    return Object.fromEntries(
        Object.entries(style).map(([key, value]) => [
            key,
            typeof value === 'string' ? ink(value) : value,
        ]),
    ) as T;
}

/** Trường còn mang giá trị của chủ đề cũ thì theo chủ đề mới; trường nơi gọi đã đặt thì giữ. */
export function follow<T extends object>(style: T, from: Partial<T>, to: Partial<T>): T {
    return Object.fromEntries(
        Object.entries(style).map(([key, value]) => {
            const at = key as keyof T;
            return [key, value === from[at] && to[at] !== undefined ? to[at] : value];
        }),
    ) as T;
}
