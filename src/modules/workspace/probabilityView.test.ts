/**
 * Test phần HIỂN THỊ: cùng một dữ liệu, màn hình nói gì.
 *
 * Đây là chỗ lỗi gốc xảy ra — con số tương đối bị in dưới chữ "xác suất tăng" — nên test nhìn
 * vào chính chuỗi HTML người dùng sẽ đọc, không chỉ vào hàm phân loại.
 */
import { describe, expect, it } from 'vitest';
import { forecastPanelHtml } from './probabilityView';
import {
    TARGET_ABSOLUTE,
    TARGET_RELATIVE_MARKET,
    TARGET_RELATIVE_SECTOR,
} from '../../core/api/target';
import type { HorizonEvidence, HorizonForecast } from '../../core/api/types';
import { useTranslations } from '@core/i18n';

const t = useTranslations('vi');

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

/**
 * Bang chung mau. Khoang skill rong 5,4 diem ⇒ dai "không có tín hiệu" ≈ 0,0821.
 *
 * Fixture này BẮT BUỘC phải có: không có khoảng tin cậy thì `classify` trả "chưa có cơ sở" —
 * đúng như thiết kế — nên một fixture thiếu nó sẽ làm mọi test "có tín hiệu" đỏ vì một lý do
 * không liên quan đến thứ nó định kiểm.
 */
const EVIDENCE: HorizonEvidence = {
    brierSkill: 4.2,
    ciLow: 1.5,
    ciHigh: 6.9,
    scoredCount: 360,
    independentSessions: 37,
    trialsBefore: 4,
    period: 'validation',
    reliabilityBins: [
        { pLow: 0.5, pHigh: 0.6, n: 200, observedRate: 0.57 },
        { pLow: 0.6, pHigh: 0.7, n: 0, observedRate: null },
    ],
    population: {
        assetLevel: 'STOCK',
        assetCount: 100,
        from: '2018-01-02',
        to: '2020-12-31',
        includesThisAsset: true,
    },
};

function h(over: Partial<HorizonForecast>): HorizonForecast {
    return {
        horizonSessions: 21,
        targetDefinition: TARGET_ABSOLUTE,
        predictionStatus: 'LIVE',
        probabilityUp: 0.62,
        probabilityNotUp: 0.38,
        targetDate: '2026-11-20',
        targetDateProjected: false,
        abstainReason: null,
        validationStatus: 'VALIDATED_PROSPECTIVE',
        dataThrough: '2026-10-23',
        modelVersion: 'equal_ensemble.v1',
        evidence: EVIDENCE,
        ...over,
    };
}

/** `null` không bao giờ thành 50% hay 0%: "50%" đứng riêng, hoặc "0%" không có chữ số đứng trước. */
const FAKE_PERCENT = /(?<!\d)(50|0)%/;

/**
 * Trường hợp FPT thật trên `merix_dev` (20/12): mọi kỳ hạn tuyệt đối bị từ chối, dòng so với
 * ngành có số nhưng chưa kiểm chứng và khoảng dao động vắt qua 0.
 */
const FPT_EVIDENCE: HorizonEvidence = {
    ...EVIDENCE,
    brierSkill: 0.056,
    ciLow: -4.89,
    ciHigh: 5.0,
    scoredCount: 12831,
    independentSessions: 29,
    reliabilityBins: [{ pLow: 0.5, pHigh: 0.6, n: 6400, observedRate: 0.4954 }],
};
function fpt(): HorizonForecast[] {
    const refused = (n: number, reason: HorizonForecast['abstainReason']) =>
        h({
            horizonSessions: n,
            predictionStatus: 'ABSTAINED',
            probabilityUp: null,
            probabilityNotUp: null,
            abstainReason: reason,
            validationStatus: 'NOT_VALIDATED',
            targetDate: null,
            evidence: null,
        });
    return [
        ...[1, 5, 21, 63].map((n) => refused(n, 'TARGET_SESSION_UNKNOWN')),
        refused(252, 'INSUFFICIENT_TRAINING_DATA'),
        ...(
            [
                [1, 0.542],
                [5, 0.524],
                [21, 0.546],
                [63, 0.617],
            ] as const
        ).map(([n, p]) =>
            h({
                horizonSessions: n,
                targetDefinition: TARGET_RELATIVE_SECTOR,
                probabilityUp: p,
                probabilityNotUp: 1 - p,
                validationStatus: 'NOT_VALIDATED',
                evidence: FPT_EVIDENCE,
            }),
        ),
    ];
}

