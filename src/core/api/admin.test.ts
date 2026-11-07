/**
 * Test cho lop admin.
 *
 * Ba thu duoc kiem o day, vi ca ba deu la cho ma mot loi im lang se tru lau:
 *
 * 1. `JOB_TYPES` khop `contracts/openapi.json` (sinh tu backend) — chep tay giua nhieu noi thi hai
 *    ben lech ma test van xanh.
 * 2. `safeRedirectPath` chan open redirect.
 * 3. `jobNeedsAttention` doc `stats` cua job THANH CONG — phat hien ADR-026.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    JOB_TYPES,
    coverageTone,
    formatNumber,
    formatPublished,
    reconciliationTone,
    jobNeedsAttention,
    jobTypeDescription,
    routeState,
    skillLabel,
    type JobRun,
    type SourceRouteHealth,
} from './admin-types';
import { useTranslations } from '@core/i18n';
import { safeRedirectPath, isSameOrigin } from './session';

const OPENAPI = join(import.meta.dirname, '../../../contracts/openapi.json');

const t = useTranslations('vi');

/**
 * Các giá trị của một schema enum trong hợp đồng sinh từ backend (`contracts/openapi.json`).
 *
 * Đọc JSON đã parse thay vì tách dòng YAML: không còn chỗ nào để một gạch đầu dòng trong
 * `description` bị tính nhầm là giá trị enum. Thiếu schema thì ném lỗi chứ không trả mảng rỗng —
 * một phép đối chiếu với tập rỗng chỉ báo đỏ vì chính nó sai.
 */
function enumValues(schemaName: string): string[] {
    const doc = JSON.parse(readFileSync(OPENAPI, 'utf8'));
    const schema = doc?.components?.schemas?.[schemaName];
    if (!schema)
        throw new Error(`openapi.json khong co schema ${schemaName} (chay: npm run gen:contract)`);
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
        throw new Error(`schema ${schemaName} khong co enum`);
    }
    return schema.enum.map(String);
}

describe('JOB_TYPES', () => {
    it('khop hai chieu voi openapi.json', () => {
        const declared = enumValues('JobType');
        expect(declared.length).toBeGreaterThanOrEqual(10);
        // Hai chieu: thieu o ben nao cung la lech hop dong.
        expect([...JOB_TYPES].sort()).toEqual([...declared].sort());
    });

    it('moi loai job deu co mo ta, o moi ngon ngu', () => {
        // Mot <option> chi co ten SCREAMING_SNAKE buoc nguoi van hanh phai doan.
        for (const locale of ['vi', 'en'] as const) {
            const translate = useTranslations(locale);
            for (const jobType of JOB_TYPES) {
                const described = jobTypeDescription(translate, jobType);
                expect(described, `${locale} thieu mo ta cho ${jobType}`).toBeTruthy();
                // Khoa thieu thi `t` tra `undefined`; mot mo ta bang chinh ma job la mo ta rong.
                expect(described).not.toBe(jobType);
            }
        }
    });

    it('dung SCREAMING_SNAKE theo ADR-019', () => {
        for (const t of JOB_TYPES) expect(t).toMatch(/^[A-Z][A-Z_]*$/);
    });
});

describe('SourceRouteHealth', () => {
    it('khop hai chieu voi schema SourceRouteHealth trong openapi.json', () => {
        const doc = JSON.parse(readFileSync(OPENAPI, 'utf8'));
        const schema = doc?.components?.schemas?.SourceRouteHealth;
        if (!schema) throw new Error('thieu schema SourceRouteHealth (chay: npm run gen:contract)');
        const declared = Object.keys(schema.properties).sort();
        // Mot doi tuong day du theo kieu TypeScript: thieu hay thua khoa deu la loi bien dich.
        const sample: Record<keyof SourceRouteHealth, true> = {
            sourceCode: true,
            capability: true,
            priority: true,
            enabled: true,
            sourceEnabled: true,
            consecutiveFailures: true,
            openUntil: true,
            lastSuccessAt: true,
            lastError: true,
        };
        expect(Object.keys(sample).sort()).toEqual(declared);
        expect(doc.paths['/api/v1/admin/source-health']?.get).toBeTruthy();
    });
});

