import { compile, signalsOf } from '@merix/formula';
import { describe, expect, it } from 'vitest';
import { testerT } from '../../i18n/tester';
import { exampleSource } from './example';

describe('the example strategy', () => {
    it.each(['vi', 'en'] as const)('compiles, buys, sells and can be swept in %s', (locale) => {
        const { program, diagnostics } = compile(exampleSource(testerT(locale)));
        expect(diagnostics).toEqual([]);
        expect(signalsOf(program!.lowered)).toEqual(expect.arrayContaining(['BUY', 'SELL']));
        expect(program!.inputs.map(({ name, defaultValue }) => [name, defaultValue])).toEqual([
            ['fast', 10],
            ['slow', 30],
        ]);
    });
});