const panel = (forecasts: HorizonForecast[], locale: 'vi' | 'en' = 'vi') =>
    forecastPanelHtml(useTranslations(locale), forecasts);
const cells = (html: string) =>
    [...html.matchAll(/<tr><th scope="row"[^>]*>([^<]*)<\/th>(.*?)<\/tr>/g)].map(
        ([, name, rest]) => [
            name,
            ...[...rest!.matchAll(/<td>([^<]*)<\/td>/g)].map(([, value]) => value),
        ],
    );

describe('ngăn dự báo: bảng', () => {
    it('một dòng mỗi kỳ, giá tăng trước rồi so với ngành; không có dữ liệu thị trường thì không có cột', () => {
        const html = panel([
            h({ horizonSessions: 21 }),
            h({ horizonSessions: 1, probabilityUp: 0.45 }),
            h({
                horizonSessions: 1,
                targetDefinition: TARGET_RELATIVE_SECTOR,
                probabilityUp: 0.58,
            }),
        ]);
        expect(cells(html)).toEqual([
            ['1 phiên', '45%', '58%'],
            ['1 tháng', '62%', '–'],
        ]);
        const head = text(html.slice(html.indexOf('<thead'), html.indexOf('</thead>')));
        expect(head.indexOf('giá tăng')).toBeGreaterThan(-1);
        expect(head.indexOf('hơn ngành')).toBeGreaterThan(head.indexOf('giá tăng'));
        expect(head).not.toContain('thị trường');
        expect(html.match(/<th(?=[\s>])(?![^>]*scope=)/g)).toBeNull();
        // "1 tháng" là 21 phiên, không phải tháng dương lịch.
        expect(html).toContain('title="21 phiên"');
    });
    it('FPT: ô bị từ chối là "–" kèm lý do; 1 năm không có số thì không có dòng; không 50%, không 0%, không "giảm"', () => {
        const html = panel(fpt());
        expect(cells(html)).toEqual([
            ['1 phiên', '–', '54%'],
            ['1 tuần', '–', '52%'],
            ['1 tháng', '–', '55%'],
            ['3 tháng', '–', '62%'],
        ]);
        expect(text(html)).toContain('lịch phiên tới chưa được xác nhận');
        expect(text(html)).not.toContain('chưa đủ dữ liệu nhiều năm');
        expect(text(html.slice(0, html.indexOf('</table>')))).not.toMatch(FAKE_PERCENT);
        expect(text(html)).not.toMatch(/giảm/);
    });
    it('1 năm có số thì có dòng', () => {
        expect(cells(panel([h({ horizonSessions: 252 })]))).toEqual([['1 năm', '62%']]);
    });
    it('xác suất null không bao giờ thành 50% hay 0%', () => {
        const rows = [h({ probabilityUp: null, probabilityNotUp: null })];
        expect(text(panel(rows))).not.toMatch(FAKE_PERCENT);
    });
    it('mọi kỳ bị từ chối: chỉ lý do, không bảng, không nói "thử nghiệm"', () => {
        const html = panel(fpt().slice(0, 5));
        expect(html).not.toContain('<table');
        expect(text(html)).toContain('Không có dự báo cho mã này');
        expect(text(html)).toContain('chưa đủ dữ liệu nhiều năm');
        expect(text(html)).not.toMatch(/Thử nghiệm|%/);
    });
    it('không có dòng nào, hay chỉ có mục tiêu lạ, thì nói chưa có dự báo', () => {
        expect(text(panel([]))).toContain('Chưa có dự báo nào cho mã này');
        expect(text(panel([h({ targetDefinition: 'SOMETHING_NEW' as never })]))).not.toContain(
            '62',
        );
    });
});

