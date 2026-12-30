/**
 * Trang "Chi tiết mã" của thanh bên. Dựa trên broker_intelligence `components/SymbolDetails.tsx`
 * (`750b1eb`); đã sửa: viết lại bằng Solid; số liệu phiên từ `boardQuote` (giá, thay đổi, khối
 * lượng, tham chiếu, trần, sàn), bỏ giờ giao dịch, bước giá, tiền tệ; thêm khung dự báo MERIX.
 *
 * Khung dự báo giữ mọi bất biến của trang mã: HTML dựng bằng `forecastSummaryHtml` và
 * `reliabilityPanelHtml` với catalog chính, kỳ hạn `DEFAULT_HORIZON`; ở đây không tự tính hay tự
 * đặt tên một xác suất nào, và không vẽ gì lên biểu đồ.
 */
import {
    createEffect,
    createResource,
    createSignal,
    on,
    onCleanup,
    Show,
    type JSX,
} from 'solid-js';
import { PUBLIC_APP_NAME } from 'astro:env/client';
import { boardQuote, exchangeLabel } from '@core/api/board';
import type { MarketAsset } from '@core/api/market';
import { DEFAULT_HORIZON } from '@core/api/target';
import type { ForecastResponse } from '@core/api/types';
import { errorMessage, localePath, useTranslations, type Locale } from '@core/i18n';
import { toDisplayUnit } from '@merix/market';
import {
    focusRow,
    forecastSummaryHtml,
    reliabilityPanelHtml,
} from '@modules/workspace/probabilityView';
import { getMarket } from '../data/merixBars';
import { sectorName } from '../data/symbols';
import { terminalT } from '../i18n';
import { formatNumber } from '../i18n/numbers';
import '../i18n/vi-panels';
import { signed } from '../format';

export interface SymbolInfoProps {
    symbol: string;
    quote: MarketAsset | undefined;
    locale: Locale;
}

interface Loaded {
    symbol: string;
    res: ForecastResponse | null;
    error: { code: string; message?: string } | null;
}

export function SymbolInfo(props: SymbolInfoProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);

    // --- Dự báo: một lượt mỗi mã; đổi mã thì lượt cũ bị huỷ và kết quả của nó bị bỏ.
    const [forecast, setForecast] = createSignal<Loaded | null>(null);
    let controller: AbortController | undefined;
    createEffect(
        on(
            () => props.symbol,
            (symbol) => {
                controller?.abort();
                const c = (controller = new AbortController());
                setForecast(null);
                const query = new URLSearchParams({ kind: 'forecast', symbol });
                getMarket<ForecastResponse>(query, c.signal).then(
                    (res) => c.signal.aborted || setForecast({ symbol, res, error: null }),
                    (error: { code: string; message?: string }) =>
                        c.signal.aborted || setForecast({ symbol, res: null, error }),
                );
            },
        ),
    );
    onCleanup(() => controller?.abort());

    // --- Số liệu phiên.
    const q = () => (props.quote ? boardQuote(props.quote) : null);
    const unit = () => (props.quote?.level === 'STOCK' ? 'VND' : 'POINT');
    const price = (v: number | null | undefined) =>
        v == null ? '—' : formatNumber(toDisplayUnit(v, unit()), props.locale, { precision: 2 });
    const type = () => {
        const level = props.quote?.level;
        if (level === 'STOCK') return tt('search.typeStock');
        if (level === 'MARKET') return tt('search.typeIndex');
        return level === 'SECTOR' ? tt('search.typeSector') : '—';
    };
    const [sector] = createResource(() => props.quote?.sector || undefined, sectorName);

    const line = (label: string, value: string) => (
        <div class="detail-row">
            <span class="detail-label">{label}</span>
            <span class="detail-value">{value}</span>
        </div>
    );

    return (
        <section class="symbol-info" aria-label={tt('details.title')}>
            <div class="detail-name">
                <span class="ticker">{props.symbol}</span>
                <span class="muted">{props.quote?.name ?? ''}</span>
            </div>
            <div class="detail-quote">
                <span class="detail-last num">{price(q()?.price)}</span>
                <Show when={q()?.change != null}>
                    <span class={`detail-change num ${q()!.tone ?? 'ref'}`}>
                        {signed(toDisplayUnit(q()!.change!, unit()), props.locale)}
                        <Show when={q()!.changePct !== null}>
                            {` (${signed(q()!.changePct! * 100, props.locale)}%)`}
                        </Show>
                    </span>
                </Show>
            </div>
            {line(
                t('priceBar.volume'),
                q()?.volume == null
                    ? '—'
                    : formatNumber(q()!.volume!, props.locale, { compact: true }),
            )}
            {line(t('priceBar.ref'), price(q()?.ref))}
            <Show when={q()?.limits}>
                {(limits) => (
                    <>
                        {line(t('priceBar.ceil'), price(limits().ceil))}
                        {line(t('priceBar.floor'), price(limits().floor))}
                    </>
                )}
            </Show>
            {line(tt('details.exchange'), exchangeLabel(props.quote?.exchange ?? null) || '—')}
            {line(tt('details.type'), type())}
            <Show when={props.quote?.level === 'STOCK'}>
                {line(tt('details.sector'), sector() || props.quote?.sector || '—')}
            </Show>

            <section class="symbol-forecast">
                <h3 class="detail-heading">{t('forecast.heading', PUBLIC_APP_NAME)}</h3>
                <Show
                    when={forecast()}
                    fallback={<p class="forecast-summary mute">{t('load.stocks')}</p>}
                >
                    {(f) => (
                        <Show
                            when={f().res}
                            fallback={
                                <p class="forecast-summary forecast-error">
                                    {errorMessage(t, f().error ?? { code: 'UNKNOWN' }, {
                                        symbol: f().symbol,
                                    })}
                                </p>
                            }
                        >
                            {(res) => {
                                // Phản hồi thiếu `horizons` thì coi như rỗng: hiện câu "không có kết quả".
                                const horizons = res().horizons ?? [];
                                const focus = focusRow(horizons, DEFAULT_HORIZON);
                                return (
                                    <>
                                        <div
                                            class="forecast-summary"
                                            innerHTML={forecastSummaryHtml(
                                                t,
                                                horizons,
                                                DEFAULT_HORIZON,
                                            )}
                                        />
                                        <Show when={focus}>
                                            {(row) => (
                                                <div class="fc-trust">
                                                    <h3 class="detail-heading">
                                                        {t('reliability.heading')}
                                                    </h3>
                                                    <div
                                                        class="pb"
                                                        innerHTML={reliabilityPanelHtml(t, row())}
                                                    />
                                                </div>
                                            )}
                                        </Show>
                                    </>
                                );
                            }}
                        </Show>
                    )}
                </Show>
                <p class="symbol-disclaimer mute">
                    {forecast()?.res?.disclaimer ?? t('common.notAdvice')}
                </p>
            </section>

            <a class="detail-link" href={localePath(props.locale, '/asset/' + props.symbol)}>
                {tt('details.openAssetPage')}
            </a>
        </section>
    );
}
