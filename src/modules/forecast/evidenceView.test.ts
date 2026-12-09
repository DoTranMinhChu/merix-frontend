/**
 * Test cho khoi bang chung ve CANH con so (ban thiet ke §10).
 *
 * Hai thu de sai mot cach im lang, nen ca hai deu co test rieng o day:
 *
 * 1. **O rong cua duong hieu chinh.** `n = 0` nghia la khong do duoc gi trong o do. Mot duong
 *    cong lien net di qua no la mot con so bia ra de hinh ve dep hon. (Trong tam ra soat #4)
 * 2. **Nhom ma da do.** Nguoi xem mot ma nho phai thay ngay rang bang chung khong noi ve no.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    evidenceBlockHtml,
    reliabilityCurveHtml,
    evidenceCellHtml,
    outOfPopulationNoteHtml,
} from './evidenceView';
import type { HorizonEvidence, ReliabilityBin } from '@core/api/types';
import { useTranslations } from '@core/i18n';

const t = useTranslations('vi');

/** Mot the trong chuoi HTML, lay theo `data-bin`. Khong dung DOM: du an khong co jsdom. */
function binEl(html: string, bin: string): string {
    const i = html.indexOf(`data-bin="${bin}"`);
    expect(i, `không thấy ô ${bin} trong ${html}`).toBeGreaterThan(-1);
    const start = html.lastIndexOf('<', i);
    // Het the `<g ...>...</g>` cua chinh o nay.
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
        // 0,5–0,6 va 0,7–0,8 co mau; 0,6–0,7 o giua — dung cho mot phep noi suy "cho lien net"
        // se chen vao.
        const html = reliabilityCurveHtml(
            t,
            bins({ 5: { n: 200, observedRate: 0.57 }, 7: { n: 40, observedRate: 0.62 } }),
        );
        const middle = binEl(html, '0.6-0.7');
        expect(middle).toContain('data-empty="true"');
        expect(middle).not.toContain('<circle');
        expect(middle).not.toMatch(/data-rate="[0-9]/);
        // Hai o co mau thi ngc lai: co diem va co ty le.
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
        // Khac nhau bang chu doc duoc, khong chi bang mot thuoc tinh CSS.
        expect(outOfPopulation).toMatch(/không nằm inPopulation|không bao gồm|không nói về/);
        expect(inPopulation).not.toMatch(/không nằm inPopulation|không bao gồm|không nói về/);
    });

    it('số phiên độc lập đứng TRƯỚC số lần chạm, và câu đính chính đi LIỀN với số lần chạm', () => {
        const html = evidenceBlockHtml(t, evidence());
        const iSessions = html.indexOf('37');
        const iScored = html.indexOf('360');
        expect(iSessions).toBeGreaterThan(-1);
        expect(iScored).toBeGreaterThan(-1);
        // Thu tu doc duoc: luong bang chung that dung TRUOC con so de bi doc nham.
        expect(iSessions).toBeLessThan(iScored);

        // Cau dinh chinh phai di LIEN voi `360`, khong phai "co mat o dau do tren trang": mot
        // cau canh bao troi sang khoi khac la mot cau khong ai doc cung con so no noi ve.
        const sau = html.slice(iScored, iScored + 320);
        expect(sau, 'câu "chồng lấn" không còn đi kèm số lần chạm').toMatch(/chồng lấn/);
        expect(sau).toMatch(/phải lượng bằng chứng/);
    });

    it('ô có mẫu nhưng KHÔNG có tỷ lệ thì không được bịa ra một tỷ lệ', () => {
        // Backend cho phep dong nay: `n > 0` nhung `avg(realized_label)` la NULL.
        const html = reliabilityCurveHtml(t, [
            { pLow: 0.4, pHigh: 0.5, n: 40, observedRate: null },
            { pLow: 0.5, pHigh: 0.6, n: 10, observedRate: 0.5 },
        ]);
        const o = html.slice(html.indexOf('<g data-bin="0.4-0.5"')).split('</g>')[0];
        expect(o).toContain('data-empty="true"');
        expect(o).not.toContain('<circle');
        expect(o).not.toContain('data-rate');
        // `null * 100` cho `0`: day la hinh dang cua con so bia ra, va no khong duoc xuat hien.
        expect(o).not.toMatch(/thực tế tăng 0,0%/);
        expect(o).toMatch(/40 lần chấm/);
    });

    it('câu cảnh báo gọn là một CÂU, và chỉ hiện khi biết chắc là ngoài nhóm', () => {
        expect(outOfPopulationNoteHtml(t, false)).toMatch(/không nói về mã này/);
        expect(outOfPopulationNoteHtml(t, false)).toContain('data-in-population="false"');
        expect(outOfPopulationNoteHtml(t, true)).toBe('');
        // Chua biet thi khong noi chac theo chieu nao.
        expect(outOfPopulationNoteHtml(t, null)).toBe('');
        expect(outOfPopulationNoteHtml(t, undefined)).toBe('');
    });
});

describe('ô bằng chứng của bảng năm kỳ hạn', () => {
    it('dòng chưa đo nói là chưa đo, không mượn số của dòng bên cạnh', () => {
        expect(evidenceCellHtml(t, null)).toMatch(/Chưa đo/);
        // Khong mot chu so nao: mot o "chua do" mang so la mot o da muon so cua cho khac.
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
     * Bang `.astro` phai THAT SU goi o nay.
     *
     * Ba test tren kiem `evidenceCellHtml`, nhung khong test nao kiem rang template dung no —
     * dung cai lo da lam phep dot bien `F10` xanh o cho khac. Khong co harness nao render
     * `.astro`, nen khoa o muc ma nguon, giong `target.test.ts` da lam voi `renderProbability`.
     */
    it('ForecastTable.astro vẽ ô bằng `evidenceCellHtml`, không tự dựng markup riêng', () => {
        const src = readFileSync(
            fileURLToPath(new URL('./ForecastTable.astro', import.meta.url)),
            'utf8',
        );
        expect(src, 'template không gọi evidenceCellHtml').toContain('set:html={evidenceCellHtml(');

        // Chi quet phan TEMPLATE, khong quet frontmatter.
        //
        // Frontmatter la noi doc comment cua component song, va mot doc comment giai thich dung
        // o nay ("mot dong chua do thi noi 'Chua do'") se khop mau duoi day. Phep kiem o day noi
        // ve MARKUP, nen no phai nhin dung phan markup — neu khong, cach duy nhat giu no xanh la
        // khong duoc viet tai lieu, va do la mot luat sai.
        const template = src.replace(/^---[\s\S]*?\n---\n/, '');
        expect(template, 'markup bang chung viet tay da quay lai trong template').not.toMatch(
            /quan sát độc lập|Chưa đo|evidence-warning/,
        );
    });

    it('không có bằng chứng thì nói là không có, không vẽ một đường cong rỗng như thật', () => {
        const html = evidenceBlockHtml(t, null);
        expect(html).toMatch(/Chưa có bằng chứng/);
        expect(html).not.toContain('<circle');
    });
});
