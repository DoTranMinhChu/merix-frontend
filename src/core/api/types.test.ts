/**
 * Test cac rang buoc nghiep vu o phia frontend, va doi chieu kieu voi hop dong OpenAPI sinh tu backend.
 *
 * # Vi sao frontend can test rieng cho nhung dieu nay
 *
 * Backend da bao dam `probabilityNotUp = 1 - probabilityUp` va `null` khi abstain. Nhung cach
 * **hien thi** chung lai la quyet dinh cua frontend, va do la cho rang buoc de bi pha nhat:
 * mot `?? 0` hay `|| 50` vo tinh se bien "khong biet" thanh mot con so.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    STALE_LAG_DAYS,
    formatProbability,
    horizonLabel,
    requiresWarning,
    type ValidationStatus,
} from './types';
import {
    TARGET_ABSOLUTE,
    TARGET_KEYS,
    TARGET_RELATIVE_MARKET,
    TARGET_RELATIVE_SECTOR,
} from './target';
import { LOCALES, useTranslations } from '@core/i18n';
import { vi } from '@core/i18n/vi';
import { en } from '@core/i18n/en';

const t = useTranslations('vi');

/** Catalog của từng locale, để kiểm "mọi giá trị enum đều có nhãn **ở mọi ngôn ngữ**". */
const CATALOGS: Record<(typeof LOCALES)[number], Record<string, unknown>> = { vi, en };

const openapi = JSON.parse(
    readFileSync(
        fileURLToPath(new URL('../../../contracts/openapi.json', import.meta.url)),
        'utf8',
    ),
);

/**
 * Các giá trị của một schema enum trong hợp đồng sinh từ backend (`contracts/openapi.json`).
 *
 * Thiếu schema hoặc enum rỗng thì ném lỗi chứ không trả mảng rỗng: một phép đối chiếu với tập
 * rỗng không còn là đối chiếu — nó chỉ báo đỏ vì chính nó sai.
 */
function enumValues(name: string): string[] {
    const schema = openapi?.components?.schemas?.[name];
    if (!schema)
        throw new Error(`openapi.json không có schema ${name} (chạy: npm run gen:contract)`);
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
        throw new Error(`schema ${name} có enum rỗng`);
    }
    return schema.enum.map(String);
}

describe('formatProbability', () => {
    it('null KHÔNG được hiện thành 0% hay 50%', () => {
        // Day la rang buoc trung tam: 50% la mot du bao CO NOI DUNG (can bang that), khac han
        // "khong biet". Tra null de cho goi phai tu quyet dinh cach noi.
        expect(formatProbability(null)).toBeNull();
    });

    it('giá trị không hữu hạn cũng trả null', () => {
        expect(formatProbability(Number.NaN)).toBeNull();
        expect(formatProbability(Number.POSITIVE_INFINITY)).toBeNull();
    });

    it('làm tròn một chữ số thập phân', () => {
        expect(formatProbability(0.5219954695)).toBe('52.2%');
        expect(formatProbability(0)).toBe('0.0%');
        expect(formatProbability(1)).toBe('100.0%');
    });

    it('0 thực sự khác null', () => {
        // Mot mo hinh phat p = 0.00001 (bien kep) khong giong mot mo hinh khong phat gi.
        expect(formatProbability(0.00001)).toBe('0.0%');
        expect(formatProbability(null)).toBeNull();
    });
});

describe('requiresWarning', () => {
    it('chỉ VALIDATED_PROSPECTIVE được miễn cảnh báo', () => {
        expect(requiresWarning('VALIDATED_PROSPECTIVE')).toBe(false);
        for (const s of [
            'NOT_VALIDATED',
            'BASELINE_ONLY',
            'VALIDATED_EXPLORATORY',
            'DEGRADED',
        ] as ValidationStatus[]) {
            expect(requiresWarning(s)).toBe(true);
        }
    });
});

