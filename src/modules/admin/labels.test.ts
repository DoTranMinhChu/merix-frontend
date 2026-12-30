import { expect, it } from 'vitest';
import { codeName } from './labels';

it('names known codes and shows an unknown one as it is', () => {
    expect(codeName('vi', 'alertCode', 'SOURCE_STALE')).toBe('Nguồn đứng yên');
    expect(codeName('en', 'capability', 'dailyOhlcv')).toBe('Daily prices');
    expect(codeName('vi', 'alertCode', 'SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(codeName('vi', 'alertCode', 'constructor')).toBe('constructor');
});
