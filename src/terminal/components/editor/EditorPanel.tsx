/**
 * Chỗ giữ của trình soạn công thức: mới có hợp đồng, chưa vẽ gì. Luôn nạp chậm (`lazy`), nên nơi
 * khác chỉ được `import type` từ đây.
 */
import type { JSX } from 'solid-js';
import type { Bar } from '@merix/chart';
import type { Locale } from '@core/i18n';
import type { UserDefId, Workbench } from '../../formula/protocol';

export type EditorTarget =
    { kind: 'new' } | { kind: 'draft'; id: string } | { kind: 'fork'; versionId: number };
/** `n` tăng mỗi lần yêu cầu: mở lại đúng thứ vừa đóng vẫn là yêu cầu mới. */
export type EditorRequest = EditorTarget & { n: number };

export interface EditorChart {
    symbol: string;
    timeframe: string;
    bars: readonly Bar[];
}

export interface EditorPanelProps {
    locale: Locale;
    storage: Storage | null;
    view: 'editor' | 'results';
    loadHost(): Promise<Workbench>;
    /** Ô đang chọn. */
    chart: EditorChart | null;
    request: EditorRequest | null;
    addToChart(defId: UserDefId): 'added' | 'present' | 'limit';
}

export function EditorPanel(_props: EditorPanelProps): JSX.Element {
    return null;
}
