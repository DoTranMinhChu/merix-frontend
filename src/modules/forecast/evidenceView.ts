/**
 * Bằng chứng về CẠNH con số (bản thiết kế §10).
 *
 * # Vì sao nó không phải một trang riêng
 *
 * Một con số mà bằng chứng của nó cách một cú nhấp chuột là một con số người ta hành động theo
 * MÀ KHÔNG đọc bằng chứng. Chủ sở hữu của hệ thống này hành động theo một luật: bỏ qua dưới 70%,
 * cân nhắc trên 70%. Nếu "70%" và "đo trên 100 mã khác, trong ba năm khác, với 11 quan sát độc
 * lập" không nằm cạnh nhau trên màn hình thì chỉ con số đầu tiên được đọc.
 *
 * # Thuần chuỗi, không chạm DOM
 *
 * Cùng lý do với `workspace/probabilityView.ts`: chạy được cả ở máy chủ (SSR) lẫn trình duyệt
 * (vẽ lại khi đổi kỳ hạn), và test được bằng giá trị cụ thể.
 */
import { escapeHtml as e } from '../../core/api/market';
import type { ReliabilityBin } from '../../core/api/types';
import type { Translate } from '../../core/i18n';

/**
 * Câu cảnh báo gọn "bằng chứng không nói về mã này", cho những chỗ không chở nổi cả khối.
 *
 * Trả chuỗi rỗng khi mã CÓ trong nhóm đã đo, và khi **chưa biết** (`null`/vắng): một màn hình
 * chưa biết thì không được nói chắc theo chiều nào.
 *
 * Đây là một CÂU, không phải một màu. Trang danh sách là nơi người chủ quét trước và hành động
 * theo một luật duy nhất; một sắc đỏ nhạt ở đó không phải lời cảnh báo, nó là trang trí.
 */
export function outOfPopulationNoteHtml(
    t: Translate,
    includes: boolean | null | undefined,
): string {
    if (includes !== false) return '';
    return `<small class="evidence-warning" data-in-population="false">${e(t('evidence.shortWarning'))}</small>`;
}

/** Ô hiệu chỉnh chứa `p` (`pLow <= p < pHigh`); `p = 1` rơi vào ô có `pHigh` bằng 1. Ô `n = 0` vẫn trả về. */
export function reliabilityBinFor(
    bins: readonly ReliabilityBin[],
    p: number,
): ReliabilityBin | null {
    return bins.find((b) => (p >= b.pLow && p < b.pHigh) || (p === 1 && b.pHigh === 1)) ?? null;
}
