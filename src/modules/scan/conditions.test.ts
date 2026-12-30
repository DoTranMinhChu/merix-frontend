import { expect, it } from 'vitest';
import type { BoardItem } from '@core/api/marketBoard';
import { boardItem } from '@modules/workspace/board/fixture';
import { CONDITIONS, conditionOf, matches } from './conditions';

const cases: Record<string, [yes: Partial<BoardItem>, no: Partial<BoardItem>[]]> = {
    rsi30: [{ rsi14: 29.9 }, [{ rsi14: 30 }, { rsi14: null }]],
    rsi70: [{ rsi14: 70.1 }, [{ rsi14: 70 }, { rsi14: null }]],
    vuot: [{ sma20Cross: 'UP' }, [{ sma20Cross: 'DOWN' }, { sma20Cross: null }]],
    roi: [{ sma20Cross: 'DOWN' }, [{ sma20Cross: 'UP' }, { sma20Cross: null }]],
    dinh: [{ atYearHigh: true }, [{ atYearHigh: false }]],
    day: [{ atYearLow: true }, [{ atYearLow: false }]],
    kl: [{ volumeRatio: 2 }, [{ volumeRatio: 1.99 }, { volumeRatio: null }]],
    mua: [{ foreignNetVnd: 5e9 }, [{ foreignNetVnd: 4.9e9 }, { foreignNetVnd: null }]],
    ban: [{ foreignNetVnd: -5e9 }, [{ foreignNetVnd: -4.9e9 }, { foreignNetVnd: null }]],
    tran: [{ tone: 'CEILING' }, [{ tone: 'UP' }]],
    san: [{ tone: 'FLOOR' }, [{ tone: 'DOWN' }]],
};

it('every condition has its cases', () =>
    expect(CONDITIONS.map(({ id }) => id)).toEqual(Object.keys(cases)));

it.each(CONDITIONS)('$id takes only what it says', (condition) => {
    const [yes, no] = cases[condition.id]!;
    const items = [yes, ...no].map((over, i) => boardItem({ ...over, symbol: `S${i}` }));
    expect(matches(condition, items).map(({ symbol }) => symbol)).toEqual(['S0']);
});

it('a number that decides is written so that it agrees with the condition', () => {
    const written = (id: string, over: Partial<BoardItem>) =>
        CONDITIONS.find((each) => each.id === id)!.figure.write(boardItem(over));
    expect(written('rsi30', { rsi14: 29.88 })).toEqual({ text: '29.88' });
    expect(written('roi', { sma20GapPct: -1.25 })).toEqual({ text: '\u22121.25%' });
    expect(written('dinh', { monthPct: 12.34 })).toEqual({ text: '+12.34%', tone: 'tone-up' });
    expect(written('dinh', { monthPct: null })).toMatchObject({ text: '–' });
});

it('an unknown condition in the address falls back', () =>
    expect(['rsi30', 'mine', 'x', null].map(conditionOf)).toEqual(['rsi30', 'mine', 'kl', 'kl']));
