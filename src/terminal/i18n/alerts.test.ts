import { describe, expect, it } from 'vitest';
import { DIACRITIC } from '../../core/i18n/hardcoded';
import { alertErrorText, alertsEn, alertsT, alertsVi, type AlertsKey } from './alerts';

const keys = Object.keys(alertsVi) as AlertsKey[];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Mọi mã ở hợp đồng của `POST`, `PATCH`, `DELETE /me/alerts`, của proxy, và của trình duyệt. */
const ERRORS = `ALERT_LIMIT ALERT_DUPLICATE ALERT_INVALID BASIS_CHANGED BARS_CHANGED NOT_CAUSAL
    ALERT_LEVEL_CUMULATIVE PARAMS_INVALID PARAMS_LIMIT RUN_TOO_HEAVY RUN_FAILED RUNNER_UNAVAILABLE RATE_LIMITED
    PROTECTED_ARGUMENT PROTECTED_CALLS TEXT_INVALID SOURCE_TOO_LARGE SOURCE_INVALID
    SOURCE_TOO_COMPLEX FOREIGN_UNSUPPORTED IMPORT_NOT_FOUND IMPORT_REMOVED IMPORT_TOO_LARGE
    EXTEND_PROTECTED BAD_REQUEST NOT_FOUND INDICATOR_NOT_FOUND INDICATOR_REMOVED SIGN_IN_REQUIRED
    UNAUTHORIZED signIn ACCOUNT_MISMATCH NETWORK TIMEOUT BACKEND_UNREACHABLE
    BAD_GATEWAY`.split(/\s+/);

describe('catalog alerts', () => {
    it('same keys and placeholders', () => {
        expect(Object.keys(alertsEn).sort()).toEqual(Object.keys(alertsVi).sort());
        for (const k of keys) {
            expect(placeholders(alertsEn[k]), k).toEqual(placeholders(alertsVi[k]));
        }
    });

    it('english has no Vietnamese marks', () => {
        expect(keys.filter((k) => DIACRITIC.test(alertsEn[k]))).toEqual([]);
    });

    it('never promises anything about prices', () => {
        const forbidden = /dự báo|xác suất|khuyến nghị|nên mua|tín hiệu mua|forecast|probabilit/i;
        expect(keys.filter((k) => forbidden.test(alertsVi[k] + alertsEn[k]))).toEqual([]);
    });

    it('every error the server can answer has words of its own', () => {
        for (const locale of ['vi', 'en'] as const) {
            const unknown = alertErrorText({ code: 'NEW_CODE' }, locale);
            expect(unknown).toContain('NEW_CODE');
            for (const code of ERRORS) {
                const text = alertErrorText({ code }, locale);
                expect(text, code).not.toContain(code);
                expect(text.length, code).toBeGreaterThan(10);
            }
        }
        expect(alertErrorText({ code: 'RATE_LIMITED', retryAfter: 90 }, 'vi')).toContain('2 phút');
    });

    it('fills params and keeps the missing ones visible', () => {
        const key = 'alerts.is.CROSS_UP';
        expect(alertsT('vi')(key, { what: 'RSI', level: 70 })).toBe('RSI cắt lên 70');
        expect(alertsT('en')(key, { what: 'RSI' })).toBe('RSI crosses above {level}');
    });
});
