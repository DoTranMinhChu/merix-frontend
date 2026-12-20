/**
 * Test cho khối bằng chứng về CẠNH con số (bản thiết kế §10).
 *
 * Hai thứ dễ sai một cách im lặng, nên cả hai đều có test riêng ở đây:
 *
 * 1. **Ô rỗng của đường hiệu chỉnh.** `n = 0` nghĩa là không đo được gì trong ô đó. Một đường
 *    cong liền nét đi qua nó là một con số bịa ra để hình vẽ đẹp hơn. (Trọng tâm rà soát #4)
 * 2. **Nhóm mã đã đo.** Người xem một mã nhỏ phải thấy ngay rằng bằng chứng không nói về nó.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    evidenceBlockHtml,
    reliabilityCurveHtml,
    evidenceCellHtml,
    outOfPopulationNoteHtml,
    reliabilityBinFor,
} from './evidenceView';
import type { HorizonEvidence, ReliabilityBin } from '@core/api/types';
import { useTranslations } from '@core/i18n';

const t = useTranslations('vi');

/** Một thẻ trong chuỗi HTML, lấy theo `data-bin`. Không dùng DOM: dự án không có jsdom. */
function binEl(html: string, bin: string): string {
    const i = html.indexOf(`data-bin="${bin}"`);
    expect(i, `không thấy ô ${bin} trong ${html}`).toBeGreaterThan(-1);
    const start = html.lastIndexOf('<', i);
    // Hết thẻ `<g ...>...</g>` của chính ô này.
    const end = html.indexOf('</g>', i);
    expect(end, `ô ${bin} không đóng thẻ`).toBeGreaterThan(-1);
    return html.slice(start, end + 4);
}

function bins(over: Partial<Record<number, Partial<ReliabilityBin>>> = {}): ReliabilityBin[] {
    return Array.from({ length: 10 }, (_, i) => ({
        pLow: i / 10,
        pHigh: (i + 1) / 10,
        n: 0,
        observedRate: null,
        ...over[i],
    }));
}

function evidence(over: Partial<HorizonEvidence> = {}): HorizonEvidence {
    return {
        brierSkill: 4.2,
        ciLow: 1.5,
        ciHigh: 6.9,
        scoredCount: 360,
        independentSessions: 37,
        trialsBefore: 4,
        period: 'validation',
        reliabilityBins: bins({ 7: { n: 40, observedRate: 0.62 } }),
        population: {
            assetLevel: 'STOCK',
            assetCount: 100,
            from: '2018-01-02',
            to: '2020-12-31',
            includesThisAsset: false,
        },
        ...over,
    };
}

