import { expect, it } from 'vitest';
import { DIACRITIC } from '../../core/i18n/hardcoded';
import { accountSyncEn, accountSyncVi, type AccountSyncKey } from './accountSync';

const keys = Object.keys(accountSyncVi) as AccountSyncKey[];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

it('same keys and placeholders, and english has no Vietnamese marks', () => {
    expect(Object.keys(accountSyncEn).sort()).toEqual([...keys].sort());
    for (const k of keys) {
        expect(placeholders(accountSyncEn[k]), k).toEqual(placeholders(accountSyncVi[k]));
        expect(accountSyncEn[k], k).not.toMatch(DIACRITIC);
    }
});
