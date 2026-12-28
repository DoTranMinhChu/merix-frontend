// Dựa trên broker_intelligence `frontend/src/workspace/names.ts` ở commit `750b1eb`; đã sửa:
// `nameError` nhận độ dài tối đa (mẫu biểu đồ cho tới 60 ký tự, như định dạng lưu).
/** The longest name a list or a sheet may have: past this it is truncated everywhere it shows. */
export const MAX_NAME_LENGTH = 40;

export type NameError = 'empty' | 'long' | 'taken';

/**
 * Why a name for a list or a sheet cannot be used, or null when it can.
 *
 * Trimmed first, and compared without case: "Banks" and "banks " in one
 * dropdown are two entries nobody can tell apart. `own` is the name being
 * renamed, which may of course be kept.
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

/** `base`, or `base (2)`, `base (3)`… whichever is free first. */
export function freeName(base: string, taken: readonly string[]): string {
    const trimmed = base.trim().slice(0, MAX_NAME_LENGTH - 5);
    let candidate = trimmed;
    for (let n = 2; nameError(candidate, taken) === 'taken'; n += 1) {
        candidate = `${trimmed} (${n})`;
    }
    return candidate;
}
