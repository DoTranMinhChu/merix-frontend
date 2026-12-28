// Dựa trên broker_intelligence `frontend/test/replay.test.ts` (`750b1eb`); đã sửa: đổi import, bỏ
// các ca của `mergeBar` (3), `liveStep` (3) và phiên kế tiếp (3), vì MERIX chỉ có giá ngày, không
// có nến trực tiếp.
//
// Bar replay: the chart never reveals a bar past the cursor, and the cursor
// never runs past the data.
import { describe, expect, it } from 'vitest';
import {
    REPLAY_SPEEDS,
    atEnd,
    pause,
    play,
    replayIndexAt,
    seek,
    setSpeed,
    startReplay,
    step,
    stepBack,
    stopReplay,
    type ReplayState,
} from './state';

const BARS = 100;

function started(overrides: Partial<ReplayState> = {}): ReplayState {
    return { ...startReplay(BARS, 60), ...overrides };
}

describe('starting a replay', () => {
    it('begins where the reader pointed', () => {
        expect(startReplay(BARS, 60).index).toBe(60);
        expect(startReplay(BARS, 60).active).toBe(true);
    });

    it('begins paused', () => {
        expect(startReplay(BARS, 60).playing).toBe(false);
    });

    it('keeps at least one bar on screen', () => {
        expect(startReplay(BARS, 0).index).toBe(1);
        expect(startReplay(BARS, -40).index).toBe(1);
    });

    it('will not start past the end of the data', () => {
        expect(startReplay(BARS, 500).index).toBe(BARS);
    });

    it('refuses to start on a chart with no bars', () => {
        expect(startReplay(0, 10).active).toBe(false);
    });
});

describe('walking forward and back', () => {
    it('reveals one bar at a time', () => {
        expect(step(started()).index).toBe(61);
    });

    it('stops at the last bar rather than running off the end', () => {
        const end = started({ index: BARS, playing: true });
        const next = step(end);

        expect(next.index).toBe(BARS);
        expect(next.playing).toBe(false);
    });

    it('goes back a bar, and not past the first', () => {
        expect(stepBack(started({ index: 2 })).index).toBe(1);
        expect(stepBack(started({ index: 1 })).index).toBe(1);
    });

    it('knows when it has arrived', () => {
        expect(atEnd(started({ index: BARS }))).toBe(true);
        expect(atEnd(started({ index: BARS - 1 }))).toBe(false);
    });
});

describe('playing', () => {
    it('runs and stops', () => {
        expect(play(started()).playing).toBe(true);
        expect(pause(play(started())).playing).toBe(false);
    });

    it('will not play from the end', () => {
        expect(play(started({ index: BARS })).playing).toBe(false);
    });

    it('offers speeds a reader would actually pick', () => {
        expect(REPLAY_SPEEDS).toEqual([0.5, 1, 2, 4, 10]);
    });

    it('keeps the speed inside what it offers', () => {
        expect(setSpeed(started(), 4).speed).toBe(4);
        expect(setSpeed(started(), 7).speed).toBe(1);
    });
});

describe("starting at a bar's time", () => {
    const times = [100, 200, 300, 400, 500];
    const bars = times.map((time) => ({ time }));

    it('starts with the picked bar the last one shown, and stepping shows the next', () => {
        const index = replayIndexAt(bars, 300);
        const state = startReplay(times.length, index);
        expect(times[state.index - 1]).toBe(300);
        expect(times[step(step(state)).index - 1]).toBe(500);
    });

    it('a time between bars picks the bar it falls in', () => {
        expect(replayIndexAt(bars, 350)).toBe(3);
    });
});

describe('stopping', () => {
    it('gives the whole chart back', () => {
        const stopped = stopReplay(play(started()));

        expect(stopped.active).toBe(false);
        expect(stopped.playing).toBe(false);
    });
});

// WP-21: the scrubber.
describe('moving the cursor by hand', () => {
    it('goes to the bar asked for, within the bars there are', () => {
        expect(seek(started(), 80).index).toBe(80);
        expect(seek(started(), 0).index).toBe(1);
        expect(seek(started(), 500).index).toBe(BARS);
    });

    it('stops playing at the end, and keeps playing short of it', () => {
        expect(seek(started({ playing: true }), BARS).playing).toBe(false);
        expect(seek(started({ playing: true }), 70).playing).toBe(true);
    });
});
