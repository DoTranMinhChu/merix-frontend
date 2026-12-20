/**
 * Test phần HIỂN THỊ: cùng một dữ liệu, màn hình nói gì.
 *
 * Đây là chỗ lỗi gốc xảy ra — con số tương đối bị in dưới chữ "xác suất tăng" — nên test nhìn
 * vào chính chuỗi HTML người dùng sẽ đọc, không chỉ vào hàm phân loại.
 */
import { describe, expect, it } from 'vitest';
import {
    compactProbabilityHtml,
    forecastBoardHtml,
    forecastSummaryHtml,
    meterHtml,
    probabilityBodyHtml,
    reliabilityPanelHtml,
    summaryVerdict,
} from './probabilityView';
import {
    DEFAULT_HORIZON,
    TARGET_ABSOLUTE,
    TARGET_RELATIVE_MARKET,
    TARGET_RELATIVE_SECTOR,
} from '../../core/api/target';
import type { ForecastResponse, HorizonEvidence, HorizonForecast } from '../../core/api/types';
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
        abstainReason: null,
        validationStatus: 'VALIDATED_PROSPECTIVE',
        dataThrough: '2026-10-23',
        modelVersion: 'equal_ensemble.v1',
        evidence: EVIDENCE,
        ...over,
    };
}
function fc(horizons: HorizonForecast[]): ForecastResponse {
    return {
        asset: { level: 'STOCK', symbol: 'FPT', name: 'FPT', exchange: 'HOSE' },
        asOf: '2026-10-23',
        dataThrough: '2026-10-23',
        modelVersion: 'equal_ensemble.v1',
        validationStatus: 'VALIDATED_PROSPECTIVE',
        disclaimer: '',
        horizons,
    };
}

describe('probabilityBodyHtml: mục tiêu', () => {
    it('chỉ có dòng tương đối thì KHÔNG có chữ "xác suất tăng" và không hiện con số làm xác suất tăng', () => {
        const html = probabilityBodyHtml(
            t,
            fc([
                h({
                    targetDefinition: TARGET_RELATIVE_SECTOR,
                    probabilityUp: 0.6,
                    probabilityNotUp: 0.4,
                }),
            ]),
            21,
        );
        expect(text(html).toLowerCase()).not.toContain('xác suất tăng');
        expect(text(html)).toMatch(/Chưa có dự báo tuyệt đối/);
    });
    it('dòng tuyệt đối là mặc định dù dòng tương đối đứng trước trong mảng', () => {
        const html = probabilityBodyHtml(
            t,
            fc([
                h({
                    targetDefinition: TARGET_RELATIVE_SECTOR,
                    probabilityUp: 0.31,
                    probabilityNotUp: 0.69,
                }),
                h({
                    targetDefinition: TARGET_ABSOLUTE,
                    probabilityUp: 0.62,
                    probabilityNotUp: 0.38,
                }),
            ]),
            21,
        );
        const main = html.split('relative-block')[0];
        expect(text(main)).toContain('62,0%');
        expect(text(main)).toMatch(/Xác suất tăng/);
        expect(text(main)).not.toContain('31,0%');
    });
    it('phần tương đối nằm trong khối riêng, có nhãn, và không dùng chữ "tăng"', () => {
        const html = probabilityBodyHtml(
            t,
            fc([
                h({}),
                h({
                    targetDefinition: TARGET_RELATIVE_MARKET,
                    probabilityUp: 0.7,
                    probabilityNotUp: 0.3,
                }),
                h({
                    targetDefinition: TARGET_RELATIVE_SECTOR,
                    probabilityUp: 0.2,
                    probabilityNotUp: 0.8,
                }),
            ]),
            21,
        );
        const [, rel] = html.split('relative-block');
        expect(rel).toBeDefined();
        expect(text(rel).toLowerCase()).not.toContain('tăng');
        expect(text(rel)).toContain('So với thị trường');
        expect(text(rel)).toContain('So với ngành');
        expect(text(rel)).toContain('70,0%');
    });
    it('chỉ hiện dòng của kỳ hạn đang chọn', () => {
        const html = probabilityBodyHtml(
            t,
            fc([h({}), h({ horizonSessions: 5, probabilityUp: 0.9, probabilityNotUp: 0.1 })]),
            21,
        );
        expect(text(html)).not.toContain('90,0%');
    });
});