describe('ngăn dự báo: đoạn văn', () => {
    const trial = { validationStatus: 'NOT_VALIDATED' } as const;
    const measured: HorizonEvidence = {
        ...EVIDENCE,
        reliabilityBins: [{ pLow: 0.4, pHigh: 0.5, n: 8188, observedRate: 0.478 }],
    };
    it('chưa đủ cơ sở: thử nghiệm, và kết quả đo của ô giá tăng trong 1 tuần', () => {
        const rows = [
            h({ ...trial, horizonSessions: 1, probabilityUp: 0.45, evidence: measured }),
            h({ ...trial, horizonSessions: 5, probabilityUp: 0.47, evidence: measured }),
        ];
        expect(text(panel(rows))).toContain(
            'Thử nghiệm. Chưa đủ cơ sở để tin hơn đoán 50/50: những lần trước đưa ra 40–50% cho 1 tuần, giá tăng thật 48% số lần (8,188 lần).',
        );
        expect(text(panel(rows, 'en'))).toContain('for 1 week, the price really rose 48%');
    });
    it('chỉ dòng so với ngành có số: kết quả đo gọi đúng tên, không nói về giá tăng', () => {
        const shown = text(panel(fpt()));
        expect(shown).toContain('mã mạnh hơn ngành thật 50% số lần (6,400 lần)');
        expect(shown).not.toContain('giá tăng thật');
    });
    it('chưa có bằng chứng, hay mức này chưa có lần nào, thì nói chưa có kết quả đo', () => {
        for (const row of [h({ ...trial, evidence: null }), h({ ...trial, probabilityUp: 0.65 })]) {
            expect(text(panel([row]))).toContain(
                'Thử nghiệm. Chưa đủ cơ sở để tin hơn đoán 50/50, và chưa có kết quả đo.',
            );
        }
    });
    it('một ô chưa đủ cơ sở thì cả bảng là thử nghiệm', () => {
        const shown = text(panel([h({}), h({ ...trial, horizonSessions: 5 })]));
        expect(shown).toContain('Thử nghiệm');
        expect(shown).not.toContain('khác đoán 50/50 một cách rõ ràng');
    });
    it('đã kiểm chứng tiến cứu: nói rõ khác hay còn gần 50/50, không "thử nghiệm", không câu lưu ý', () => {
        const clear = text(panel([h({})]));
        expect(clear).toContain('khác đoán 50/50 một cách rõ ràng');
        const close = text(panel([h({ probabilityUp: 0.55 })]));
        expect(close).toContain('còn quá gần 50/50');
        expect(close).toContain('Kết quả đo: những lần trước đưa ra 50–60% cho 1 tháng');
        for (const shown of [clear, close])
            expect(shown).not.toMatch(/Thử nghiệm|Mới kiểm tra trên số liệu quá khứ/);
    });
    it('chỉ kiểm chứng sơ bộ: luôn có câu lưu ý', () => {
        for (const probabilityUp of [0.62, 0.51])
            expect(
                text(panel([h({ validationStatus: 'VALIDATED_EXPLORATORY', probabilityUp })])),
            ).toMatch(/Mới kiểm tra trên số liệu quá khứ/);
    });
    it('mã ngoài nhóm đo có câu cảnh báo, mã trong nhóm thì không', () => {
        const out = h({
            evidence: {
                ...EVIDENCE,
                population: { ...EVIDENCE.population, includesThisAsset: false },
            },
        });
        expect(text(panel([out]))).toMatch(/không nói về mã này/);
        expect(text(panel([h({})]))).not.toMatch(/không nói về mã này/);
    });
    it('an asset without a price says why', () => {
        const rows = [
            h({
                predictionStatus: 'ABSTAINED',
                probabilityUp: null,
                probabilityNotUp: null,
                abstainReason: 'NO_PRICE_AT_ORIGIN',
            }),
        ];
        expect(text(panel(rows))).toContain('mã không có giá ở phiên gần nhất');
        expect(text(panel(rows, 'en'))).toContain('no price in the latest session');
    });
    it('a relative row without a price names the stock or its benchmark', () => {
        const own = 'mã không có giá ở phiên gần nhất';
        const either = 'mã hoặc chỉ số so sánh không có giá ở phiên gần nhất';
        for (const targetDefinition of [TARGET_RELATIVE_MARKET, TARGET_RELATIVE_SECTOR]) {
            const relative = h({
                horizonSessions: 5,
                targetDefinition,
                predictionStatus: 'ABSTAINED',
                probabilityUp: null,
                probabilityNotUp: null,
                abstainReason: 'NO_PRICE_AT_ORIGIN',
            });
            // Mã vẫn có dự báo giá: chỉ số so sánh mới là bên thiếu giá.
            const shown = text(panel([h({ horizonSessions: 5 }), relative]));
            expect(shown).toContain(either);
            expect(shown).not.toContain(own);
            expect(text(panel([relative]))).toContain(either);
        }
    });
});
