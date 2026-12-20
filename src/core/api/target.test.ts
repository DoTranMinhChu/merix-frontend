/**
 * Test "con số này đang nói về cái gì".
 *
 * Lỗi gốc của cả chương trình: engine cấp cổ phiếu trả lời "cổ phiếu có thắng ngành không?",
 * còn giao diện in con số đó dưới chữ "xác suất tăng". Các test này khoá để lỗi đó không quay lại.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    DEFAULT_HORIZON,
    TARGET_ABSOLUTE,
    TARGET_KEYS,
    TARGET_RELATIVE_MARKET,
    TARGET_RELATIVE_SECTOR,
    classify,
    describeHorizon,
    noSignalBand,
    pickHorizon,
} from './target';
import type { HorizonEvidence, HorizonForecast } from './types';
import { useTranslations } from '@core/i18n';
import { targetInfo } from './target';

const t = useTranslations('vi');

const openapi = JSON.parse(
    readFileSync(
        fileURLToPath(new URL('../../../contracts/openapi.json', import.meta.url)),
        'utf8',
    ),
);

/** Bằng chứng mẫu: khoảng skill rộng 5,4 điểm, nên dải suy ra là 0,5·√(5,4/200) ≈ 0,0821. */
const EVIDENCE: HorizonEvidence = {
    brierSkill: 4.2,
    ciLow: 1.5,
    ciHigh: 6.9,
    scoredCount: 360,
    independentSessions: 37,
    trialsBefore: 4,
    period: 'validation',
    reliabilityBins: [],
    population: {
        assetLevel: 'STOCK',
        assetCount: 100,
        from: '2018-01-02',
        to: '2020-12-31',
        includesThisAsset: true,
    },
};

/** Dải suy từ `EVIDENCE` — tính lại tại chỗ, không chép một con số vào test. */
const BAND = noSignalBand(EVIDENCE) as number;

function h(over: Partial<HorizonForecast>): HorizonForecast {
    return {
        horizonSessions: 21,
        targetDefinition: TARGET_ABSOLUTE,
        predictionStatus: 'LIVE',
        probabilityUp: 0.6,
        probabilityNotUp: 0.4,
        targetDate: null,
        abstainReason: null,
        validationStatus: 'VALIDATED_PROSPECTIVE',
        evidence: EVIDENCE,
        ...over,
    };
}

describe('pickHorizon', () => {
    it('chọn đúng mục tiêu, không phụ thuộc thứ tự mảng', () => {
        const abs = h({ probabilityUp: 0.7 });
        const rel = h({ targetDefinition: TARGET_RELATIVE_SECTOR, probabilityUp: 0.2 });
        // Thứ tự đảo: dòng tương đối đứng trước. Trước đây `find` theo kỳ hạn sẽ chọn nhầm nó.
        expect(pickHorizon([rel, abs], 21)).toBe(abs);
        expect(pickHorizon([rel, abs], 21, TARGET_RELATIVE_SECTOR)).toBe(rel);
    });
    it('không rớt sang dòng tương đối khi thiếu dòng tuyệt đối', () => {
        const rel = h({ targetDefinition: TARGET_RELATIVE_MARKET });
        expect(pickHorizon([rel], 21)).toBeUndefined();
    });
    it('không khớp kỳ hạn thì undefined', () => {
        expect(pickHorizon([h({})], 5)).toBeUndefined();
    });
});