describe('probabilityBodyHtml: ba trạng thái', () => {
    it('từ chối', () => {
        const html = probabilityBodyHtml(
            t,
            fc([
                h({
                    predictionStatus: 'ABSTAINED',
                    abstainReason: 'LOW_COVERAGE',
                    probabilityUp: null,
                    probabilityNotUp: null,
                }),
            ]),
            21,
        );
        expect(text(html)).toMatch(/Chưa có dự báo/);
        expect(text(html)).toMatch(/dữ liệu giá còn thiếu nhiều phiên/);
        expect(html).not.toContain('probability-gauge');
    });
    it('chưa có cơ sở — có hiện con số nhưng không vẽ đồng hồ đo', () => {
        const html = probabilityBodyHtml(
            t,
            fc([
                h({
                    validationStatus: 'NOT_VALIDATED',
                    probabilityUp: 0.58,
                    probabilityNotUp: 0.42,
                }),
            ]),
            21,
        );
        expect(text(html)).toMatch(/Chưa đủ cơ sở/);
        expect(html).not.toContain('probability-gauge');
        expect(text(html)).toContain('58,0%');
    });
    it('không có tín hiệu', () => {
        const html = probabilityBodyHtml(
            t,
            fc([
                h({
                    validationStatus: 'VALIDATED_EXPLORATORY',
                    probabilityUp: 0.51,
                    probabilityNotUp: 0.49,
                }),
            ]),
            21,
        );
        expect(text(html)).toMatch(/Không khác đoán 50\/50/);
        expect(html).not.toContain('probability-gauge');
    });
    it('có tín hiệu thì vẽ đồng hồ', () => {
        expect(probabilityBodyHtml(t, fc([h({})]), 21)).toContain('probability-gauge');
    });
    it('hai lý do từ chối mới (NO_PARENT_SERIES, TARGET_AXIS_MISMATCH) có lời giải thích', () => {
        for (const r of ['NO_PARENT_SERIES', 'TARGET_AXIS_MISMATCH'] as const) {
            const html = probabilityBodyHtml(
                t,
                fc([
                    h({}),
                    h({
                        targetDefinition: TARGET_RELATIVE_SECTOR,
                        predictionStatus: 'ABSTAINED',
                        abstainReason: r,
                        probabilityUp: null,
                        probabilityNotUp: null,
                    }),
                ]),
                21,
            );
            expect(text(html)).not.toContain('undefined');
            expect(text(html)).toMatch(r === 'NO_PARENT_SERIES' ? /để so sánh/ : /lệch ngày/);
        }
    });
    it('lỗi tải dữ liệu hiện thông điệp lỗi, không hiện 50%', () => {
        const html = probabilityBodyHtml(t, null, 21, 'Đang tải dự báo…');
        expect(text(html)).toContain('Đang tải dự báo…');
        expect(text(html)).not.toContain('50');
    });
    it('thoát HTML trong chuỗi từ API', () => {
        const html = probabilityBodyHtml(
            t,
            fc([h({ modelVersion: '<img src=x onerror=alert(1)>' })]),
            21,
        );
        expect(html).not.toContain('<img');
    });
});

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
 * Bản thiết kế §10: bằng chứng nằm CẠNH con số.
 *
 * "Cạnh" ở đây là một ràng buộc kiểm được, không phải một cách nói: khối bằng chứng phải nằm
 * trong cùng một lần render với đồng hồ, và phải đứng TRƯỚC phần chú thích mô hình — tức trong
 * tầm mắt khi người dùng đọc con số, không phải ở cuối trang nơi không ai cuộn tới.
 */