describe('horizonLabel', () => {
    it('luôn ghi rõ số PHIÊN', () => {
        // "1 thang" khong phai mot thang duong lich. Khong ghi so phien la mo duong cho hieu sai.
        expect(horizonLabel(t, 21)).toContain('21 phiên');
        expect(horizonLabel(t, 252)).toContain('252 phiên');
    });

    it('kỳ hạn lạ không có nhãn sẵn thì vẫn hiện được', () => {
        expect(horizonLabel(t, 7)).toBe('7 phiên');
    });

    it('mỗi kỳ hạn của MERIX đều có nhãn tiếng Việt', () => {
        for (const h of [1, 5, 21, 63, 252]) {
            expect(horizonLabel(t, h)).toMatch(/[A-Za-zÀ-ỹ]/);
            expect(horizonLabel(t, h)).toContain(`${h} phiên`);
        }
    });

    /**
     * Số phiên phải ghi theo locale đang xem, không theo locale mặc định.
     *
     * Đây là chỗ một bản dịch dễ "xong một nửa": nhãn `1 tuần` dịch thành `1 week`, còn phần
     * `(21 phiên)` thì không, vì nó sinh ra từ một template khác.
     */
    it('bản tiếng Anh không còn chữ "phiên"', () => {
        const en = useTranslations('en');
        expect(horizonLabel(en, 21)).toContain('21 sessions');
        expect(horizonLabel(en, 21)).not.toContain('phiên');
        expect(horizonLabel(en, 7)).toBe('7 sessions');
    });
});

describe('đối chiếu với contracts/openapi.json', () => {
    /**
     * Mọi giá trị enum của hợp đồng phải có nhãn **ở mọi ngôn ngữ**.
     *
     * Trước ADR-035 phép kiểm này đọc một bảng `Record<Status, string>` trong TypeScript, nên nó
     * chỉ chứng minh được *một* ngôn ngữ có nhãn. Giờ nhãn nằm trong catalog, và phép kiểm duyệt
     * **từng locale** — thêm một trạng thái ở backend mà chỉ dịch tiếng Việt sẽ đỏ ở đây, thay vì
     * hiện ra dưới dạng một ô trống trên bản tiếng Anh.
     */
    function expectLabelled(prefix: string, values: string[]) {
        for (const [code, catalog] of Object.entries(CATALOGS)) {
            for (const value of values) {
                const key = `${prefix}.${value}`;
                const entry = catalog[key];
                expect(typeof entry, `${code} thiếu khoá \`${key}\``).toBe('string');
                expect(
                    (entry as string).trim().length,
                    `${code}: \`${key}\` để trống`,
                ).toBeGreaterThan(0);
            }
        }
    }

    it('ValidationStatus khớp hợp đồng và có nhãn ở mọi ngôn ngữ', () => {
        expectLabelled('validation', enumValues('ValidationStatus'));
    });

    it('AbstainReason khớp hợp đồng và có nhãn ở mọi ngôn ngữ', () => {
        expectLabelled('abstain', enumValues('AbstainReason'));
    });

    it('TargetDefinition khớp hợp đồng', () => {
        // Truong dau de cua ca he: no noi con so dang tra loi cau hoi nao. Hop dong tung khai no
        // la chuoi tu do, nen mot lan doi ten o backend khong lam gi do — phep so hinh dang cua
        // `check:contract` khong thay gi doi, va ba literal duoi day van "hop le" ve kieu.
        const want = enumValues('TargetDefinition').sort();
        expect(Object.keys(TARGET_KEYS).sort(), 'TARGET_KEYS lệch hợp đồng').toEqual(want);
        expect(
            [TARGET_ABSOLUTE, TARGET_RELATIVE_MARKET, TARGET_RELATIVE_SECTOR].sort(),
            'hạng mục tiêu trong target.ts lệch hợp đồng',
        ).toEqual(want);
    });

    it('mỗi mục tiêu có đủ bốn nhãn, ở mọi ngôn ngữ', () => {
        for (const [code, catalog] of Object.entries(CATALOGS)) {
            for (const { prefix } of Object.values(TARGET_KEYS)) {
                for (const field of ['name', 'question', 'headline', 'complement']) {
                    const key = `${prefix}.${field}`;
                    expect(typeof catalog[key], `${code} thiếu khoá \`${key}\``).toBe('string');
                }
            }
        }
    });

    it('AssetLevel khớp hợp đồng và có nhãn ở mọi ngôn ngữ', () => {
        expectLabelled('level', enumValues('AssetLevel'));
    });
});

describe('ngưỡng dữ liệu cũ', () => {
    it('đường và đủ nhỏ để phát hiện được trễ thực tế', () => {
        expect(STALE_LAG_DAYS).toBeGreaterThan(0);
        // Nghi Tet dai nhat o VN khoang 9 ngay lich. Nguong tren muc do se khong bao gio bao.
        expect(STALE_LAG_DAYS).toBeLessThanOrEqual(10);
    });
});