describe('ba trạng thái hiển thị phân biệt được', () => {
    it('từ chối: ABSTAINED có lý do', () => {
        const s = classify(
            h({
                predictionStatus: 'ABSTAINED',
                abstainReason: 'LOW_COVERAGE',
                probabilityUp: null,
            }),
        );
        expect(s.kind).toBe('refused');
    });
    it('từ chối thắng cuộc cả khi con số vẫn còn (không để lọt ra màn hình)', () => {
        expect(classify(h({ predictionStatus: 'ABSTAINED', probabilityUp: 0.9 })).kind).toBe(
            'refused',
        );
    });
    it('chưa có cơ sở: có con số nhưng mô hình chưa kiểm chứng', () => {
        for (const v of ['NOT_VALIDATED', 'BASELINE_ONLY', 'DEGRADED'] as const) {
            expect(classify(h({ validationStatus: v, probabilityUp: 0.58 })).kind).toBe('no-basis');
        }
    });
    it('không có tín hiệu: mô hình đã kiểm chứng nhưng con số nằm trong dải', () => {
        expect(
            classify(h({ validationStatus: 'VALIDATED_EXPLORATORY', probabilityUp: 0.51 })).kind,
        ).toBe('no-signal');
        expect(classify(h({ probabilityUp: 0.5 - BAND + 0.001 })).kind).toBe('no-signal');
    });
    it('có tín hiệu khi ra khỏi dải, ở cả hai phía', () => {
        expect(classify(h({ probabilityUp: 0.5 + BAND + 0.01 })).kind).toBe('signal');
        expect(classify(h({ probabilityUp: 0.5 - BAND - 0.01 })).kind).toBe('signal');
    });
    it('thiếu khoảng tin cậy thì KHÔNG rơi về một dải gõ cứng: không có cơ sở', () => {
        for (const e of [null, { ...EVIDENCE, ciLow: null }, { ...EVIDENCE, ciHigh: null }]) {
            const s = classify(h({ evidence: e, probabilityUp: 0.9 }));
            expect(s.kind).toBe('no-basis');
        }
    });
    it('chưa kiểm chứng thắng "không có tín hiệu": 0.51 chưa kiểm chứng là chưa có cơ sở', () => {
        expect(classify(h({ validationStatus: 'NOT_VALIDATED', probabilityUp: 0.51 })).kind).toBe(
            'no-basis',
        );
    });
    it('UNAVAILABLE hoặc xác suất null đều là từ chối, không bao giờ là 50%', () => {
        expect(classify(h({ predictionStatus: 'UNAVAILABLE', probabilityUp: null })).kind).toBe(
            'refused',
        );
        expect(classify(h({ probabilityUp: null })).kind).toBe('refused');
    });
    it('ba nhãn hiển thị khác nhau từng đôi một', () => {
        const a = describeHorizon(
            t,
            h({
                predictionStatus: 'ABSTAINED',
                abstainReason: 'LOW_COVERAGE',
                probabilityUp: null,
            }),
        );
        const b = describeHorizon(t, h({ validationStatus: 'NOT_VALIDATED', probabilityUp: 0.58 }));
        const c = describeHorizon(
            t,
            h({ validationStatus: 'VALIDATED_EXPLORATORY', probabilityUp: 0.51 }),
        );
        expect(a.stateLabel).toMatch(/Chưa có dự báo/);
        expect(b.stateLabel).toMatch(/Chưa đủ cơ sở/);
        expect(c.stateLabel).toMatch(/Không khác đoán 50\/50/);
        expect(new Set([a.stateLabel, b.stateLabel, c.stateLabel]).size).toBe(3);
    });
});

describe('nhãn mục tiêu', () => {
    it('mục tiêu tuyệt đối được gọi là xác suất tăng', () => {
        expect(describeHorizon(t, h({})).headline).toBe('Xác suất tăng');
    });
    it('KHÔNG BAO GIỜ dùng chữ "tăng" cho mục tiêu tương đối', () => {
        for (const target of [TARGET_RELATIVE_MARKET, TARGET_RELATIVE_SECTOR]) {
            const d = describeHorizon(t, h({ targetDefinition: target, probabilityUp: 0.6 }));
            const all = JSON.stringify(d).toLowerCase();
            expect(all).not.toContain('tăng');
            expect(d.headline.toLowerCase()).not.toContain('xác suất tăng');
        }
    });
    it('ba nhãn khác nhau', () => {
        const names = [TARGET_ABSOLUTE, TARGET_RELATIVE_MARKET, TARGET_RELATIVE_SECTOR].map(
            (target) => targetInfo(t, target).name,
        );
        expect(new Set(names).size).toBe(3);
        const css = [TARGET_ABSOLUTE, TARGET_RELATIVE_MARKET, TARGET_RELATIVE_SECTOR].map(
            (target) => TARGET_KEYS[target].css,
        );
        expect(new Set(css).size).toBe(3);
    });
    it('định nghĩa mục tiêu là một định nghĩa lạ không biết -> từ chối nói năng', () => {
        const d = describeHorizon(t, h({ targetDefinition: 'MYSTERY' as never }));
        expect(JSON.stringify(d).toLowerCase()).not.toContain('xác suất tăng');
    });
});

