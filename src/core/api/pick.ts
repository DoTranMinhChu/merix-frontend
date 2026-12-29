/** Chỉ giữ các trường của hợp đồng trong câu trả lời của backend, ở mọi tầng. */

/**
 * Các trường được giữ lại; `null` là một giá trị đơn, hay một dãy giá trị đơn. `'params'`: tên trường
 * do công thức đặt nên giữ mọi tên, nhưng chỉ giá trị đơn.
 */
export type Shape = { readonly [key: string]: Shape } | 'params' | null;
/** Bắt buộc nêu đủ trường của `T`, nên hợp đồng thêm trường thì đây là lỗi biên dịch. */
export type ShapeOf<T> = Record<keyof T, Shape>;

const isObject = (value: unknown) => typeof value === 'object' && value !== null;

export function pick(value: unknown, shape: Shape): unknown {
    if (Array.isArray(value)) return value.map((item) => pick(item, shape));
    // Không đúng loại thì bỏ: chữ ở chỗ của đối tượng, hay đối tượng ở chỗ của giá trị đơn.
    if (!shape) return isObject(value) ? null : value;
    if (!isObject(value)) return null;
    const fields = value as Record<string, unknown>;
    if (shape === 'params')
        return Object.fromEntries(Object.entries(fields).filter(([, inner]) => !isObject(inner)));
    return Object.fromEntries(
        Object.entries(shape)
            .filter(([key]) => Object.hasOwn(fields, key))
            .map(([key, inner]) => [key, pick(fields[key], inner)]),
    );
}
