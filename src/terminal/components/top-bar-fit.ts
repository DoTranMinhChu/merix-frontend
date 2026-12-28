// Chép nguyên từ broker_intelligence `frontend/src/components/top-bar-fit.ts` ở commit `750b1eb`.
/**
 * Which top-bar controls fit, the "priority+" pattern (K-28).
 *
 * The bar used to scroll sideways when it ran out of room, with no scrollbar
 * and nothing to say there was more: on a phone Alert, Layout, Settings and
 * Sign in were simply gone, and a scrolling bar clipped the symbol search
 * that dropped out of it (RESP-7, RESP-9). Instead the controls are ranked,
 * the bar shows as many of the highest-ranked as fit, and the rest move to
 * the More menu in the same order.
 *
 * Pure, so the arithmetic is tested without a browser; `TopBar` measures
 * and calls it.
 */

/**
 * How many of `itemWidths`, taken in order, fit in `available` pixels.
 *
 * A prefix, never a pick: a smaller control further down the ranking does
 * not jump into a gap a larger one left, so what the bar shows and what the
 * More menu lists are always the two halves of one ordered list.
 */
export function fitItems(itemWidths: readonly number[], available: number): number {
    let used = 0;
    for (let index = 0; index < itemWidths.length; index += 1) {
        used += itemWidths[index]!;
        if (used > available) return index;
    }
    return itemWidths.length;
}

export interface BarInput {
    /** Each ranked control's width, gap included, highest priority first. */
    readonly widths: readonly number[];
    /** How many leading controls stay whatever the room (menu, symbol, interval). */
    readonly pinned: number;
    /** Room for the ranked controls, with the More button already taken out. */
    readonly available: number;
    /**
     * How much wider the interval strip is than the "1D ▾" button it replaces.
     * The strip is the last thing the bar gets: only when every control fits.
     */
    readonly stripExtra: number;
}

export interface BarPlan {
    /** How many leading controls the bar shows; the rest go to More. */
    readonly shown: number;
    /** Whether the interval strip shows instead of its single button. */
    readonly strip: boolean;
}

export function planBar(input: BarInput): BarPlan {
    const { widths, pinned, available, stripExtra } = input;
    const shown = Math.max(Math.min(pinned, widths.length), fitItems(widths, available));
    const used = widths.reduce((sum, width) => sum + width, 0);
    return {
        shown,
        strip: shown === widths.length && available - used >= stripExtra,
    };
}
