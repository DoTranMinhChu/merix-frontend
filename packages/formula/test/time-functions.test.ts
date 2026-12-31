import { describe, expect, it } from 'vitest';
import { compile, run, type RunRequest } from '../src/index.js';

/** Thứ Hai, 09:15 giờ Việt Nam. */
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

function intraday(count = 4): number[] {
    return Array.from({ length: count }, (_value, index) => MONDAY_OPEN + index * FIFTEEN_MINUTES);
}

describe('time functions', () => {
    const bars = { close: [1, 2, 3, 4], time: intraday() };

    it("gives the year in the exchange's timezone", () => {
        expect(runSource('indicator("t")\nplot(year())', { bars })).toEqual([
            2026, 2026, 2026, 2026,
        ]);
    });

    it('numbers months from one, the way a person writes a date', () => {
        expect(runSource('indicator("t")\nplot(month())', { bars })).toEqual([1, 1, 1, 1]);
    });

    it('gives the day of the month', () => {
        expect(runSource('indicator("t")\nplot(day())', { bars })).toEqual([5, 5, 5, 5]);
    });

    it('numbers the week from Monday, as ISO 8601 does', () => {
        const week = {
            close: [1, 2, 3, 4, 5, 6, 7],
            time: Array.from({ length: 7 }, (_value, index) => MONDAY_OPEN + index * ONE_DAY),
        };
        expect(runSource('indicator("t")\nplot(dayOfWeek())', { bars: week })).toEqual([
            1, 2, 3, 4, 5, 6, 7,
        ]);
    });

    it('gives the hour at the exchange, not at UTC', () => {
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
            expect(runSource('indicator("t")\nplot(hour())', { bars, timeZone: 'UTC' })).toEqual([
                2, 2, 2, 3,
            ]);
        });

        it.each([
            // 02:00 thành 03:00 lúc 07:00 UTC.
            ['forward', Date.UTC(2026, 2, 8), [0, 6.5, 7, 23], [19, 1, 3, 19]],
            // 02:00 lùi về 01:00 lúc 06:00 UTC.
            ['back', Date.UTC(2026, 10, 1), [0, 5.5, 6, 23], [20, 1, 1, 18]],
        ])('is right on both sides of a clock going %s', (_name, midnight, at, hours) => {
            const time = at.map((hour) => midnight + hour * 3_600_000);
            const request = { bars: { time }, timeZone: 'America/New_York' };
            expect(runSource('indicator("t")\nplot(hour())', request)).toEqual(hours);
        });

        it("falls back to the exchange rather than to the machine's own zone", () => {
            expect(runSource('indicator("t")\nplot(hour())', { bars })).toEqual([9, 9, 9, 10]);
        });
    });
});