describe('bằng chứng nằm cạnh con số', () => {
    it('khối bằng chứng đi ngay sau đồng hồ, trước chú thích mô hình', () => {
        const html = probabilityBodyHtml(t, fc([h({})]), 21);
        const iGauge = html.indexOf('probability-gauge');
        const iEvidence = html.indexOf('class="evidence"');
        const iNote = html.indexOf('model-note');
        expect(iGauge).toBeGreaterThan(-1);
        expect(iEvidence, 'không có khối bằng chứng cạnh con số').toBeGreaterThan(iGauge);
        expect(iNote, 'bằng chứng bị đẩy xuống sau chú thích mô hình').toBeGreaterThan(iEvidence);
    });

    it('người xem một mã ngoài nhóm đã đo thấy cảnh báo bằng CHỮ, ngay cạnh con số', () => {
        const outOfPopulation = probabilityBodyHtml(
            t,
            fc([
                h({
                    evidence: {
                        ...EVIDENCE,
                        population: { ...EVIDENCE.population, includesThisAsset: false },
                    },
                }),
            ]),
            21,
        );
        expect(text(outOfPopulation)).toMatch(/không nói về mã này/);
        expect(text(outOfPopulation)).toContain('100');
        expect(text(outOfPopulation)).toContain('2018-01-02');
        // Mã trong nhóm thì KHÔNG được mang câu cảnh báo đó.
        expect(text(probabilityBodyHtml(t, fc([h({})]), 21))).not.toMatch(/không nói về mã này/);
    });

    it('ô rỗng của đường hiệu chỉnh đi qua tầng hiển thị vẫn là ô rỗng', () => {
        const html = probabilityBodyHtml(t, fc([h({})]), 21);
        expect(html).toContain('data-bin="0.6-0.7" data-empty="true"');
        expect(html).toContain('data-bin="0.5-0.6" data-empty="false"');
    });

    it('không có bằng chứng thì nói là chưa có, và con số KHÔNG được gọi là tín hiệu', () => {
        const html = probabilityBodyHtml(t, fc([h({ evidence: null })]), 21);
        expect(text(html)).toMatch(/Chưa có bằng chứng đo được/);
        expect(html).not.toContain('probability-gauge');
        expect(text(html)).toMatch(/Chưa đủ cơ sở/);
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

describe('ô tóm tắt', () => {
    it('FPT: tuyệt đối bị từ chối thì nói về dòng so với ngành, gọi tên nó, không dùng chữ "tăng"', () => {
        const shown = text(forecastSummaryHtml(t, fpt(), 5));
        expect(shown).toContain('So với ngành');
        expect(shown).toContain('Chưa đủ cơ sở');
        expect(shown).toContain('Thử nghiệm');
        expect(shown).toContain('52%');
        expect(shown).toContain('5/10');
        expect(shown).toContain('lịch phiên tới chưa được xác nhận');
        expect(shown).not.toMatch(FAKE_PERCENT);
        expect(shown).not.toMatch(/giảm/);
        expect(shown).not.toMatch(/tăng/);
    });
    it('FPT 1 năm: không có dòng nào để thay thì nói chưa có dự báo kèm lý do, không câu tần suất', () => {
        const shown = text(forecastSummaryHtml(t, fpt(), 252));
        expect(shown).toContain('Chưa có dự báo');
        expect(shown).toContain('chưa đủ dữ liệu nhiều năm');
        expect(shown).not.toContain('/10');
        expect(shown).not.toContain('%');
    });
    it('dòng tuyệt đối có số thì tóm tắt nói về nó, kèm câu tần suất', () => {
        const shown = text(
            forecastSummaryHtml(
                t,
                [h({}), h({ targetDefinition: TARGET_RELATIVE_SECTOR, probabilityUp: 0.3 })],
                21,
            ),
        );
        expect(shown).toContain('Nghiêng về tăng');
        expect(shown).toContain('Khoảng 6/10 lần giá tăng');
        expect(shown).not.toContain('ngành');
    });
    it('xác suất null không bao giờ thành 50% hay 0%', () => {
        const rows = [h({ probabilityUp: null, probabilityNotUp: null })];
        for (const html of [
            forecastSummaryHtml(t, rows, 21),
            forecastBoardHtml(t, rows, 21),
            reliabilityPanelHtml(t, rows[0]),
            compactProbabilityHtml(t, rows[0] as never),
        ]) {
            expect(text(html)).not.toMatch(FAKE_PERCENT);
        }
    });
});

describe('bảng dự báo', () => {
    const rows = fpt();
    const html = forecastBoardHtml(t, rows, DEFAULT_HORIZON);

    it('một dòng cho mỗi kỳ hạn có mặt, dòng mặc định được chọn', () => {
        expect(html.match(/<tr aria-selected/g)).toHaveLength(5);
        expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
        expect(html).toMatch(
            new RegExp(
                `aria-selected="true"><th scope="row"><button type="button" data-horizon="${DEFAULT_HORIZON}"`,
            ),
        );
    });
    it('có caption, mọi th có scope', () => {
        expect(html).toContain('<caption');
        expect(html.match(/<th(?=[\s>])(?![^>]*scope=)/g)).toBeNull();
    });
    it('cột "Giá tăng" trước, rồi cột so với ngành; không có cột thị trường khi không có dữ liệu', () => {
        const head = text(html.slice(html.indexOf('<thead'), html.indexOf('</thead>')));
        expect(head.indexOf('Giá tăng')).toBeGreaterThan(-1);
        expect(head.indexOf('Vượt ngành')).toBeGreaterThan(head.indexOf('Giá tăng'));
        expect(head).not.toContain('Vượt thị trường');
    });
    it('FPT: mọi ô tuyệt đối nói chưa có dự báo kèm lý do; không 50%, không 0%, không "giảm"', () => {
        const shown = text(html);
        expect(shown.match(/Chưa có dự báo/g)).toHaveLength(5);
        expect(shown).toContain('lịch phiên tới chưa được xác nhận');
        expect(shown).toContain('chưa đủ dữ liệu nhiều năm');
        expect(shown).toContain('62%');
        expect(shown).not.toMatch(FAKE_PERCENT);
        expect(shown).not.toMatch(/giảm/);
    });
});

describe('khung độ tin cậy', () => {
    it('có ô tương ứng: hai thanh, số lần và nhóm mã, kết luận, 7 dòng chi tiết', () => {
        const shown = reliabilityPanelHtml(t, h({ probabilityUp: 0.55, probabilityNotUp: 0.45 }));
        expect(text(shown)).toContain('Hệ thống nói 50–60%');
        expect(text(shown)).toContain('Thực tế xảy ra 57%');
        expect(text(shown)).toContain('(200 lần, trên nhóm 100 mã)');
        expect(text(shown)).toContain('Không khác 50/50');
        expect(text(shown)).toContain('Chi tiết kỹ thuật');
        const details = shown.slice(shown.indexOf('<details'));
        expect(details.match(/<tr/g)).toHaveLength(7);
        expect(text(details)).toContain('4,2');
        expect(shown).toContain('<caption');
    });
    it('ô có n = 0 nói chưa có lần nào', () => {
        const shown = text(reliabilityPanelHtml(t, h({ probabilityUp: 0.65 })));
        expect(shown).toContain('Chưa có lần nào ở mức này');
        expect(shown).not.toContain('Thực tế xảy ra');
    });
    it('chưa có bằng chứng thì nói chưa đo', () => {
        const shown = text(reliabilityPanelHtml(t, h({ evidence: null })));
        expect(shown).toContain('Chưa đo');
        expect(shown).not.toContain('Hệ thống nói');
    });
    it('mã ngoài nhóm đo có câu cảnh báo, mã trong nhóm thì không', () => {
        const out = h({
            evidence: {
                ...EVIDENCE,
                population: { ...EVIDENCE.population, includesThisAsset: false },
            },
        });
        expect(text(reliabilityPanelHtml(t, out))).toMatch(/không nói về mã này/);
        expect(text(reliabilityPanelHtml(t, h({})))).not.toMatch(/không nói về mã này/);
    });
    it('dòng so với ngành: khung gọi tên mục tiêu, để không ai đọc nó là "giá tăng"', () => {
        const shown = text(reliabilityPanelHtml(t, fpt()[6]));
        expect(shown).toMatch(/^\s*So với ngành/);
        expect(text(reliabilityPanelHtml(t, h({})))).not.toContain('So với');
    });
    it('nhãn mức theo bốn trạng thái', () => {
        expect(text(reliabilityPanelHtml(t, h({})))).toContain('Đã kiểm chứng');
        expect(text(reliabilityPanelHtml(t, fpt()[6]))).toContain('Thử nghiệm');
        expect(text(reliabilityPanelHtml(t, fpt()[0]))).toContain('Chưa có');
    });
});
