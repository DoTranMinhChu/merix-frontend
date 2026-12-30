import { expect, it } from 'vitest';
import { codeName, vnTime } from './labels';

it('names known codes and shows an unknown one as it is', () => {
    expect(codeName('vi', 'alertCode', 'SOURCE_STALE')).toBe('Nguồn đứng yên');
    expect(codeName('en', 'capability', 'dailyOhlcv')).toBe('Daily prices');
    expect(codeName('vi', 'alertCode', 'SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(codeName('vi', 'alertCode', 'constructor')).toBe('constructor');
});

it('writes Vietnam time whatever the server time zone is', () => {
    expect(vnTime('vi', '2026-12-30T18:05:00Z')).toBe('31/12/2026 01:05');
    expect(vnTime('en', '2026-12-30T18:05:00.123456Z')).toBe('12/31/2026 01:05');
    expect(vnTime('vi', 'soon')).toBe('soon');
});
