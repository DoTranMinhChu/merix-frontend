/**
 * Test phan HIEN THI: cung mot du lieu, man hinh noi gi.
 *
 * Day la cho loi goc xay ra — con so tuong doi bi in duoi chu "xac suat tang" — nen test nhin
 * vao chinh chuoi HTML nguoi dung se doc, khong chi vao ham phan loai.
 */
import { describe, expect, it } from 'vitest';
import { compactProbabilityHtml, probabilityBodyHtml } from './probabilityView';
import {
    TARGET_ABSOLUTE,
    TARGET_RELATIVE_MARKET,
    TARGET_RELATIVE_SECTOR,
} from '../../core/api/target';
import type { ForecastResponse, HorizonEvidence, HorizonForecast } from '../../core/api/types';
import { useTranslations } from '@core/i18n';

const t = useTranslations('vi');

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

/**
 * Bang chung mau. Khoang skill rong 5,4 diem ⇒ dai "khong co tin hieu" ≈ 0,0821.
 *
 * Fixture nay BAT BUOC phai co: khong co khoang tin cay thi `classify` tra "chua co co so" —
 * dung nhu thiet ke — nen mot fixture thieu no se lam moi test "co tin hieu" doi vi mot ly do
 * khong lien quan den thu no dinh kiem.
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

describe('probabilityBodyHtml: muc tieu', () => {
    it('chi co dong tuong doi thi KHONG co chu "xac suat tang" va khong hien con so lam xac suat tang', () => {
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
    it('dong tuyet doi la mac dinh du dong tuong doi dung truoc trong mang', () => {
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
    it('phan tuong doi nam trong khoi rieng, co nhan, va khong dung chu "tang"', () => {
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
    it('chi hien dong cua ky han dang chon', () => {
        const html = probabilityBodyHtml(
            t,
            fc([h({}), h({ horizonSessions: 5, probabilityUp: 0.9, probabilityNotUp: 0.1 })]),
            21,
        );
        expect(text(html)).not.toContain('90,0%');
    });
});

describe('probabilityBodyHtml: ba trang thai', () => {
    it('tu choi', () => {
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
        expect(text(html)).toMatch(/Không phát dự báo/);
        expect(text(html)).toMatch(/Dữ liệu không đủ đầy đủ/);
        expect(html).not.toContain('probability-gauge');
    });
    it('chua co co so — co hien con so nhung khong ve dong ho do', () => {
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
        expect(text(html)).toMatch(/Chưa có cơ sở/);
        expect(html).not.toContain('probability-gauge');
        expect(text(html)).toContain('58,0%');
    });
    it('khong co tin hieu', () => {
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
        expect(text(html)).toMatch(/Không có tín hiệu/);
        expect(html).not.toContain('probability-gauge');
    });
    it('co tin hieu thi ve dong ho', () => {
        expect(probabilityBodyHtml(t, fc([h({})]), 21)).toContain('probability-gauge');
    });
    it('hai ly do tu choi moi (NO_PARENT_SERIES, TARGET_AXIS_MISMATCH) co loi giai thich', () => {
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
            expect(text(html)).toMatch(r === 'NO_PARENT_SERIES' ? /chuỗi đối chiếu/ : /lệch trục/);
        }
    });
    it('loi tai du lieu hien thong diep loi, khong hien 50%', () => {
        const html = probabilityBodyHtml(t, null, 21, 'Đang tải dự báo…');
        expect(text(html)).toContain('Đang tải dự báo…');
        expect(text(html)).not.toContain('50');
    });
    it('thoat HTML trong chuoi tu API', () => {
        const html = probabilityBodyHtml(
            t,
            fc([h({ modelVersion: '<img src=x onerror=alert(1)>' })]),
            21,
        );
        expect(html).not.toContain('<img');
    });
});

describe('compactProbabilityHtml (hang, the, o nganh)', () => {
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
    it('khong co dong tuyet doi va bi tu choi la HAI trang thai doc phan biet duoc bang chu', () => {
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
        expect(text(refused)).toMatch(/Không phát dự báo/);
        expect(text(refused)).toMatch(/Dữ liệu không đủ đầy đủ/);
        expect(refused).toContain('title="Dữ liệu không đủ đầy đủ"');
        expect(text(none)).not.toBe(text(refused));
        for (const shown of [text(none), text(refused)]) expect(shown).not.toMatch(/0%|50/);
    });
    it('tu choi khong ro ly do van noi la khong ro ly do', () => {
        const shown = text(
            compactProbabilityHtml(t, snap({ predictionStatus: 'ABSTAINED', probabilityUp: null })),
        );
        expect(shown).toMatch(/Không rõ lý do/);
    });
    it('chua co co so va khong co tin hieu mang nhan rieng', () => {
        expect(
            text(
                compactProbabilityHtml(
                    t,
                    snap({ validationStatus: 'NOT_VALIDATED', probabilityUp: 0.58 }),
                ),
            ),
        ).toMatch(/Chưa có cơ sở/);
        expect(text(compactProbabilityHtml(t, snap({ probabilityUp: 0.51 })))).toMatch(
            /Không có tín hiệu/,
        );
    });
    it('co tin hieu hien so', () => {
        expect(text(compactProbabilityHtml(t, snap({})))).toContain('62,0%');
    });
    it('snapshot khong phai muc tieu tuyet doi thi khong bao gio duoc hien nhu xac suat tang', () => {
        const shown = text(
            compactProbabilityHtml(t, snap({ targetDefinition: TARGET_RELATIVE_SECTOR })),
        );
        expect(shown).not.toContain('62,0%');
    });
});

/**
 * Ban thiet ke §10: bang chung nam CANH con so.
 *
 * "Canh" o day la mot rang buoc kiem duoc, khong phai mot cach noi: khoi bang chung phai nam
 * trong cung mot lan render voi dong ho, va phai dung TRUOC phan chu thich mo hinh — tuc trong
 * tam mat khi nguoi dung doc con so, khong phai o cuoi trang noi khong ai cuon toi.
 */
