/**
 * Test phần HIỂN THỊ: cùng một dữ liệu, màn hình nói gì.
 *
 * Đây là chỗ lỗi gốc xảy ra — con số tương đối bị in dưới chữ "xác suất tăng" — nên test nhìn
 * vào chính chuỗi HTML người dùng sẽ đọc, không chỉ vào hàm phân loại.
 */
import { describe, expect, it } from 'vitest';
import {
    compactProbabilityHtml,
    forecastPanelHtml,
    meterHtml,
    summaryVerdict,
} from './probabilityView';
import {
    describeHorizon,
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

describe('compactProbabilityHtml (hàng, thẻ, ô ngành)', () => {
    const snap = (o: object) =>
        ({
            targetDefinition: TARGET_ABSOLUTE,
            predictionStatus: 'LIVE',
            validationStatus: 'VALIDATED_PROSPECTIVE',
            probabilityUp: 0.62,
            probabilityNotUp: 0.38,
            abstainReason: null,
            evidence: { ciLow: 1.5, ciHigh: 6.9 },
            ...o,
        }) as never;
    it('không có dòng tuyệt đối và bị từ chối là HAI trạng thái đọc phân biệt được bằng chữ', () => {
        const none = compactProbabilityHtml(t, null);
        const refused = compactProbabilityHtml(
            t,
            snap({
                predictionStatus: 'ABSTAINED',
                probabilityUp: null,
                abstainReason: 'LOW_COVERAGE',
            }),
        );
        expect(text(none)).toMatch(/Chưa có dự báo/);
        expect(text(refused)).toMatch(/Chưa có dự báo/);
        expect(text(refused)).toMatch(/dữ liệu giá còn thiếu nhiều phiên/);
        expect(text(none)).not.toBe(text(refused));
        for (const shown of [text(none), text(refused)]) expect(shown).not.toMatch(/0%|50/);
    });
    it('từ chối không rõ lý do vẫn nói là không rõ lý do', () => {
        const shown = text(
            compactProbabilityHtml(t, snap({ predictionStatus: 'ABSTAINED', probabilityUp: null })),
        );
        expect(shown).toMatch(/chưa rõ lý do/);
    });
    it('chưa đủ cơ sở và không khác 50/50 mang nhãn riêng, số làm mờ', () => {
        const noBasis = compactProbabilityHtml(
            t,
            snap({ validationStatus: 'NOT_VALIDATED', probabilityUp: 0.58 }),
        );
        expect(text(noBasis)).toMatch(/Chưa đủ cơ sở/);
        expect(text(noBasis)).toContain('58%');
        expect(noBasis).toContain('seg weak');
        expect(text(compactProbabilityHtml(t, snap({ probabilityUp: 0.51 })))).toMatch(
            /Không khác đoán 50\/50/,
        );
    });
    it('có tín hiệu hiện vạch đo đậm, số nguyên và hướng nghiêng', () => {
        const html = compactProbabilityHtml(t, snap({}));
        expect(text(html)).toContain('62%');
        expect(text(html)).toContain('Nghiêng về tăng');
        expect(html).toContain('class="seg"');
        expect(text(compactProbabilityHtml(t, snap({ probabilityUp: 0.38 })))).toContain(
            'Nghiêng về không tăng',
        );
    });
    it('snapshot không phải mục tiêu tuyệt đối thì không bao giờ được hiện như xác suất tăng', () => {
        const shown = text(
            compactProbabilityHtml(t, snap({ targetDefinition: TARGET_RELATIVE_SECTOR })),
        );
        expect(shown).not.toContain('62');
    });
});

/**
 * Ô gọn của trang danh sách phải tự nói "bằng chứng không nói về mã này" — bằng CHỮ.
 *
 * Đây là chỗ nguy hiểm nhất của cả task. Người chủ quét danh sách trước và hành động theo một
 * luật duy nhất ("bỏ qua dưới 70%, cân nhắc trên 70%"). Một mã nhỏ đọc 72% ở đây với một huy
 * hiệu sạch sẽ là một quyết định đã xong **trước khi** trang chi tiết kịp nói bằng chứng đo trên
 * nhóm mã khác.
 *
 * Đo được: bỏ câu cảnh báo khỏi `compactProbabilityHtml` mà không có khối test này thì 132/132
 * test vẫn xanh — vì test cũ chỉ gọi thẳng `outOfPopulationNoteHtml`, không kiểm rằng ô gọn
 * thật sự vẽ nó ra.
 */
describe('ô gọn mang cảnh báo ngoài nhóm đo', () => {
    const snapE = (ev: unknown, p = 0.72) =>
        ({
            targetDefinition: TARGET_ABSOLUTE,
            predictionStatus: 'LIVE',
            validationStatus: 'VALIDATED_PROSPECTIVE',
            probabilityUp: p,
            probabilityNotUp: 1 - p,
            abstainReason: null,
            evidence: ev,
        }) as never;

    it('nhánh CÓ TÍN HIỆU — chỗ nguy hiểm nhất — vẫn mang câu cảnh báo', () => {
        const html = compactProbabilityHtml(
            t,
            snapE({ ciLow: 1.5, ciHigh: 6.9, includesThisAsset: false }),
        );
        // Đúng là nhánh "có tín hiệu": vạch đo tô màu nhấn, nhãn là hướng nghiêng.
        expect(html).toContain('class="seg"');
        expect(text(html)).toContain('72%');
        expect(text(html), 'ô gọn không nói gì về việc bằng chứng đo trên nhóm khác').toMatch(
            /không nói về mã này/,
        );
    });

    it('mã TRONG nhóm đo không mang câu đó — khác biệt phải có cả hai chiều', () => {
        const html = compactProbabilityHtml(
            t,
            snapE({ ciLow: 1.5, ciHigh: 6.9, includesThisAsset: true }),
        );
        expect(text(html)).toContain('72%');
        expect(text(html)).not.toMatch(/không nói về mã này/);
    });

    it('nhánh KHÔNG CÓ TÍN HIỆU cũng mang câu đó', () => {
        const html = compactProbabilityHtml(
            t,
            snapE({ ciLow: 1.5, ciHigh: 6.9, includesThisAsset: false }, 0.51),
        );
        expect(text(html)).toMatch(/Không khác đoán 50\/50/);
        expect(text(html)).toMatch(/không nói về mã này/);
    });

    it('chưa biết thì không nói chắc theo chiều nào', () => {
        for (const ev of [{ ciLow: 1.5, ciHigh: 6.9 }, null]) {
            expect(text(compactProbabilityHtml(t, snapE(ev)))).not.toMatch(/không nói về mã này/);
        }
    });
});

/** `null` không bao giờ thành 50% hay 0%: "50%" đứng riêng, hoặc "0%" không có chữ số đứng trước. */
const FAKE_PERCENT = /(?<!\d)(50|0)%/;

describe('meterHtml', () => {
    it('10 nấc, tô round(p·10) nấc, ẩn với trình đọc màn hình', () => {
        const html = meterHtml(0.62, true);
        expect(html.match(/<i/g)).toHaveLength(10);
        expect(html.match(/class="on"/g)).toHaveLength(6);
        expect(html).toContain('aria-hidden="true"');
        expect(html).not.toContain('weak');
    });
    it('không mạnh thì vạch mờ; null là vạch rỗng', () => {
        expect(meterHtml(0.62, false)).toContain('seg weak');
        expect(meterHtml(null, false)).not.toContain('class="on"');
    });
    it('0 < p < 1 không bao giờ tô đủ 10 hay 0 nấc; đúng 0 và 1 thì giữ nguyên', () => {
        const on = (p: number) => (meterHtml(p, true).match(/class="on"/g) ?? []).length;
        expect(on(0.97)).toBe(9);
        expect(on(0.03)).toBe(1);
        expect(on(1)).toBe(10);
        expect(on(0)).toBe(0);
    });
});

describe('summaryVerdict: 4 trạng thái × 2 hướng × tuyệt đối/tương đối', () => {
    const TARGETS = [
        [TARGET_ABSOLUTE, 'Nghiêng về tăng', 'Nghiêng về không tăng'],
        [TARGET_RELATIVE_SECTOR, 'Nghiêng về vượt ngành', 'Nghiêng về kém ngành'],
        [TARGET_RELATIVE_MARKET, 'Nghiêng về vượt thị trường', 'Nghiêng về kém thị trường'],
    ] as const;
    for (const [target, up, notUp] of TARGETS) {
        for (const p of [0.7, 0.3]) {
            it(`${target}, p = ${p}`, () => {
                const row = (o: Partial<HorizonForecast>) =>
                    h({
                        targetDefinition: target,
                        probabilityUp: p,
                        probabilityNotUp: 1 - p,
                        ...o,
                    });
                // Dải của EVIDENCE ≈ 0,082: 0,7 và 0,3 nằm ngoài, 0,52 và 0,48 nằm trong.
                expect(summaryVerdict(t, row({}))).toBe(p > 0.5 ? up : notUp);
                expect(summaryVerdict(t, row({ probabilityUp: p > 0.5 ? 0.52 : 0.48 }))).toBe(
                    'Không khác đoán 50/50',
                );
                expect(summaryVerdict(t, row({ validationStatus: 'NOT_VALIDATED' }))).toBe(
                    'Chưa đủ cơ sở',
                );
                expect(
                    summaryVerdict(
                        t,
                        row({
                            predictionStatus: 'ABSTAINED',
                            probabilityUp: null,
                            probabilityNotUp: null,
                            abstainReason: 'LOW_COVERAGE',
                        }),
                    ),
                ).toBe('Chưa có dự báo');
            });
        }
    }
    it('không có câu nào nói "giảm"', () => {
        for (const [target] of TARGETS) {
            expect(
                summaryVerdict(t, h({ targetDefinition: target, probabilityUp: 0.3 })),
            ).not.toMatch(/giảm/);
        }
    });
});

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
        for (const html of [panel(rows), compactProbabilityHtml(t, rows[0] as never)])
            expect(text(html)).not.toMatch(FAKE_PERCENT);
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
            expect(describeHorizon(t, relative).stateNote).toBe(either);
        }
    });
});
