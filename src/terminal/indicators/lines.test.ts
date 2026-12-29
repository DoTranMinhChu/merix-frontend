import { afterEach, describe, expect, it } from 'vitest';
import { terminalT } from '../i18n';
import type { IndicatorInstance } from './instance';
import { fakeUserHost, ready } from './fakeUserHost';
import { lineNames, partName } from './lines';
import { setUserHost } from './user';

const names = (inst: object, ...titles: string[]) =>
    lineNames(
        inst as IndicatorInstance,
        titles.map((title) => ({ title })),
        'vi',
        terminalT('vi'),
    );

describe('lineNames', () => {
    afterEach(() => setUserHost(null));

    it('a single line carries only the name of its indicator', () => {
        expect(names({ id: 'v', defId: 'vpvr' })).toEqual([]);
        expect(names({ id: 's', defId: 'sma' }, 'SMA')).toEqual(['SMA 20']);
        expect(names({ id: 'b', defId: 'bbands' }, 'Upper', 'Lower')).toEqual([
            'BB 20 2 Dải trên',
            'BB 20 2 Dải dưới',
        ]);
    });

    it('titles of a user indicator are shown as written, not translated', () => {
        setUserHost(fakeUserHost({ 'lib:42': ready({ name: 'Bands' }) }).host);
        expect(names({ id: 'u', defId: 'lib:42' }, 'Upper', 'Lower')).toEqual([
            'Bands Upper',
            'Bands Lower',
        ]);
        expect(partName('Upper', terminalT('vi'), 'plot')).toBe('Dải trên');
        expect(partName('Upper', terminalT('vi'), 'plot', 'lib:42')).toBe('Upper');
    });
});