describe('routeState', () => {
    const now = new Date('2026-11-07T10:00:00Z');
    const base: SourceRouteHealth = {
        sourceCode: 'VCI',
        capability: 'dailyOhlcv',
        priority: 10,
        enabled: true,
        sourceEnabled: true,
        consecutiveFailures: 0,
        openUntil: null,
        lastSuccessAt: '2026-11-07T09:00:00Z',
        lastError: null,
    };

    it('phan biet du nam trang thai', () => {
        expect(routeState({ ...base, sourceEnabled: false }, now)).toBe('sourceDisabled');
        expect(routeState({ ...base, enabled: false }, now)).toBe('disabled');
        expect(routeState({ ...base, openUntil: '2026-11-07T10:05:00Z' }, now)).toBe('open');
        expect(routeState({ ...base, consecutiveFailures: 2 }, now)).toBe('failing');
        expect(routeState({ ...base, lastSuccessAt: null }, now)).toBe('untried');
        expect(routeState(base, now)).toBe('ok');
    });

    it('cau dao da het han khong con la open', () => {
        const r = { ...base, openUntil: '2026-11-07T09:55:00Z', consecutiveFailures: 3 };
        expect(routeState(r, now)).toBe('failing');
    });

    it('a source switched off globally never shows as ok', () => {
        expect(routeState({ ...base, sourceEnabled: false }, now)).toBe('sourceDisabled');
        const r = {
            ...base,
            sourceEnabled: false,
            enabled: false,
            openUntil: '2026-11-07T10:05:00Z',
        };
        expect(routeState(r, now)).toBe('sourceDisabled');
    });

    it('route bi tat thang moi thu', () => {
        const r = { ...base, enabled: false, openUntil: '2026-11-07T10:05:00Z' };
        expect(routeState(r, now)).toBe('disabled');
    });
});

describe('safeRedirectPath', () => {
    it('nhan duong dan noi bo', () => {
        expect(safeRedirectPath('/admin/validation')).toBe('/admin/validation');
        expect(safeRedirectPath('/admin?x=1')).toBe('/admin?x=1');
    });

    it('chan URL tuyet doi — day la open redirect', () => {
        expect(safeRedirectPath('https://site-gia/')).toBe('/admin');
        expect(safeRedirectPath('http://site-gia/')).toBe('/admin');
    });

    it('chan `//host` — dau cheo doi cung la URL tuyet doi', () => {
        // `//evil.com` trong Location header duoc trinh duyet hieu la `https://evil.com`.
        expect(safeRedirectPath('//site-gia/')).toBe('/admin');
    });

    it('chan ky tu dieu khien dung de chen header', () => {
        expect(safeRedirectPath('/admin\r\nSet-Cookie: a=b')).toBe('/admin');
        expect(safeRedirectPath('/admin\\..\\x')).toBe('/admin');
    });

    it('rong hoac null thi ve mac dinh', () => {
        expect(safeRedirectPath(null)).toBe('/admin');
        expect(safeRedirectPath('')).toBe('/admin');
    });
});

function job(over: Partial<JobRun> = {}): JobRun {
    return {
        jobRunId: 1,
        jobType: 'INGEST_PRICE',
        status: 'SUCCEEDED',
        requestedAt: '2026-10-20T09:00:00Z',
        startedAt: '2026-10-20T09:00:01Z',
        finishedAt: '2026-10-20T09:28:24Z',
        attempts: 1,
        stats: null,
        lastError: null,
        ...over,
    };
}

describe('jobNeedsAttention', () => {
    it('keu lên khi job THANH CONG nhung co ma loi — ADR-026', () => {
        // Dung hinh dang cua su co that: 1.754 ma, 1.433 loi, job van SUCCEEDED.
        const c = jobNeedsAttention(
            t,
            job({ stats: { symbols: 1754, failed: 1433, inserted: 321 } }),
        );
        expect(c).toContain('1433');
    });

    it('keu lên khi moi du bao deu abstain', () => {
        // 105/105 abstain tung la mot job "thanh cong" khong ra san pham nao.
        const c = jobNeedsAttention(
            t,
            job({ jobType: 'COMPUTE_FORECAST', stats: { abstained: 105, live: 0 } }),
        );
        expect(c).toContain('abstain');
    });

    it('im lang khi job that su on', () => {
        expect(jobNeedsAttention(t, job({ stats: { inserted: 4918306, failed: 0 } }))).toBeNull();
        expect(jobNeedsAttention(t, job({ stats: { live: 2674, abstained: 105 } }))).toBeNull();
    });

    it('khong keu them khi job da FAILED', () => {
        // Trang thai FAILED da do san; mot canh bao vang ben canh chi lam nhieu.
        expect(jobNeedsAttention(t, job({ status: 'FAILED', stats: { failed: 9 } }))).toBeNull();
    });

    it('khong co stats thi khong doan', () => {
        expect(jobNeedsAttention(t, job({ stats: null }))).toBeNull();
    });

    it('bo qua gia tri khong phai so trong stats', () => {
        // `stats` la JSON tu do; mot chuoi o cho so khong duoc thanh "NaN ma loi".
        expect(jobNeedsAttention(t, job({ stats: { failed: 'nhieu' } }))).toBeNull();
    });
});

