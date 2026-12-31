/** Dài hơn thì mọi chỗ hiện nó đều phải cắt. */
export const MAX_NAME_LENGTH = 40;

export type NameError = 'empty' | 'long' | 'taken';

/**
 * Lý do tên không dùng được, hoặc `null`. Bỏ khoảng trắng hai đầu và so không phân biệt hoa thường;
 * `own` là tên đang đổi, được giữ nguyên.
 */
export function nameError(
    name: string,
    taken: readonly string[],
    own?: string,
    max = MAX_NAME_LENGTH,
): NameError | null {
    const trimmed = name.trim();
    if (trimmed === '') return 'empty';
    if (trimmed.length > max) return 'long';
    const folded = trimmed.toLowerCase();
    const clash = taken.some((other) => other.trim().toLowerCase() === folded && other !== own);
    return clash ? 'taken' : null;
}

/** `base`, `base (2)`, `base (3)`…: cái đầu tiên còn trống. */
export function freeName(base: string, taken: readonly string[]): string {
    const trimmed = base.trim().slice(0, MAX_NAME_LENGTH - 5);
    let candidate = trimmed;
    for (let n = 2; nameError(candidate, taken) === 'taken'; n += 1) {
        candidate = `${trimmed} (${n})`;
    }
    return candidate;
}
