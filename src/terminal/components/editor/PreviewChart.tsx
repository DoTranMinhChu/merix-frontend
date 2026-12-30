/**
 * Biểu đồ nhỏ vẽ công thức đang gõ trên nến của ô đang chọn, bằng chính lớp chỉ báo của biểu đồ lớn.
 * Không đụng chỉ báo đã lưu của ô.
 */
import { createEffect, on, onCleanup, onMount, type JSX } from 'solid-js';
import { createChart, type Bar } from '@merix/chart';
import type { Locale } from '@core/i18n';
import type { BarsRef } from '../../formula/protocol';
import type { IndicatorInstance } from '../../indicators/instance';
import { createIndicatorLayer } from '../../indicators/layer';
import { currentTheme, onTheme } from '../../theme';

const NO_BARS: readonly Bar[] = [];

export function PreviewChart(props: {
    locale: Locale;
    /** Phiên bản mang `PREVIEW_ID` cùng tham số đang thử; `null` khi chưa có công thức chạy được. */
    instance: IndicatorInstance | null;
    bars: readonly Bar[] | undefined;
    /** `bars` là khoảng nào của mã nào. */
    barsRef: BarsRef | null | undefined;
    label: string;
}): JSX.Element {
    let el!: HTMLDivElement;
    onMount(() => {
        const chart = createChart(el, {
            theme: currentTheme(),
            locale: props.locale === 'vi' ? 'vi-VN' : 'en-US',
            timeZone: 'Asia/Ho_Chi_Minh',
            autoSize: true,
        });
        const listening = new AbortController();
        onTheme((theme) => chart.setTheme(theme), listening.signal);
        const candles = chart.addCandlestickSeries();
        const layer = createIndicatorLayer(chart, () => props.barsRef ?? null);
        createEffect(
            on(
                () => props.bars ?? NO_BARS,
                (bars) => {
                    // Có thể đã sang mã khác: đường cũ không được nằm trên nến mới.
                    layer.forget();
                    candles.setData(bars);
                    layer.recompute();
                },
            ),
        );
        createEffect(
            on(
                () => props.instance,
                (instance) => layer.set(instance ? [instance] : []),
            ),
        );
        onCleanup(() => {
            listening.abort();
            layer.dispose();
            chart.destroy();
        });
    });
    return <div ref={el} class="editor-preview" role="group" aria-label={props.label} />;
}