describe('đường hiệu chỉnh', () => {
    it('ô rỗng không được nội suy', () => {
        const html = reliabilityCurveHtml(t, bins({ 7: { n: 0, observedRate: null } }));
        expect(binEl(html, '0.7-0.8')).toContain('data-empty="true"');
    });

    it('ô rỗng kẹp giữa hai ô có mẫu vẫn là ô rỗng, không có điểm nào được vẽ', () => {
        // 0,5–0,6 và 0,7–0,8 có màu; 0,6–0,7 ở giữa — đúng chỗ một phép nội suy "cho liền nét"
        // sẽ chèn vào.
        const html = reliabilityCurveHtml(
            t,
            bins({ 5: { n: 200, observedRate: 0.57 }, 7: { n: 40, observedRate: 0.62 } }),
        );
        const middle = binEl(html, '0.6-0.7');
        expect(middle).toContain('data-empty="true"');
        expect(middle).not.toContain('<circle');
        expect(middle).not.toMatch(/data-rate="[0-9]/);
        // Hai ô có màu thì ngược lại: có điểm và có tỷ lệ.
        expect(binEl(html, '0.5-0.6')).toContain('data-empty="false"');
        expect(binEl(html, '0.5-0.6')).toContain('<circle');
        expect(binEl(html, '0.7-0.8')).toContain('<circle');
    });

    it('vẽ đủ MƯỜI ô, kể cả khi không ô nào có mẫu', () => {
        const html = reliabilityCurveHtml(t, bins());
        for (let i = 0; i < 10; i += 1) {
            expect(binEl(html, `${(i / 10).toFixed(1)}-${((i + 1) / 10).toFixed(1)}`)).toContain(
                'data-empty="true"',
            );
        }
        expect(html).not.toContain('<circle');
    });
});

describe('khối bằng chứng', () => {
    it('nói rõ bằng chứng đo trên nhóm mã nào, lấy từ dữ liệu chứ không phải chuỗi gõ cứng', () => {
        const html = evidenceBlockHtml(t, evidence());
        expect(html).toContain('100');
        expect(html).toContain('2018-01-02');
        expect(html).toContain('2020-12-31');
    });

    it('mã KHÔNG nằm trong nhóm đã đo được cảnh báo bằng CHỮ, không chỉ bằng màu', () => {
        const inPopulation = evidenceBlockHtml(
            t,
            evidence({
                population: { ...evidence().population, includesThisAsset: true },
            }),
        );
        const outOfPopulation = evidenceBlockHtml(t, evidence());
        expect(outOfPopulation).toContain('data-in-population="false"');
        expect(inPopulation).toContain('data-in-population="true"');
        // Khác nhau bằng chữ đọc được, không chỉ bằng một thuộc tính CSS.
        expect(outOfPopulation).toMatch(/không nằm inPopulation|không bao gồm|không nói về/);
        expect(inPopulation).not.toMatch(/không nằm inPopulation|không bao gồm|không nói về/);
    });

    it('số phiên độc lập đứng TRƯỚC số lần chạm, và câu đính chính đi LIỀN với số lần chạm', () => {
        const html = evidenceBlockHtml(t, evidence());
        const iSessions = html.indexOf('37');
        const iScored = html.indexOf('360');
        expect(iSessions).toBeGreaterThan(-1);
        expect(iScored).toBeGreaterThan(-1);
        // Thứ tự đọc được: lượng bằng chứng thật đứng TRƯỚC con số để bị đọc nhầm.
        expect(iSessions).toBeLessThan(iScored);

        // Câu đính chính phải đi LIỀN với `360`, không phải "có mặt ở đâu đó trên trang": một
        // câu cảnh báo trôi sang khối khác là một câu không ai đọc cùng con số nó nói về.
        const sau = html.slice(iScored, iScored + 320);
        expect(sau, 'câu "chồng lấn" không còn đi kèm số lần chạm').toMatch(/chồng lấn/);
        expect(sau).toMatch(/phải lượng bằng chứng/);
    });

    it('ô có mẫu nhưng KHÔNG có tỷ lệ thì không được bịa ra một tỷ lệ', () => {
        // Backend cho phép dòng này: `n > 0` nhưng `avg(realized_label)` là NULL.
        const html = reliabilityCurveHtml(t, [
            { pLow: 0.4, pHigh: 0.5, n: 40, observedRate: null },
            { pLow: 0.5, pHigh: 0.6, n: 10, observedRate: 0.5 },
        ]);
        const o = html.slice(html.indexOf('<g data-bin="0.4-0.5"')).split('</g>')[0];
        expect(o).toContain('data-empty="true"');
        expect(o).not.toContain('<circle');
        expect(o).not.toContain('data-rate');
        // `null * 100` cho `0`: đây là hình dạng của con số bịa ra, và nó không được xuất hiện.
        expect(o).not.toMatch(/thực tế tăng 0,0%/);
        expect(o).toMatch(/40 lần chấm/);
    });

    it('câu cảnh báo gọn là một CÂU, và chỉ hiện khi biết chắc là ngoài nhóm', () => {
        expect(outOfPopulationNoteHtml(t, false)).toMatch(/không nói về mã này/);
        expect(outOfPopulationNoteHtml(t, false)).toContain('data-in-population="false"');
        expect(outOfPopulationNoteHtml(t, true)).toBe('');
        // Chưa biết thì không nói chắc theo chiều nào.
        expect(outOfPopulationNoteHtml(t, null)).toBe('');
        expect(outOfPopulationNoteHtml(t, undefined)).toBe('');
    });
});

describe('ô bằng chứng của bảng năm kỳ hạn', () => {
    it('dòng chưa đo nói là chưa đo, không mượn số của dòng bên cạnh', () => {
        expect(evidenceCellHtml(t, null)).toMatch(/Chưa đo/);
        // Không một chữ số nào: một ô "chưa đo" mang số là một ô đã mượn số của chỗ khác.
        expect(evidenceCellHtml(t, null).replace(/[^0-9]/g, '')).toBe('');
        expect(evidenceCellHtml(t, undefined)).toMatch(/Chưa đo/);
    });

    it('dòng có bằng chứng mang khoảng, số quan sát độc lập và nhóm mã', () => {
        const html = evidenceCellHtml(t, {
            ...evidence(),
            population: { ...evidence().population, includesThisAsset: true },
        });
        expect(html).toContain('1,50%');
        expect(html).toContain('6,90%');
        expect(html).toMatch(/37 quan sát độc lập/);
        expect(html).toMatch(/100 mã/);
        expect(html).toMatch(/2018-01-02/);
        expect(html).not.toMatch(/không nói về mã này/);
    });

    it('dòng của một mã ngoài nhóm đo mang câu cảnh báo ngay trong ô', () => {
        expect(evidenceCellHtml(t, evidence())).toMatch(/không nói về mã này/);
    });

    /**
     * Bảng `.astro` phải THẬT SỰ gọi ô này.
     *
     * Ba test trên kiểm `evidenceCellHtml`, nhưng không test nào kiểm rằng template dùng nó —
     * đúng cái lỗ đã làm phép đột biến `F10` xanh ở chỗ khác. Không có harness nào render
     * `.astro`, nên khoá ở mức mã nguồn, giống `target.test.ts` đã làm với `renderProbability`.
     */
    it('ForecastTable.astro vẽ ô bằng `evidenceCellHtml`, không tự dựng markup riêng', () => {
        const src = readFileSync(
            fileURLToPath(new URL('./ForecastTable.astro', import.meta.url)),
            'utf8',
        );
        expect(src, 'template không gọi evidenceCellHtml').toContain('set:html={evidenceCellHtml(');

        // Chỉ quét phần TEMPLATE, không quét frontmatter.
        //
        // Frontmatter là nơi doc comment của component sống, và một doc comment giải thích đúng
        // ở đây ("một dòng chưa đo thì nói 'Chưa đo'") sẽ khớp mẫu dưới đây. Phép kiểm ở đây nói
        // về MARKUP, nên nó phải nhìn đúng phần markup — nếu không, cách duy nhất giữ nó xanh là
        // không được viết tài liệu, và đó là một luật sai.
        const template = src.replace(/^---[\s\S]*?\n---\n/, '');
        expect(template, 'markup bằng chứng viết tay đã quay lại trong template').not.toMatch(
            /quan sát độc lập|Chưa đo|evidence-warning/,
        );
    });

    it('không có bằng chứng thì nói là không có, không vẽ một đường cong rỗng như thật', () => {
        const html = evidenceBlockHtml(t, null);
        expect(html).toMatch(/Chưa có bằng chứng/);
        expect(html).not.toContain('<circle');
    });
});

describe('reliabilityBinFor', () => {
    const bin = (pLow: number, pHigh: number, n: number): ReliabilityBin => ({
        pLow,
        pHigh,
        n,
        observedRate: 0.5,
    });
    const bins = [bin(0.0, 0.5, 3), bin(0.5, 1.0, 0)];
    it('cạnh dưới thuộc ô trên, p = 1 thuộc ô cuối, ô n = 0 vẫn trả về', () => {
        expect(reliabilityBinFor(bins, 0.5)).toBe(bins[1]);
        expect(reliabilityBinFor(bins, 0.25)).toBe(bins[0]);
        expect(reliabilityBinFor(bins, 1)).toBe(bins[1]);
    });
    it('rỗng thì null', () => {
        expect(reliabilityBinFor([], 0.5)).toBeNull();
    });
});