describe('bang chung nam canh con so', () => {
    it('khoi bang chung di ngay sau dong ho, truoc chu thich mo hinh', () => {
        const html = probabilityBodyHtml(t, fc([h({})]), 21);
        const iGauge = html.indexOf('probability-gauge');
        const iEvidence = html.indexOf('class="evidence"');
        const iNote = html.indexOf('model-note');
        expect(iGauge).toBeGreaterThan(-1);
        expect(iEvidence, 'khong co khoi bang chung canh con so').toBeGreaterThan(iGauge);
        expect(iNote, 'bang chung bi day xuong sau chu thich mo hinh').toBeGreaterThan(iEvidence);
    });

    it('nguoi xem mot ma ngoai nhom da do thay canh bao bang CHU, ngay canh con so', () => {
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
        // Ma trong nhom thi KHONG duoc mang cau canh bao do.
        expect(text(probabilityBodyHtml(t, fc([h({})]), 21))).not.toMatch(/không nói về mã này/);
    });

    it('o rong cua duong hieu chinh di qua tang hien thi van la o rong', () => {
        const html = probabilityBodyHtml(t, fc([h({})]), 21);
        expect(html).toContain('data-bin="0.6-0.7" data-empty="true"');
        expect(html).toContain('data-bin="0.5-0.6" data-empty="false"');
    });

    it('khong co bang chung thi noi la chua co, va con so KHONG duoc goi la tin hieu', () => {
        const html = probabilityBodyHtml(t, fc([h({ evidence: null })]), 21);
        expect(text(html)).toMatch(/Chưa có bằng chứng đo được/);
        expect(html).not.toContain('probability-gauge');
        expect(text(html)).toMatch(/Chưa có cơ sở/);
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
describe('o gon mang canh bao ngoai nhom do', () => {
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

    it('nhanh CO TIN HIEU — cho nguy hiem nhat — van mang cau canh bao', () => {
        const html = compactProbabilityHtml(
            t,
            snapE({ ciLow: 1.5, ciHigh: 6.9, includesThisAsset: false }),
        );
        // Dung la nhanh "co tin hieu": con so duoc in dam, khong co nhan trang thai.
        expect(html).toContain('table-probability');
        expect(text(html)).toContain('72,0%');
        expect(text(html), 'o gon khong noi gi ve viec bang chung do tren nhom khac').toMatch(
            /không nói về mã này/,
        );
    });

    it('ma TRONG nhom do khong mang cau do — khac biet phai co ca hai chieu', () => {
        const html = compactProbabilityHtml(
            t,
            snapE({ ciLow: 1.5, ciHigh: 6.9, includesThisAsset: true }),
        );
        expect(text(html)).toContain('72,0%');
        expect(text(html)).not.toMatch(/không nói về mã này/);
    });

    it('nhanh KHONG CO TIN HIEU cung mang cau do', () => {
        const html = compactProbabilityHtml(
            t,
            snapE({ ciLow: 1.5, ciHigh: 6.9, includesThisAsset: false }, 0.51),
        );
        expect(text(html)).toMatch(/Không có tín hiệu/);
        expect(text(html)).toMatch(/không nói về mã này/);
    });

    it('chua biet thi khong noi chac theo chieu nao', () => {
        for (const ev of [{ ciLow: 1.5, ciHigh: 6.9 }, null]) {
            expect(text(compactProbabilityHtml(t, snapE(ev)))).not.toMatch(/không nói về mã này/);
        }
    });
});
