/**
 * Thanh mốc thời gian dưới mỗi ô. Dựa trên broker_intelligence `components/RangeBar.tsx`
 * (`750b1eb`), chỉ phần 1b: sáu mốc, không đi tới ngày, không đồng hồ, không công tắc thang giá.
 * Chữ mốc lấy từ catalog chính (`chart.range.*`), như thanh công cụ của trang mã.
 */
import { createSignal, For, type JSX } from 'solid-js';
import { useTranslations, type Locale } from '@core/i18n';
import { RANGES } from '../assetChart';
import type { RangeId } from '../workspace/storage';

export interface RangeBarProps {
    /** null: ô đang hiện khoảng liên kết, không mốc nào đang chọn. */
    range: RangeId | null;
    locale: Locale;
    onRange(r: RangeId): Promise<void>;
}

export function RangeBar(props: RangeBarProps): JSX.Element {
    const t = useTranslations(props.locale);
    const [busy, setBusy] = createSignal(false);
    const pick = (r: RangeId) => {
        // Lỗi tải đã hiện ở dòng trạng thái của ô; ở đây chỉ cần biết lúc xong.
        const done = props.onRange(r).catch(() => {});
        // `ALL` tải lùi tới hết lịch sử, có thể nhiều trang: khoá thanh tới khi xong.
        if (r !== 'ALL') return;
        setBusy(true);
        void done.then(() => setBusy(false));
    };
    return (
        <div
            class="range-bar"
            role="group"
            aria-label={t('chart.ranges')}
            aria-busy={busy() ? 'true' : 'false'}
        >
            <For each={RANGES}>
                {(r) => (
                    <button
                        type="button"
                        class="range-preset"
                        classList={{ on: props.range === r }}
                        aria-pressed={props.range === r}
                        title={t(`chart.rangeName.${r}`)}
                        disabled={busy()}
                        onClick={() => pick(r)}
                    >
                        {t(`chart.range.${r}`)}
                    </button>
                )}
            </For>
        </div>
    );
}
