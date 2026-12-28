/**
 * Ô nhập khung thời gian (`3D`, `2W`, `6M`) và tên hiển thị của một khung. Dựa trên
 * broker_intelligence `components/IntervalEntry.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid,
 * chỉ có khung ngày/tuần/tháng.
 */
import { createSignal, createUniqueId, onMount, type JSX } from 'solid-js';
import {
    isDailyTimeframe,
    parseChartTimeframe,
    timeframeCount,
    timeframeUnit,
    type ChartTimeframe,
} from '@merix/market';
import { useTranslations, type Locale, type Translate } from '@core/i18n';
import { terminalT, type TerminalT } from '../i18n';

export function formatTimeframe(
    tf: ChartTimeframe,
    t: TerminalT,
    core: Translate,
): { short: string; name: string } {
    if (isDailyTimeframe(tf))
        return { short: core(`chart.tf.${tf}`), name: core(`chart.tfName.${tf}`) };
    const unit = timeframeUnit(tf);
    const n = timeframeCount(tf);
    return { short: `${n}${core(`chart.tf.1${unit}`)}`, name: t(`timeframe.name.${unit}`, { n }) };
}

export function IntervalEntry(props: {
    locale: Locale;
    initial: string;
    onChoose(tf: ChartTimeframe): void;
    onClose(): void;
}): JSX.Element {
    const core = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const [text, setText] = createSignal(props.initial);
    const noteId = createUniqueId();
    const parsed = () => parseChartTimeframe(text());
    const invalid = () => text().trim() !== '' && parsed() === null;
    const preview = () => {
        const tf = parsed();
        if (tf !== null) return formatTimeframe(tf, tt, core).name;
        return invalid() ? tt('nav.intervalInvalid') : '';
    };
    let input: HTMLInputElement | undefined;
    // Con trỏ ở cuối: số vừa gõ mở ô này được gõ tiếp (`1` rồi `2W`).
    onMount(() => input?.focus());

    return (
        <div class="interval-entry">
            <input
                ref={(el) => (input = el)}
                type="text"
                class="search-input"
                aria-label={tt('nav.intervalEntry')}
                autocomplete="off"
                aria-invalid={invalid() ? 'true' : undefined}
                // Quay lại ô thì trình đọc màn hình đọc lại vì sao khung không hợp lệ.
                aria-describedby={invalid() ? noteId : undefined}
                value={text()}
                onInput={(event) => setText(event.currentTarget.value)}
                onKeyDown={(event) => {
                    if (event.isComposing || event.keyCode === 229) return;
                    if (event.key !== 'Enter' && event.key !== 'Escape') return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (event.key === 'Escape') return props.onClose();
                    const tf = parsed();
                    if (tf !== null) props.onChoose(tf);
                }}
            />
            <p id={noteId} class="search-notice" role="status">
                {preview()}
            </p>
        </div>
    );
}
