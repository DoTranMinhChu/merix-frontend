/**
 * Thanh mốc thời gian dưới mỗi ô. Dựa trên broker_intelligence `components/RangeBar.tsx`
 * (`750b1eb`); đã sửa: sáu mốc của MERIX, không đồng hồ, không gập thành menu. Bên trái là mốc và
 * nút "Tới ngày"; bên phải ba công tắc thang giá hay dùng nhất (%, log, tự khớp), để khỏi mở menu
 * trục giá. Chữ mốc lấy từ catalog chính (`chart.range.*`), như thanh công cụ của trang mã.
 */
import { createSignal, For, type JSX } from 'solid-js';
import type { PriceScaleMode } from '@merix/chart';
import { useTranslations, type Locale } from '@core/i18n';
import { RANGES } from '../assetChart';
import { terminalT } from '../i18n';
import type { RangeId } from '../workspace/storage';
import { Icon } from './icons';

export interface RangeBarProps {
    /** null: ô đang hiện khoảng không theo mốc (liên kết, tới ngày), không mốc nào sáng. */
    range: RangeId | null;
    locale: Locale;
    onRange(r: RangeId): Promise<void>;
    scaleMode: PriceScaleMode;
    /** Thang giá chính đang tự khớp; không lưu. */
    autoScaled: boolean;
    /** Bật tắt thang của nút (`toggleScaleMode`): bấm lại nút đang sáng thì về tuyến tính. */
    onScaleMode(mode: 'logarithmic' | 'percentage'): void;
    /** Ô đang so sánh: thang khoá ở phần trăm, hai công tắc tắt. */
    scaleLocked?: boolean;
    onAutoScale(): void;
    onGoToDate(): void;
}

export function RangeBar(props: RangeBarProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const [busy, setBusy] = createSignal(false);
    const pick = (r: RangeId) => {
        // Lỗi tải đã hiện ở dòng trạng thái của ô; ở đây chỉ cần biết lúc xong.
        const done = props.onRange(r).catch(() => {});
        // `ALL` tải lùi tới hết lịch sử, có thể nhiều trang: khoá thanh tới khi xong.
        if (r !== 'ALL') return;
        setBusy(true);
        void done.then(() => setBusy(false));
    };
    // Hai công tắc thang, cùng quy tắc với Alt+L và Alt+P (`toggleScaleMode`); khoá khi so sánh.
    const switches = [
        { mode: 'percentage', label: tt('scale.percent'), text: '%' },
        { mode: 'logarithmic', label: tt('scale.log'), text: 'log' },
    ] as const;
    return (
        <div
            class="range-bar"
            // Cuộn khi nhận tiêu điểm của trình duyệt bỏ qua `scroll-padding`: tự cuộn để mốc ra
            // khỏi nhóm công tắc dính bên phải.
            onFocusIn={(e) =>
                (e.target as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' })
            }
        >
            <div
                class="range-presets"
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
                <button
                    type="button"
                    class="range-preset"
                    title={tt('nav.goToDate')}
                    aria-label={tt('nav.goToDate')}
                    aria-haspopup="dialog"
                    disabled={busy()}
                    onClick={() => props.onGoToDate()}
                >
                    <Icon name="calendar" />
                </button>
            </div>
            <div class="range-scale">
                <For each={switches}>
                    {(each) => (
                        <button
                            type="button"
                            class="range-switch"
                            classList={{ on: props.scaleMode === each.mode }}
                            aria-pressed={props.scaleMode === each.mode}
                            title={props.scaleLocked ? tt('scale.lockedByCompare') : each.label}
                            aria-label={each.label}
                            aria-description={
                                props.scaleLocked ? tt('scale.lockedByCompare') : undefined
                            }
                            disabled={props.scaleLocked}
                            onClick={() => props.onScaleMode(each.mode)}
                        >
                            {each.text}
                        </button>
                    )}
                </For>
                <button
                    type="button"
                    class="range-switch"
                    classList={{ on: props.autoScaled }}
                    aria-pressed={props.autoScaled}
                    title={tt('scale.auto')}
                    aria-label={tt('scale.auto')}
                    onClick={() => props.onAutoScale()}
                >
                    A
                </button>
            </div>
        </div>
    );
}
