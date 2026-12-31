import { FIB_EXTENSION_LEVELS, FIB_LEVELS, type Drawing, type FibLevel } from './types.js';

const LEVELLED = new Set<Drawing['kind']>(['fib', 'fibExtension', 'fibChannel']);

export function hasLevels(kind: Drawing['kind']): boolean {
    return LEVELLED.has(kind);
}

function defaults(ratios: readonly number[]): readonly FibLevel[] {
    return ratios.map((ratio) => ({ ratio, visible: true }));
}

export const DEFAULT_FIB_LEVELS: readonly FibLevel[] = defaults(FIB_LEVELS);
export const DEFAULT_FIB_EXTENSION_LEVELS: readonly FibLevel[] = defaults(FIB_EXTENSION_LEVELS);

/** Sắp theo tỉ lệ và bỏ mức trùng. */
export function normalizeLevels(levels: readonly FibLevel[]): readonly FibLevel[] {
    const byRatio = new Map<number, FibLevel>();

    for (const level of levels) {
        if (!Number.isFinite(level.ratio)) continue;
        if (byRatio.has(level.ratio)) continue;
        byRatio.set(level.ratio, level);
    }

    return [...byRatio.values()].sort((left, right) => left.ratio - right.ratio);
}

export function levelsFor(drawing: Drawing): readonly FibLevel[] {
    if (drawing.levels !== undefined) return normalizeLevels(drawing.levels);
    return drawing.kind === 'fibExtension' ? DEFAULT_FIB_EXTENSION_LEVELS : DEFAULT_FIB_LEVELS;
}
