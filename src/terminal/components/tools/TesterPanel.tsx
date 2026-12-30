/** Bảng kiểm thử và tối ưu: chỗ giữ, task 10 của kế hoạch 6a thay thân. */
import type { JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { Workbench } from '../../formula/protocol';
import type { ToolTarget } from './types';

export interface TesterPanelProps {
    locale: Locale;
    target: ToolTarget | null;
    signedIn: boolean;
    loadHost(): Promise<Workbench>;
    /** Mã và khung của ô đang chọn. */
    chart: { symbol: string; timeframe: string } | null;
    /** Chỉ báo có `buy()` ở ô đang chọn. */
    choices(): readonly ToolTarget[];
}

export function TesterPanel(_props: TesterPanelProps): JSX.Element {
    return null;
}
