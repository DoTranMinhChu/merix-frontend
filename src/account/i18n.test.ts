import { expect, it } from 'vitest';
import { DIACRITIC } from '@core/i18n/hardcoded';
import { en } from '@core/i18n/en';
import { accountEn, accountVi } from './i18n';

it('same keys, and english has no Vietnamese marks', () => {
    expect(Object.keys(accountEn).sort()).toEqual(Object.keys(accountVi).sort());
    for (const [key, entry] of Object.entries(accountEn))
        expect(typeof entry === 'string' ? entry : entry('FPT', 2), key).not.toMatch(DIACRITIC);
});

it('the catalog every page loads carries none of them', () => {
    const lazy = /^account\.(data\.|signOut(Kept|Anyway|Stay)|changed|reload)/;
    expect(Object.keys(en).filter((key) => lazy.test(key))).toEqual([]);
});
