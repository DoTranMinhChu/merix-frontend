import { describe, expect, it } from 'vitest';
import { compile, run, type RunRequest } from '../src/index.js';

/** 2026-01-05T02:15:00Z — a Monday, 09:15 in Ho Chi Minh City. */
const MONDAY_OPEN = Date.UTC(2026, 0, 5, 2, 15);
const FIFTEEN_MINUTES = 900_000;
const ONE_DAY = 86_400_000;

function runSource(source: string, request: Partial<RunRequest> = {}): readonly (number | null)[] {
    const compiled = compile(source);
    if (compiled.program === null) {
        throw new Error(
            `compile failed: ${compiled.diagnostics.map((item) => item.message).join('; ')}`,
        );
    }

    const outcome = run(compiled.program, {
        bars: { close: [1, 2, 3, 4], ...request.bars },
        ...request,
    } as RunRequest);

    const errors = outcome.diagnostics.filter((item) => item.severity === 'error');
    if (errors.length > 0) throw new Error(`run failed: ${errors[0]!.message}`);

    return outcome.plots[0]?.values ?? [];
}

/** Four 15-minute bars from the Monday open. */
function intraday(count = 4): number[] {
    return Array.from({ length: count }, (_value, index) => MONDAY_OPEN + index * FIFTEEN_MINUTES);
}

/**
 * The time group of built-in functions.
 *
 * Every one of these resolves in the exchange's timezone. `hour() == 9` means
 * the exchange's nine o'clock: a session filter written against UTC fires two
 * hours before the market opens, and the author has no way to tell from the
 * chart that it did.
 */
describe('time functions', () => {
    const bars = { close: [1, 2, 3, 4], time: intraday() };

    it("gives the year in the exchange's timezone", () => {
        expect(runSource('indicator("t")\nplot(year())', { bars })).toEqual([
            2026, 2026, 2026, 2026,
        ]);
    });

    it('numbers months from one, the way a person writes a date', () => {
        // Not from zero. A formula comparing `month() == 1` for January is the
        // only reading anyone expects, and the other one is a decade-old JS trap.
        expect(runSource('indicator("t")\nplot(month())', { bars })).toEqual([1, 1, 1, 1]);
    });

    it('gives the day of the month', () => {
        expect(runSource('indicator("t")\nplot(day())', { bars })).toEqual([5, 5, 5, 5]);
    });

    it('numbers the week from Monday, as ISO 8601 does', () => {
        // 1 is Monday and 7 is Sunday, which makes `dayOfWeek() <= 5` the trading
        // week without the author having to remember where the week starts. The
        // weekend is where this differs from the platform's own numbering, which
        // calls Sunday zero, so the week is walked rather than spot-checked.
        const week = {
            close: [1, 2, 3, 4, 5, 6, 7],
            time: Array.from({ length: 7 }, (_value, index) => MONDAY_OPEN + index * ONE_DAY),
        };
        expect(runSource('indicator("t")\nplot(dayOfWeek())', { bars: week })).toEqual([
            1, 2, 3, 4, 5, 6, 7,
        ]);
    });

    it('gives the hour at the exchange, not at UTC', () => {
        // 02:15Z is 09:15 in Ho Chi Minh City. A formula gating on the open would
        // fire seven hours early if this answered in UTC.
        expect(runSource('indicator("t")\nplot(hour())', { bars })).toEqual([9, 9, 9, 10]);
    });

    it('gives the minute', () => {
        expect(runSource('indicator("t")\nplot(minute())', { bars })).toEqual([15, 30, 45, 0]);
    });

    it("gives the bar's own timestamp", () => {
        expect(runSource('indicator("t")\nplot(timestamp())', { bars })).toEqual(intraday());
    });

    it('reports the bar interval the host is running at, in minutes', () => {
        expect(
            runSource('indicator("t")\nplot(interval())', { bars, intervalMinutes: 15 }),
        ).toEqual([15, 15, 15, 15]);
    });

    it('reads the interval from the bars when the host did not say', () => {
        // The gap between bars is the interval. Guessing beats reporting nothing
        // when the answer is sitting in the data.
        expect(runSource('indicator("t")\nplot(interval())', { bars })).toEqual([15, 15, 15, 15]);
    });

    describe('session boundaries', () => {
        const days = {
            close: [1, 2, 3, 4, 5],
            time: [
                MONDAY_OPEN,
                MONDAY_OPEN + FIFTEEN_MINUTES,
                MONDAY_OPEN + ONE_DAY,
                MONDAY_OPEN + ONE_DAY + FIFTEEN_MINUTES,
                MONDAY_OPEN + 2 * ONE_DAY,
            ],
        };

        it('marks the first bar of each exchange day', () => {
            expect(
                runSource('indicator("t")\nplot(isFirstBarOfSession())', { bars: days }),
            ).toEqual([1, 0, 1, 0, 1]);
        });

        it('marks the last bar of each exchange day, including the newest', () => {
            // The newest bar is the last of its session so far. Saying otherwise
            // would make a session-close rule miss today, every day, until tomorrow.
            expect(runSource('indicator("t")\nplot(isLastBarOfSession())', { bars: days })).toEqual(
                [0, 1, 0, 1, 1],
            );
        });

        it('marks every bar of a daily series as both', () => {
            const daily = {
                close: [1, 2, 3],
                time: [MONDAY_OPEN, MONDAY_OPEN + ONE_DAY, MONDAY_OPEN + 2 * ONE_DAY],
            };
            expect(
                runSource('indicator("t")\nplot(isFirstBarOfSession())', { bars: daily }),
            ).toEqual([1, 1, 1]);
            expect(
                runSource('indicator("t")\nplot(isLastBarOfSession())', { bars: daily }),
            ).toEqual([1, 1, 1]);
        });
    });

    describe('without timestamps', () => {
        it('is absent rather than 1970', () => {
            // A host that sent no times has not told the formula when anything
            // happened. Answering "1970" would be inventing an answer, and every
            // comparison against it would quietly be false.
            const noTimes = { close: [1, 2, 3, 4] };
            expect(runSource('indicator("t")\nplot(year())', { bars: noTimes })).toEqual([
                null,
                null,
                null,
                null,
            ]);
        });

        it('reports no interval it cannot know', () => {
            const noTimes = { close: [1, 2, 3, 4] };
            expect(runSource('indicator("t")\nplot(interval())', { bars: noTimes })).toEqual([
                null,
                null,
                null,
                null,
            ]);
        });

        it('marks no session boundaries', () => {
            const noTimes = { close: [1, 2] };
            expect(
                runSource('indicator("t")\nplot(isFirstBarOfSession())', { bars: noTimes }),
            ).toEqual([null, null]);
        });
    });

    describe("in another exchange's timezone", () => {
        it('answers in the zone the host named', () => {
            // The viewer's timezone never reaches the runtime; the exchange's does,
            // and a second exchange has a different one.
            expect(runSource('indicator("t")\nplot(hour())', { bars, timeZone: 'UTC' })).toEqual([
                2, 2, 2, 3,
            ]);
        });

        it("falls back to the exchange rather than to the machine's own zone", () => {
            // A worker's clock is set to whatever the datacentre is set to, which is
            // never a market's opinion about when the session starts.
            expect(runSource('indicator("t")\nplot(hour())', { bars })).toEqual([9, 9, 9, 10]);
        });
    });
});
