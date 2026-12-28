/**
 * Dựa trên broker_intelligence `frontend/src/replay/state.ts` (`750b1eb`); đã sửa: bỏ `mergeBar`,
 * `liveStep`, `LiveState` và `nextSessionIndex` (MERIX chỉ có giá ngày, không có nến trực tiếp
 * hay phiên trong ngày).
 *
 * Bar replay.
 *
 * Replays the chart bar by bar so a reader can check how a trade would have
 * played out: the cursor never shows a bar past itself, and never runs past
 * the data.
 *
 * A plain state machine rather than a timer: the ticking belongs to the
 * component that owns the clock, and keeping it out of here is what makes
 * every rule above testable in a millisecond.
 */

/** How much faster than one bar a second, as a reader would pick it. */
export const REPLAY_SPEEDS = [0.5, 1, 2, 4, 10] as const;

export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export interface ReplayState {
    readonly active: boolean;
    /** How many bars are visible: the cursor, one-based. */
    readonly index: number;
    readonly playing: boolean;
    readonly speed: ReplaySpeed;
    /** How many bars there are in total, so the rules can stop at the end. */
    readonly total: number;
}

export const NO_REPLAY: ReplayState = {
    active: false,
    index: 0,
    playing: false,
    speed: 1,
    total: 0,
};

/**
 * Begin at a bar.
 *
 * Paused, always: a replay that starts running has already shown bars the
 * reader has not looked at, which is the one thing it exists to prevent.
 */
export function startReplay(total: number, index: number): ReplayState {
    if (total <= 0) return NO_REPLAY;

    return {
        active: true,
        // At least one bar: a chart of nothing is not a starting point, it is
        // an empty chart the reader will think is broken.
        index: Math.min(Math.max(1, Math.trunc(index)), total),
        playing: false,
        speed: 1,
        total,
    };
}

/**
 * Where a replay starting at a bar's time puts its cursor: one-based, the
 * picked bar the last one shown. Found by time in the bars the replay will
 * walk, so a page of history loaded since cannot shift it.
 */
export function replayIndexAt(bars: readonly { readonly time: number }[], time: number): number {
    let index = 0;
    while (index < bars.length && bars[index]!.time <= time) index += 1;
    return index;
}

export function stopReplay(state: ReplayState): ReplayState {
    return { ...state, active: false, playing: false };
}

export function atEnd(state: ReplayState): boolean {
    return state.index >= state.total;
}

/**
 * One bar forward.
 *
 * Stopping at the end also stops the playback: a replay that reached the
 * present and went on ticking is a button that does nothing, forever.
 */
export function step(state: ReplayState): ReplayState {
    if (atEnd(state)) return { ...state, playing: false };
    return { ...state, index: state.index + 1 };
}

/** The cursor put at a bar by hand (the scrubber); playing stops only at the end (WP-21). */
export function seek(state: ReplayState, index: number): ReplayState {
    const next = { ...state, index: Math.min(Math.max(1, Math.trunc(index)), state.total) };
    return atEnd(next) ? { ...next, playing: false } : next;
}

export function stepBack(state: ReplayState): ReplayState {
    return { ...state, index: Math.max(1, state.index - 1) };
}

export function play(state: ReplayState): ReplayState {
    if (atEnd(state)) return { ...state, playing: false };
    return { ...state, playing: true };
}

export function pause(state: ReplayState): ReplayState {
    return { ...state, playing: false };
}

export function setSpeed(state: ReplayState, speed: number): ReplayState {
    const known = REPLAY_SPEEDS.find((candidate) => candidate === speed);
    return { ...state, speed: known ?? 1 };
}
