/** Chỉnh màu lúc vẽ khi nó gần như chìm vào nền; dữ liệu đã lưu không đổi. */
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

let probe: CanvasRenderingContext2D | null | undefined;

/**
 * Đổi `White`, `rgb()`, `hsl()` thành `#…` nhờ canvas: màu đục trả `#rrggbb`, màu trong suốt trả
 * `rgba(r, g, b, a)`.
 */
function byBrowser(value: string): string {
    if (probe === undefined)
        probe = globalThis.document?.createElement('canvas').getContext('2d') ?? null;
    if (!probe) return value;
    probe.fillStyle = '#010203';
    probe.fillStyle = value;
    const read = probe.fillStyle;
    if (read === '#010203') return value;
    const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(read);
    if (!rgba) return read;
    const [r, g, b] = rgba.slice(1, 4).map(Number);
    return `#${hex(r!)}${hex(g!)}${hex(b!)}${hex(Number(rgba[4]) * 255)}`;
}

const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');

/** `[r, g, b, đuôi trong suốt]`; `null` khi không phải màu. */
function parse(value: string): [number, number, number, string] | null {
    const color = HEX.test(value) ? value : byBrowser(value);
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

/** Theo WCAG, bỏ qua độ trong suốt; chuỗi không phải màu thì trả 21. */
export function contrast(a: string, b: string): number {
    const [left, right] = [parse(a), parse(b)];
    return left && right ? ratio(luminance(left), luminance(right)) : 21;
}

const cache = new Map<string, string>();

/** Giữ `color` khi tương phản đủ `least`; không thì giữ sắc màu, đổi độ sáng dần tới `target`. */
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
        const mix = (v: number) => hex(v + ((end - v) * step) / 20);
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

/** Trường còn mang giá trị của `from` thì lấy của `to`; trường host đã đặt thì giữ. */
export function follow<T extends object>(style: T, from: Partial<T>, to: Partial<T>): T {
    return Object.fromEntries(
        Object.entries(style).map(([key, value]) => {
            const at = key as keyof T;
            return [key, value === from[at] && to[at] !== undefined ? to[at] : value];
        }),
    ) as T;
}
