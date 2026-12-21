/**
 * Dựa trên broker_intelligence `components/MeasureReadout.tsx` (`750b1eb`); đã sửa: viết lại bằng
 * Solid, đặt trong ô biểu đồ thay vì dải trạng thái, giá viết hai chữ số thập phân như chú giải.
 */
import type { JSX } from 'solid-js';
import type { Measurement } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { signed } from '../../format';
import { terminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';

/** "+1.25% · 12 bars · +340.00": what the range being measured says (WP-21). */
export function measureText(measure: Measurement, locale: Locale): string {
    return terminalT(locale)('measure.readout', {
        percent: measure.percent === null ? '—' : `${signed(measure.percent, locale)}%`,
        bars: formatNumber(measure.bars, locale),
        move: signed(measure.move, locale),
    });
}

/** Dòng kết quả đo của ô, khi đang kéo hay đang chọn một hình đo. */
export function MeasureReadout(props: { measure: Measurement; locale: Locale }): JSX.Element {
    return (
        <p class="measure-readout" role="status" title={terminalT(props.locale)('measure.label')}>
            {measureText(props.measure, props.locale)}
        </p>
    );
}
