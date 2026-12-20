/**
 * Test cho câu cảnh báo "bằng chứng không nói về mã này" và cách chọn ô hiệu chỉnh.
 *
 * Người xem một mã nhỏ phải thấy ngay rằng bằng chứng không nói về nó — bằng chữ, không chỉ bằng
 * màu. (Bản thiết kế §10)
 */
import { describe, expect, it } from 'vitest';
import { outOfPopulationNoteHtml, reliabilityBinFor } from './evidenceView';
import type { ReliabilityBin } from '@core/api/types';
import { useTranslations } from '@core/i18n';

const t = useTranslations('vi');

describe('câu cảnh báo ngoài nhóm', () => {
    it('câu cảnh báo gọn là một CÂU, và chỉ hiện khi biết chắc là ngoài nhóm', () => {
        expect(outOfPopulationNoteHtml(t, false)).toMatch(/không nói về mã này/);
        expect(outOfPopulationNoteHtml(t, false)).toContain('data-in-population="false"');
        expect(outOfPopulationNoteHtml(t, true)).toBe('');
        // Chưa biết thì không nói chắc theo chiều nào.
        expect(outOfPopulationNoteHtml(t, null)).toBe('');
        expect(outOfPopulationNoteHtml(t, undefined)).toBe('');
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