describe('khớp hợp đồng sinh từ backend', () => {
    it('targetDefinition bắt buộc ở mọi kỳ hạn và ở snapshot', () => {
        const s = openapi.components.schemas;
        expect(s.HorizonForecast.required).toContain('targetDefinition');
        const snap = Object.entries<{ required?: string[]; properties?: object }>(s).filter(
            ([, v]) => v.properties && 'targetDefinition' in v.properties,
        );
        expect(snap.length).toBeGreaterThanOrEqual(2);
        for (const [, v] of snap) expect(v.required).toContain('targetDefinition');
    });
    it('market-snapshot nhận tham số horizon, khai đúng khoảng 1..252', () => {
        const ps = openapi.paths['/api/v1/market-snapshot'].get.parameters as {
            name: string;
            schema: { minimum?: number; maximum?: number };
        }[];
        const horizon = ps.find((p) => p.name === 'horizon');
        expect(horizon).toBeDefined();
        expect(horizon!.schema.minimum).toBe(1);
        expect(horizon!.schema.maximum).toBe(252);
    });

    /**
     * Kỳ hạn mặc định của giao diện phải là kỳ hạn mặc định của backend.
     *
     * Giao diện từng mặc định 21 trong khi backend mặc định 5 và ghi rõ đó là "ưu tiên của chủ sở
     * hữu". Hai lý lẽ mâu thuẫn cùng nằm trong mã nguồn, và kỳ hạn người dùng thấy đầu tiên vừa là
     * kỳ hạn không ai hỏi vừa là kỳ hạn trả lời "không" cho một phần ba thị trường (996/1518 có
     * một con số ở h=21, 1188 ở h=5).
     *
     * `utoipa` không cho khai `default` cho tham số truy vấn, nên kênh duy nhất là phần
     * `description` do backend viết — đọc nó bằng regex, và bắt luôn cả việc nó đổi cách viết.
     */
    it('kỳ hạn mặc định của giao diện bằng mặc định của backend', () => {
        const ps = openapi.paths['/api/v1/market-snapshot'].get.parameters as {
            name: string;
            description?: string;
        }[];
        const mo_ta = ps.find((p) => p.name === 'horizon')?.description ?? '';
        const khop = /default (\d+)/.exec(mo_ta);
        expect(khop, `hợp đồng không còn ghi mặc định của horizon: "${mo_ta}"`).not.toBeNull();
        expect(DEFAULT_HORIZON).toBe(Number(khop![1]));
    });

    it('kỳ hạn mặc định nằm trong các kỳ hạn backend thật sự tính', () => {
        expect([1, 5, 21, 63, 252]).toContain(DEFAULT_HORIZON);
    });
});

/**
 * Không module nào được gỡ cùng một kỳ hạn dự báo.
 *
 * `asset.ts` từng gọi `renderProbability(initial.forecast, 21)` trong khi `Probability.astro` đánh
 * dấu nút `DEFAULT_HORIZON` là đang chọn: nhãn nói một kỳ hạn, con số nói một kỳ hạn khác. Lỗi
 * này không thể thấy bằng test đơn vị vì hai bên ở hai file khác loại, nên khoá ở mức mã nguồn.
 */
describe('không gõ cứng kỳ hạn', () => {
    it('mỗi lần gọi renderProbability đều dùng hằng, không dùng số', () => {
        const src = readFileSync(
            fileURLToPath(new URL('../../modules/workspace/asset.ts', import.meta.url)),
            'utf8',
        );
        const goi = [...src.matchAll(/renderProbability\(([^)]*)\)/g)].map((m) => m[1]);
        expect(goi.length, 'asset.ts phải có ít nhất một lần render').toBeGreaterThan(0);
        for (const tham_so of goi) {
            expect(tham_so, `tham số kỳ hạn gõ cứng: renderProbability(${tham_so})`).not.toMatch(
                /,\s*\d+\s*$/,
            );
        }
    });
});

