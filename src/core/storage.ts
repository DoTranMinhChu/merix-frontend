export const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseJson(raw: string | null): unknown {
    try {
        return JSON.parse(raw ?? 'null');
    } catch {
        return undefined;
    }
}

/**
 * Ghi mọi khoá (null: xoá), hoặc không đổi gì và trả `false` khi kho không đủ chỗ. Khoá đầu được ghi
 * trước. Thiếu chỗ thì bỏ các khoá còn lại ra rồi ghi lại, vì chính chúng có thể đang chiếm chỗ.
 *
 * shortcut: trình duyệt sập đúng giữa lần ghi lại đó thì mất các khoá đang bỏ ra; `localStorage`
 * không có giao dịch, cần IndexedDB nếu phải chặn cả ca này.
 */
export function writeAll(storage: Storage, changes: [string, string | null][]): boolean {
    const olds = changes.map(([key]): [string, string | null] => [key, storage.getItem(key)]);
    const write = (values: [string, string | null][]) => {
        for (const [key, value] of values) {
            if (storage.getItem(key) === value) continue;
            if (value === null) storage.removeItem(key);
            else storage.setItem(key, value);
        }
    };
    const attempt = () => {
        try {
            write(changes);
            return true;
        } catch {
            for (const [key] of changes.slice(1)) storage.removeItem(key);
            return false;
        }
    };
    if (attempt() || attempt()) return true;
    write(olds);
    return false;
}
