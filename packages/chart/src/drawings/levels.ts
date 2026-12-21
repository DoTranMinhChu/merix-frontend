import { FIB_EXTENSION_LEVELS, FIB_LEVELS, type Drawing, type FibLevel } from './types.js';

/**
 * The levels a fib actually draws.
 *
 * A drawing with no levels of its own inherits the default set, exactly as an
 * indicator with no overrides inherits its definition: changing the defaults
 * then reaches every fib nobody has edited, and "reset" can delete rather than
 * write the current defaults in as values.
 */

/** The kinds that have levels at all. Everything else has none to edit. */
const LEVELLED = new Set<Drawing['kind']>(['fib', 'fibExtension', 'fibChannel']);

export function hasLevels(kind: Drawing['kind']): boolean {
    return LEVELLED.has(kind);
}

function defaults(ratios: readonly number[]): readonly FibLevel[] {
    return ratios.map((ratio) => ({ ratio, visible: true }));
}

export const DEFAULT_FIB_LEVELS: readonly FibLevel[] = defaults(FIB_LEVELS);
export const DEFAULT_FIB_EXTENSION_LEVELS: readonly FibLevel[] = defaults(FIB_EXTENSION_LEVELS);

/**
 * A level set fit to draw from.
 *
 * Sorted, because levels are read off the chart top to bottom and a list in
 * entry order would label the lines in a sequence nobody can follow.
 * De-duplicated, because two levels at the same ratio are one line drawn twice
 * with the second one's label on top of the first.
 */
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
