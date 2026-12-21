import type { Bar, EpochMs } from '../../src/types.js';

/** 2026-01-05T02:15:00Z — a Monday, inside Ho Chi Minh morning session. */
export const FIRST_BAR_TIME: EpochMs = Date.UTC(2026, 0, 5, 2, 15);
export const ONE_DAY_MS = 86_400_000;

/**
 * Deterministic pseudo-random generator. Fixed seed, no Math.random, no Date.now,
 * so every run of every test sees byte-identical fixture data.
 */
function lcg(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 0x1_0000_0000;
    };
}

export interface MakeBarsOptions {
    startTime?: EpochMs;
    stepMs?: number;
    startPrice?: number;
    seed?: number;
    withVolume?: boolean;
    lastIsForming?: boolean;
}

/** `count` sorted, strictly increasing, finite bars. */
export function makeBars(count: number, options: MakeBarsOptions = {}): Bar[] {
    const {
        startTime = FIRST_BAR_TIME,
        stepMs = ONE_DAY_MS,
        startPrice = 1200,
        seed = 42,
        withVolume = true,
        lastIsForming = false,
    } = options;

    const rand = lcg(seed);
    const bars: Bar[] = [];
    let close = startPrice;

    for (let i = 0; i < count; i += 1) {
        const open = close;
        const drift = (rand() - 0.5) * 20;
        close = Math.round((open + drift) * 100) / 100;
        const high = Math.round((Math.max(open, close) + rand() * 6) * 100) / 100;
        const low = Math.round((Math.min(open, close) - rand() * 6) * 100) / 100;
        const isClosed = !(lastIsForming && i === count - 1);

        bars.push(
            withVolume
                ? {
                      time: startTime + i * stepMs,
                      open,
                      high,
                      low,
                      close,
                      volume: Math.round(100_000 + rand() * 900_000),
                      isClosed,
                  }
                : { time: startTime + i * stepMs, open, high, low, close, isClosed },
        );
    }

    return bars;
}

/**
 * Five daily bars spanning a weekend: Mon, Tue, Wed, Thu, Fri, then the
 * following Mon — so index 4 → index 5 jumps three calendar days.
 * Used to prove the store positions by index, never by wall-clock arithmetic.
 */
export function makeBarsWithWeekendGap(): Bar[] {
    const monday = Date.UTC(2026, 0, 5, 2, 15);
    const offsets = [0, 1, 2, 3, 4, 7]; // days from that Monday; 5 and 6 are the weekend
    const base = makeBars(offsets.length, { seed: 7 });

    return base.map((bar, i) => ({ ...bar, time: monday + offsets[i]! * ONE_DAY_MS }));
}

/** A Saturday inside the gap above — a timestamp no bar occupies. */
export const SATURDAY_IN_GAP: EpochMs = Date.UTC(2026, 0, 10, 2, 15);

/** Index of the Monday that follows the weekend gap. */
export const INDEX_AFTER_GAP = 5;