/**
 * Dải "không có tín hiệu" suy từ khoảng tin cậy của CHÍNH bộ ba đó, không phải một hằng số.
 *
 * Giai đoạn 1 để lại `NO_SIGNAL_BAND = 0.03` với ghi chú "chưa có cơ sở thống kê". Giai đoạn 2
 * đo được khoảng tin cậy của Brier skill cho từng ô, nên dải này suy được. Các test dưới đây
 * khoá ba điều: công thức đúng, hướng biến thiên đúng, và hằng số tạm KHÔNG còn sống ở đâu cả.
 */
describe('dải không có tín hiệu suy từ số đo', () => {
    it('đúng đúng công thức 0,5·sqrt(w/200) với w là độ rộng khoảng (điểm phần trăm)', () => {
        // w = 5,4 ⇒ 0,5·sqrt(0,027) = 0,0821583836…
        expect(noSignalBand({ ciLow: 1.5, ciHigh: 6.9 })).toBeCloseTo(0.0821583836, 9);
        // w = 1,8 ⇒ 0,5·sqrt(0,009) = 0,0474341649…
        expect(noSignalBand({ ciLow: 0.2, ciHigh: 2.0 })).toBeCloseTo(0.0474341649, 9);
    });

    it('khoảng đo càng kém chính xác thì dải càng RỘNG — không bao giờ ngược lại', () => {
        const hep = noSignalBand({ ciLow: 2.0, ciHigh: 3.0 }) as number;
        const rong = noSignalBand({ ciLow: 2.0, ciHigh: 9.0 }) as number;
        expect(rong).toBeGreaterThan(hep);
    });

    it('không đo được thì trả null — không có dải mặc định nào để rơi về', () => {
        expect(noSignalBand(null)).toBeNull();
        expect(noSignalBand(undefined)).toBeNull();
        expect(noSignalBand({ ciLow: null, ciHigh: 6.9 })).toBeNull();
        expect(noSignalBand({ ciLow: 1.5, ciHigh: null })).toBeNull();
        // Khoảng rộng bằng 0 là không có độ bất định nào — không thể xảy ra từ một phép đo thật,
        // nên nó là dữ liệu hỏng chứ không phải một dải hẹp.
        expect(noSignalBand({ ciLow: 3.0, ciHigh: 3.0 })).toBeNull();
        expect(noSignalBand({ ciLow: 9.0, ciHigh: 1.0 })).toBeNull();
        expect(noSignalBand({ ciLow: Number.NaN, ciHigh: 1.0 })).toBeNull();
    });

    it('phép đo vô vọng thì CẢ dải xác suất là nhiễu, không vượt quá 0,5', () => {
        expect(noSignalBand({ ciLow: -500, ciHigh: 500 })).toBe(0.5);
    });

    it('hằng số tạm của giai đoạn 1 đã bị xóa khỏi mã nguồn', () => {
        const src = readFileSync(fileURLToPath(new URL('./target.ts', import.meta.url)), 'utf8');
        const ma = src.replace(/\/\*\*[\s\S]*?\*\//g, ' ');
        expect(ma).not.toContain('NO_SIGNAL_BAND');
        expect(ma, 'còn một dải gõ cứng trong mã nguồn').not.toMatch(/0\.03\b/);
    });
});

/**
 * `B₀` đo được được ưu tiên; `0,25` chỉ là đường lui — và đó là khác biệt có hậu quả.
 *
 * `0,25` là cận trên của Brier một baseline **hiệu chỉnh đúng**. Baseline `history` là khí hậu
 * co về Beta(3,3), nên Brier ngoài mẫu của nó có thể **vượt** 0,25 khi chế độ thị trường đổi —
 * và ở đó phép thay thế làm dải **hẹp lại**, tức phá đúng bảo đảm một chiều mà cả suy luận dựa
 * vào. Nên con số đo được phải thắng.
 */
describe('baselineBrier đo được thắng cận trên 0,25', () => {
    const w = 5.4;
    it('đúng đúng `sqrt(B0·w/200)` với B0 đo được', () => {
        expect(noSignalBand({ ciLow: 1.5, ciHigh: 6.9, baselineBrier: 0.16 })).toBeCloseTo(
            Math.sqrt((0.16 * w) / 200),
            12,
        );
        expect(noSignalBand({ ciLow: 1.5, ciHigh: 6.9, baselineBrier: 0.25 })).toBeCloseTo(
            0.5 * Math.sqrt(w / 200),
            12,
        );
    });

    it('baseline TỆ hơn 0,25 cho dải RỘNG hơn — đúng hướng mà `0,25` không bảo đảm được', () => {
        const doDuoc = noSignalBand({ ciLow: 1.5, ciHigh: 6.9, baselineBrier: 0.34 })!;
        const thayThe = noSignalBand({ ciLow: 1.5, ciHigh: 6.9 })!;
        expect(doDuoc).toBeGreaterThan(thayThe);
        // Đây chính là trường hợp `0,25` làm dải HẸP lại: nếu hàm bỏ qua số đo được, nó sẽ báo
        // "có tín hiệu" cho một độ lệch nằm trong nhiễu thật.
        expect(thayThe).toBeLessThan(doDuoc);
    });

    it('baseline TỐT hơn 0,25 cho dải HẸP hơn, và đó là kết luận đúng của phép đo', () => {
        expect(noSignalBand({ ciLow: 1.5, ciHigh: 6.9, baselineBrier: 0.09 })!).toBeLessThan(
            noSignalBand({ ciLow: 1.5, ciHigh: 6.9 })!,
        );
    });

    it('B0 vô nghĩa bị bỏ, quay về cận trên — không tin một con số hỏng', () => {
        const canTren = noSignalBand({ ciLow: 1.5, ciHigh: 6.9 })!;
        for (const b0 of [0, -0.1, 1.4, Number.NaN, Number.POSITIVE_INFINITY, null, undefined]) {
            expect(
                noSignalBand({ ciLow: 1.5, ciHigh: 6.9, baselineBrier: b0 as number }),
                `baselineBrier=${b0}`,
            ).toBeCloseTo(canTren, 12);
        }
    });

    it('B0 không cứu được một khoảng không có: không khoảng thì vẫn không có dải', () => {
        expect(noSignalBand({ ciLow: null, ciHigh: null, baselineBrier: 0.2 })).toBeNull();
        expect(noSignalBand({ ciLow: 3, ciHigh: 3, baselineBrier: 0.2 })).toBeNull();
    });
});

/**
 * KHÔNG có sàn, và điều đó là cố ý — xem doc của `noSignalBand`.
 *
 * Một khoảng hẹp hơn 0,72 điểm cho dải dưới 0,03. Đó không phải vi phạm "chỉ đi theo hướng
 * nghiêm hơn": ràng buộc ấy cấm **hạ một ngưỡng để thu thêm kết luận**, còn dải này được suy ra
 * và chỉ tụt xuống khi bằng chứng mạnh lên tương ứng. Một sàn cứng sẽ đặt lại đúng hằng số tuỳ
 * tiện mà task này xoá đi.
 */
describe('không có sàn 0,03', () => {
    it('khoảng rất hẹp cho dải dưới 0,03, và hàm KHÔNG kéo nó lên', () => {
        const b = noSignalBand({ ciLow: 4.0, ciHigh: 4.5 })!;
        expect(b).toBeLessThan(0.03);
        expect(b).toBeCloseTo(0.5 * Math.sqrt(0.5 / 200), 12);
    });
    it('mép 0,72 điểm là chỗ dải bằng đúng 0,03', () => {
        expect(noSignalBand({ ciLow: 0, ciHigh: 0.72 })).toBeCloseTo(0.03, 12);
    });
    it('mã nguồn không có `Math.max(0.03` nào', () => {
        // Chỉ nhìn phần MÃ, không nhìn chú thích: chính doc của `noSignalBand` giải thích vì
        // sao không có sẵn, nên nó có nhắc tới hình dạng ấy. Một test đọc cả chú thích sẽ đỏ vì
        // lời giải thích — tức đỏ vì đúng lý do ngược.
        const ma = readFileSync(fileURLToPath(new URL('./target.ts', import.meta.url)), 'utf8')
            .split('\n')
            .filter((d) => !/^\s*(\/\/|\*|\/\*)/.test(d))
            .join('\n');
        expect(ma, 'một sàn cứng đã được đặt lại').not.toMatch(/Math\.max\([^)]*0\.03/);
        expect(ma, 'hằng số tạm của giai đoạn 1 quay lại trong mã').not.toMatch(/0\.03\b/);
    });
});
