import { describe, expect, it } from 'vitest';
import { terminalT } from '../i18n';
import type { IndicatorInstance } from './instance';
import { fakeUserHost, output, plot, ready } from './fakeUserHost';
import { lineNames, partName } from './lines';
import { setUserHost } from './user';

const names = (inst: object) => lineNames(inst as IndicatorInstance, 'vi', terminalT('vi'));

describe('lineNames', () => {
    it('gives no name to an indicator that draws no line', () => {
        expect(names({ id: 'v', defId: 'vpvr' })).toEqual([]);
        expect(names({ id: 's', defId: 'sma', plots: { '0': { hidden: true } } })).toEqual([]);
        expect(names({ id: 's', defId: 'sma' })).toEqual(['SMA 20']);
    });

    it('titles of a user indicator are shown as written, not translated', () => {
        const sample = output({ plots: [plot('Upper', [1]), plot('Lower', [1])] });
        setUserHost(fakeUserHost({ 'lib:42': ready({ name: 'Bands', sample }) }).host);
        expect(names({ id: 'u', defId: 'lib:42' })).toEqual(['Bands Upper', 'Bands Lower']);
        expect(names({ id: 'u', defId: 'lib:43' })).toEqual([]);
        expect(partName('Upper', terminalT('vi'), 'plot')).toBe('Dải trên');
        expect(partName('Upper', terminalT('vi'), 'plot', 'lib:42')).toBe('Upper');
        setUserHost(null);
    });
});
