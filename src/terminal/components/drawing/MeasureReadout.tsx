import { Show, type JSX } from 'solid-js';
import type { Measurement } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { NO_VALUE } from '@core/i18n/format';
import { signed } from '../../format';
import { terminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';

/** Dạng "+1.25% · 12 bars · +340.00". */
export function measureText(measure: Measurement, locale: Locale): string {
    return terminalT(locale)('measure.readout', {
        percent: measure.percent === null ? NO_VALUE : `${signed(measure.percent, locale)}%`,
        bars: formatNumber(measure.bars, locale),
        move: signed(measure.move, locale),
    });
}

/**
 * Vùng `role="status"` luôn có mặt (chỉ nội dung đổi), nếu không trình đọc màn hình bỏ qua lần đo
 * đầu tiên.
 */
export function MeasureReadout(props: {
    measure: Measurement | null;
    locale: Locale;
}): JSX.Element {
    return (
        <div class="measure-status" role="status">
            <Show when={props.measure}>
                {(m) => (
                    <p class="measure-readout" title={terminalT(props.locale)('measure.label')}>
                        {measureText(m(), props.locale)}
                    </p>
                )}
            </Show>
        </div>
    );
}
