import { describe, expect, it } from 'vitest';
import { terminalT } from '../i18n';
import type { IndicatorInstance } from './instance';
import { lineNames } from './lines';

const names = (inst: object) => lineNames(inst as IndicatorInstance, 'vi', terminalT('vi'));

describe('lineNames', () => {
    it('gives no name to an indicator that draws no line', () => {
        expect(names({ id: 'v', defId: 'vpvr' })).toEqual([]);
        expect(names({ id: 's', defId: 'sma', plots: { '0': { hidden: true } } })).toEqual([]);
        expect(names({ id: 's', defId: 'sma' })).toEqual(['SMA 20']);
    });
});