describe('skillLabel', () => {
    it('giu dau cua skill am — do la ket luan, khong phai loi', () => {
        // `logistic` do duoc -2,67%: te hon du bao khi hau.
        expect(skillLabel(-2.67)).toBe('-2.67%');
        expect(skillLabel(0.22)).toBe('+0.22%');
    });

    it('null thi tra null, KHONG tra 0%', () => {
        // 0% nghia la "khong hon khi hau" — mot ket luan that, khac han "chua do duoc".
        expect(skillLabel(null)).toBeNull();
        expect(skillLabel(Number.NaN)).toBeNull();
    });

    it('0 van hien thanh 0%', () => {
        expect(skillLabel(0)).toBe('0.00%');
    });
});

describe('isSameOrigin', () => {
    const url = new URL('http://localhost:4322/admin');
    const req = (h: Record<string, string>) => new Request(url, { method: 'POST', headers: h });

    it('nhan Origin cung nguon', () => {
        expect(isSameOrigin(req({ origin: 'http://localhost:4322' }), url)).toBe(true);
    });

    it('tu choi Origin khac nguon', () => {
        // Do duoc truoc khi co ham nay: POST nay di qua va chay handler.
        expect(isSameOrigin(req({ origin: 'https://site-gia.example' }), url)).toBe(false);
    });

    it('tu choi cung host khac cong hoac khac scheme', () => {
        // `url.origin` gom ca scheme va cong, nen hai truong hop nay khac nguon.
        expect(isSameOrigin(req({ origin: 'http://localhost:4321' }), url)).toBe(false);
        expect(isSameOrigin(req({ origin: 'https://localhost:4322' }), url)).toBe(false);
    });

    it('dung Referer khi khong co Origin', () => {
        expect(isSameOrigin(req({ referer: 'http://localhost:4322/admin' }), url)).toBe(true);
        expect(isSameOrigin(req({ referer: 'https://site-gia.example/x' }), url)).toBe(false);
    });

    it('Origin co mat thi KHONG xet Referer nua', () => {
        // Neu khong, mot Origin xau kem mot Referer dep se di qua.
        expect(
            isSameOrigin(
                req({ origin: 'https://site-gia.example', referer: 'http://localhost:4322/admin' }),
                url,
            ),
        ).toBe(false);
    });

    it('khong co ca hai thi tu choi', () => {
        expect(isSameOrigin(req({}), url)).toBe(false);
    });

    it('Referer rac thi tu choi, khong nem loi', () => {
        expect(isSameOrigin(req({ referer: 'khong-phai-url' }), url)).toBe(false);
    });
});

describe('monitor helpers', () => {
    it('maps coverage statuses to badge tones', () => {
        expect(coverageTone('MISSING')).toBe('bad');
        expect(coverageTone('LOW')).toBe('warn');
        expect(coverageTone('OK')).toBe('good');
    });

    it('maps reconciliation statuses to badge tones, a one-sided gap is not an alarm', () => {
        expect(reconciliationTone('DISAGREE')).toBe('bad');
        expect(reconciliationTone('AGREE')).toBe('good');
        expect(reconciliationTone('MISSING_LEFT')).toBe('muted');
        expect(reconciliationTone('MISSING_RIGHT')).toBe('muted');
    });

    it('shows a known publish time to the minute in UTC', () => {
        expect(formatPublished('2026-11-07T09:30:15Z', true)).toEqual({
            text: '2026-11-07 09:30',
            dateOnly: false,
        });
    });

    it('shows a date-only publish time as the Vietnam calendar date with a marker', () => {
        // 00:00 ICT of 7 November is 17:00 UTC of 6 November.
        expect(formatPublished('2026-11-06T17:00:00Z', false)).toEqual({
            text: '2026-11-07',
            dateOnly: true,
        });
    });

    it('returns null for a missing publish time', () => {
        expect(formatPublished(null, false)).toBeNull();
    });

    it('formats numbers and a missing side', () => {
        expect(formatNumber(null)).toBe('—');
        expect(formatNumber(12345.6)).toBe('12,346');
        expect(formatNumber(0.123456789)).toBe('0.123457');
    });
});
