/** Máy trạng thái thuần; đồng hồ do component giữ, nên test không phải chờ thời gian. */

/** Số nến mỗi giây. */
export const REPLAY_SPEEDS = [0.5, 1, 2, 4, 10] as const;

export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export interface ReplayState {
    readonly active: boolean;
    /** Số nến đang hiện, tính từ 1. */
    readonly index: number;
    readonly playing: boolean;
    readonly speed: ReplaySpeed;
    readonly total: number;
}

export const NO_REPLAY: ReplayState = {
    active: false,
    index: 0,
    playing: false,
    speed: 1,
    total: 0,
};

/** Luôn bắt đầu ở trạng thái dừng. */
export function startReplay(total: number, index: number): ReplayState {
    if (total <= 0) return NO_REPLAY;

    return {
        active: true,
        // Ít nhất một nến, để biểu đồ không trống.
        index: Math.min(Math.max(1, Math.trunc(index)), total),
        playing: false,
        speed: 1,
        total,
    };
}

/**
 * Tính từ 1, nến được chọn là nến cuối đang hiện. Tìm theo giờ, để lịch sử nạp thêm không làm lệch
 * chỗ.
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

/** Tới nến cuối thì dừng cả việc phát. */
export function step(state: ReplayState): ReplayState {
    if (atEnd(state)) return { ...state, playing: false };
    return { ...state, index: state.index + 1 };
}

/** Chỉ dừng phát khi tới nến cuối. */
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
