/** Kết quả một lần kiểm thử: các con số chính, điều cần biết về chúng, rồi danh sách lệnh. */
import { For, Show, type JSX } from 'solid-js';
import { LIMITS, type Trade } from '@merix/analysis';
import type { Locale } from '@core/i18n';
import { NO_VALUE } from '@core/i18n/format';
import { dayOf } from '../../data/merixBars';
import type { TestResult } from '../../formula/tester';
import { writeDate } from '../../i18n/dates';
import { formatNumber } from '../../i18n/numbers';
import type { TesterKey, TesterT } from '../../i18n/tester';

/** Số có dấu cộng hay trừ, để lãi và lỗ không chỉ khác nhau ở màu. */
export function signedNumber(value: number, locale: Locale, precision: number): string {
    // Làm tròn trước khi xét dấu: −0,001 không được thành "−0,00".
    const shown = Number(value.toFixed(precision));
    const sign = shown > 0 ? '+' : shown < 0 ? '\u2212' : '';
    return sign + formatNumber(Math.abs(shown), locale, { precision });
}

export function percent(fraction: number | null, locale: Locale, precision = 2): string {
    return fraction === null ? NO_VALUE : `${signedNumber(fraction * 100, locale, precision)}%`;
}

/** Số hiện ra là 0,00% thì không có màu. */
export const tone = (value: number | null) => ({
    gain: value !== null && value >= 0.00005,
    loss: value !== null && value <= -0.00005,
});

const MISSED = ['locked', 'noTrading', 'tooSmall'] as const;

export function TestReport(props: { locale: Locale; t: TesterT; result: TestResult }): JSX.Element {
    const report = () => props.result.report;
    const money = () => props.result.unit === 'VND';
    const plain = (value: number | null, precision: number) =>
        value === null
            ? NO_VALUE
            : formatNumber(value, props.locale, { precision }).replace('-', '\u2212');
    const missed = () =>
        MISSED.filter((why) => report().missed[why] > 0)
            .map((why) => props.t(`tester.missed.${why}`, { count: report().missed[why] }))
            .join(', ');

    const Figure = (own: { name: TesterKey; value: string; of?: number | null }) => (
        <div>
            <dt>{props.t(own.name)}</dt>
            <dd classList={tone(own.of ?? null)}>{own.value}</dd>
        </div>
    );
    return (
        <>
            <dl class="tester-figures">
                <Figure
                    name="tester.profit"
                    value={percent(report().totalReturn, props.locale)}
                    of={report().totalReturn}
                />
                <Figure
                    name="tester.hold"
                    value={percent(report().holdReturn, props.locale)}
                    of={report().holdReturn}
                />
                <Figure
                    name="tester.drawdown"
                    value={percent(-report().maxDrawdown, props.locale)}
                />
                <Figure name="tester.trades" value={plain(report().trades, 0)} />
                <Figure
                    name="tester.winRate"
                    value={
                        report().winRate === null
                            ? NO_VALUE
                            : `${plain(report().winRate! * 100, 1)}%`
                    }
                />
                <Figure name="tester.profitFactor" value={plain(report().profitFactor, 2)} />
                <Figure
                    name="tester.cagr"
                    value={percent(report().cagr, props.locale)}
                    of={report().cagr}
                />
                <Figure name="tester.sharpe" value={plain(report().sharpe, 2)} />
            </dl>
            <p class="tester-note">{props.t('tester.about.drawdown')}</p>
            <p class="tester-note">{props.t('tester.about.sharpe')}</p>
            {/* `trades` chỉ đếm lệnh đã đóng: một lệnh mở duy nhất cũng là quá ít. */}
            <Show when={props.result.trades.length > 0 && report().trades < LIMITS.fewTrades}>
                <p class="tester-note warn">
                    {props.t('tester.fewTradesNote', { count: LIMITS.fewTrades })}
                </p>
            </Show>
            <Show when={props.result.trades.length === 0}>
                <p class="tester-note">{props.t('tester.noTrades')}</p>
            </Show>
            <Show when={report().openProfit !== null}>
                <p class="tester-note">
                    {props.t(money() ? 'tester.openTrade' : 'tester.openTradeOnly', {
                        date: writeDate(props.result.to, props.locale),
                        profit: signedNumber(report().openProfit! * 1_000, props.locale, 0),
                    })}
                </p>
            </Show>
            <Show when={missed()}>
                <p class="tester-note">{props.t('tester.missed', { list: missed() })}</p>
            </Show>
            <Show when={report().filledOpens > 0}>
                <p class="tester-note">
                    {props.t('tester.filledOpens', { count: report().filledOpens })}
                </p>
            </Show>
            <Show when={props.result.trades.length > 0}>
                <p class="tester-note">
                    {props.t(money() ? 'tester.priceNote' : 'tester.pointNote')}
                </p>
                <Trades locale={props.locale} t={props.t} result={props.result} money={money()} />
            </Show>
        </>
    );
}

interface Column {
    key: TesterKey;
    text(trade: Trade): string;
    /** Số quyết định màu. */
    of?(trade: Trade): number;
}

/**
 * Khung hẹp thì CSS bày mỗi dòng thành một thẻ, tên cột lấy từ `data-label`. `role` ghi rõ vì đổi
 * `display` của bảng làm trình đọc màn hình mất cấu trúc bảng.
 */
function Trades(props: {
    locale: Locale;
    t: TesterT;
    result: TestResult;
    money: boolean;
}): JSX.Element {
    const day = (time: number) => writeDate(dayOf(time), props.locale);
    const price = (value: number) => formatNumber(value, props.locale, { precision: 2 });
    const columns = (): Column[] => [
        { key: 'tester.bought', text: (trade) => day(trade.entryTime) },
        { key: 'tester.buyPrice', text: (trade) => price(trade.entryPrice) },
        {
            key: 'tester.sold',
            text: (trade) => (trade.open ? props.t('tester.holding') : day(trade.exitTime)),
        },
        { key: 'tester.sellPrice', text: (trade) => price(trade.exitPrice) },
        ...(props.money
            ? [
                  {
                      key: 'tester.quantity' as const,
                      text: (trade: Trade) =>
                          formatNumber(trade.quantity, props.locale, { precision: 0 }),
                  },
              ]
            : []),
        {
            key: 'tester.tradeReturn',
            text: (trade) =>
                percent(trade.profit / (trade.entryPrice * trade.quantity), props.locale),
            of: (trade) => trade.profit,
        },
        ...(props.money
            ? [
                  {
                      key: 'tester.tradeMoney' as const,
                      text: (trade: Trade) => signedNumber(trade.profit * 1_000, props.locale, 0),
                      of: (trade: Trade) => trade.profit,
                  },
              ]
            : []),
    ];
    return (
        <div class="tester-frame">
            <table class="tester-table tester-trades" role="table">
                <caption>{props.t('tester.tradeList')}</caption>
                <thead role="rowgroup">
                    <tr role="row">
                        <For each={columns()}>
                            {(column) => (
                                <th scope="col" role="columnheader">
                                    {props.t(column.key)}
                                </th>
                            )}
                        </For>
                    </tr>
                </thead>
                <tbody role="rowgroup">
                    <For each={props.result.trades.toReversed()}>
                        {(trade) => (
                            <tr role="row">
                                <For each={columns()}>
                                    {(column) => (
                                        <td
                                            role="cell"
                                            data-label={props.t(column.key)}
                                            classList={tone(column.of?.(trade) ?? null)}
                                        >
                                            {column.text(trade)}
                                        </td>
                                    )}
                                </For>
                            </tr>
                        )}
                    </For>
                </tbody>
            </table>
        </div>
    );
}
