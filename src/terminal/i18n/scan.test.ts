import { describe, expect, it } from 'vitest';
import { DIACRITIC } from '../../core/i18n/hardcoded';
import { editorVi } from './editor';
import { FAILURES, scanEn, scanT, scanVi, waitText, type ScanKey } from './scan';

const keys = Object.keys(scanVi) as ScanKey[];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Mọi mã mà POST, GET của lọc mã và lượt quét trả về. */
const CODES =
    `TOO_MANY_COLUMNS NOTHING_TO_SCAN NOT_CAUSAL SCAN_BUSY SCAN_QUEUE_FULL SIGN_IN_REQUIRED
    signIn PARAMS_LIMIT PARAMS_INVALID RUN_TOO_HEAVY RUN_FAILED RUNNER_UNAVAILABLE BARS_CHANGED
    RATE_LIMITED HEAVY CRASHED FAILED UNAVAILABLE LOST NETWORK ACCOUNT_MISMATCH PROTECTED_ARGUMENT
    PROTECTED_CALLS INDICATOR_NOT_FOUND INDICATOR_REMOVED IMPORT_NOT_FOUND IMPORT_REMOVED
    IMPORT_TOO_LARGE EXTEND_PROTECTED SOURCE_INVALID SOURCE_TOO_LARGE SOURCE_TOO_COMPLEX
    FOREIGN_UNSUPPORTED COMPILER_UNAVAILABLE BAD_REQUEST UNKNOWN`.split(/\s+/);

describe('catalog scan', () => {
    it('same keys', () => {
        expect(Object.keys(scanEn).sort()).toEqual(Object.keys(scanVi).sort());
    });

    it('english has no Vietnamese marks', () => {
        expect(keys.filter((k) => DIACRITIC.test(scanEn[k]))).toEqual([]);
    });

    it('same placeholders', () => {
        for (const k of keys) expect(placeholders(scanEn[k]), k).toEqual(placeholders(scanVi[k]));
    });

    it('promises nothing and advises nothing', () => {
        const vi = /dự báo|xác suất|khuyến nghị|nên mua|tín hiệu mua/i;
        const en = /forecast|predict|probabilit|recommend|should buy|buy signal/i;
        expect(keys.filter((k) => vi.test(scanVi[k]) || en.test(scanEn[k]))).toEqual([]);
    });

    it('every refusal has words, here or in the editor catalog', () => {
        for (const code of CODES) {
            const key = FAILURES[code]!;
            expect(key in scanVi || key in editorVi, code).toBe(true);
        }
    });

    it('fills params and keeps the missing ones visible', () => {
        const t = scanT('vi');
        expect(t('scan.progress', { done: 3, total: 9 })).toBe('Đã tính 3/9 mã');
        expect(t('scan.progress', { done: 3 })).toBe('Đã tính 3/{total} mã');
    });

    it('a wait is told in a unit people read', () => {
        const t = scanT('vi');
        expect(waitText(40, t)).toBe('Thử lại sau 40 giây.');
        expect(waitText(61, t)).toBe('Thử lại sau 2 phút.');
        expect(waitText(80_000, t)).toBe('Thử lại sau 23 giờ.');
    });
});
