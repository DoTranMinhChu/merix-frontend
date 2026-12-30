/** Trang cảnh báo: chỗ giữ, task 11 của kế hoạch 6a thay thân. */
import type { JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { Workbench } from '../../formula/protocol';
import type { AlertDraft } from './types';

export interface AlertsPanelProps {
    locale: Locale;
    signedIn: boolean;
    /** `n` tăng mỗi lần yêu cầu: đặt lại đúng cảnh báo vừa bỏ vẫn là yêu cầu mới. */
    draft: (AlertDraft & { n: number }) | null;
    /** Mốc giá của nến đang vẽ; `null` khi không ô nào đang vẽ mã này. */
    priceBasis(symbol: string): string | null;
    /** Giá đóng cửa của phiên mới nhất, đơn vị của biểu đồ; `null` như trên và khi đang phát lại. */
    lastClose(symbol: string): number | null;
    loadHost(): Promise<Workbench>;
    /** Mở mã ở ô đang chọn. */
    openSymbol(symbol: string): void;
}

export function AlertsPanel(_props: AlertsPanelProps): JSX.Element {
    return null;
}
