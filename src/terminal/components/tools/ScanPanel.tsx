/** Bảng lọc mã: chỗ giữ, task 9 của kế hoạch 6a thay thân. */
import type { JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { Workbench } from '../../formula/protocol';
import type { ToolTarget } from './types';

export interface ScanPanelProps {
    locale: Locale;
    target: ToolTarget | null;
    signedIn: boolean;
    loadHost(): Promise<Workbench>;
    /** Mở mã ở ô đang chọn. */
    openSymbol(symbol: string): void;
    /** Vào danh mục đang mở; mã đã có hay danh mục đầy thì bỏ qua, so `watchlist()` trước và sau. */
    addToWatchlist(symbols: readonly string[]): void;
    /** Mã của danh mục đang mở. */
    watchlist(): readonly string[];
}

export function ScanPanel(_props: ScanPanelProps): JSX.Element {
    return null;
}
