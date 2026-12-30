/** Hai danh sách của trang cảnh báo: cảnh báo đang có, và những lần đã báo. */
import { createUniqueId, For, Show, type JSX } from 'solid-js';
import { sessionDate } from '@merix/market';
import type { Locale } from '@core/i18n';
import type { AlertFire, AlertView } from '../../../tools/types';
import { alertsT, type AlertsKey } from '../../i18n/alerts';
import { writeDate } from '../../i18n/dates';
import { describeAlert, describeFire, describePast, explainState } from '../../tools/alerts';

export interface AlertListProps {
    locale: Locale;
    alerts: readonly AlertView[];
    /** Đã bấm xoá, còn hoàn tác được. */
    isPending(id: string): boolean;
    /** Đang chờ câu trả lời của một thay đổi. */
    isBusy(id: string): boolean;
    errorOf(id: string): string | null;
    onState(alert: AlertView, state: 'ACTIVE' | 'PAUSED'): void;
    onEdit(alert: AlertView): void;
    onDelete(alert: AlertView): void;
    onUndo(alert: AlertView): void;
    /** Biểu mẫu sửa, khi nó đang mở cho dòng này: đứng thay nội dung của dòng. */
    editor(id: string): JSX.Element;
    /** Phiên đã xét mà đầu danh sách nói rồi. */
    said: string | null;
    openSymbol(symbol: string): void;
}

/** Nút chính của một dòng; `null` khi không còn làm gì được ngoài xoá. `edit`: phải chọn hạn mới. */
function mainAction(alert: AlertView): { key: AlertsKey; to: 'ACTIVE' | 'PAUSED' | 'edit' } | null {
    const { state, stopReason, expiresOn, checkedSession } = alert;
    if (state === 'ACTIVE') return { key: 'alerts.pause', to: 'PAUSED' };
    if (state === 'STOPPED' && stopReason !== 'FAILED' && stopReason !== 'EXPIRED') return null;
    const today = sessionDate(Date.now());
    const over = expiresOn !== null && (expiresOn <= checkedSession || expiresOn < today);
    if (stopReason === 'EXPIRED' || over) return { key: 'alerts.newExpiry', to: 'edit' };
    return { key: `alerts.resume.${state}`, to: 'ACTIVE' };
}

export function AlertList(props: AlertListProps): JSX.Element {
    const t = alertsT(props.locale);
    const id = createUniqueId();
    const deleteId = (alert: AlertView) => `${id}-delete-${alert.alertId}`;
    const undoId = (alert: AlertView) => `${id}-undo-${alert.alertId}`;
    // Nút vừa bấm biến mất: tiêu điểm sang nút thay nó, không rơi xuống `<body>`.
    const focus = (at: string) => document.getElementById(at)?.focus();

    return (
        <ul class="alert-list">
            <For each={props.alerts}>
                {(alert) => {
                    const what = () => describeAlert(alert, props.locale);
                    const action = () => mainAction(alert);
                    const waiting = () => alert.state === 'ACTIVE' && alert.waitingForPrices;
                    const about = (key: AlertsKey) =>
                        t('alerts.about', { action: t(key), symbol: alert.symbol, what: what() });
                    const extras = () =>
                        [
                            alert.repeat && t('alerts.each'),
                            alert.expiresOn &&
                                alert.stopReason !== 'EXPIRED' &&
                                t('alerts.until', {
                                    date: writeDate(alert.expiresOn, props.locale),
                                }),
                            alert.indicator && t('alerts.pinned', { ...alert.indicator }),
                        ].filter(Boolean);
                    const run = () => {
                        const now = action();
                        if (!now || props.isBusy(alert.alertId)) return;
                        if (now.to === 'edit') props.onEdit(alert);
                        else props.onState(alert, now.to);
                    };
                    return (
                        <li class="alert-row" data-alert={alert.alertId}>
                            <Show
                                when={props.editor(alert.alertId)}
                                fallback={
                                    <Show
                                        when={!props.isPending(alert.alertId)}
                                        fallback={
                                            <p class="alert-gone" role="status">
                                                {t('alerts.deleted', { symbol: alert.symbol })}
                                                <button
                                                    type="button"
                                                    id={undoId(alert)}
                                                    class="btn btn-text"
                                                    onClick={() => {
                                                        props.onUndo(alert);
                                                        focus(deleteId(alert));
                                                    }}
                                                >
                                                    {t('alerts.undo')}
                                                </button>
                                            </p>
                                        }
                                    >
                                        <OpenSymbol
                                            symbol={alert.symbol}
                                            locale={props.locale}
                                            open={props.openSymbol}
                                        />
                                        <p class="alert-what">
                                            <bdi>{what()}</bdi>
                                        </p>
                                        <p class="alert-help">
                                            <strong class="alert-state" data-state={alert.state}>
                                                {t(
                                                    waiting()
                                                        ? 'alerts.state.waiting'
                                                        : `alerts.state.${alert.state}`,
                                                )}
                                                .
                                            </strong>{' '}
                                            {explainState(alert, props.locale, props.said)}
                                        </p>
                                        <Show when={extras().length}>
                                            <p class="alert-help">
                                                <bdi>{extras().join(' · ')}</bdi>
                                            </p>
                                        </Show>
                                        <Show when={alert.message}>
                                            <p class="alert-message" dir="auto">
                                                {alert.message}
                                            </p>
                                        </Show>
                                        <Show when={props.errorOf(alert.alertId)}>
                                            {(error) => (
                                                <p class="field-error" role="alert">
                                                    {error()}
                                                </p>
                                            )}
                                        </Show>
                                        <div class="alert-actions">
                                            <Show when={action()}>
                                                {(now) => (
                                                    <button
                                                        type="button"
                                                        class="btn btn-text"
                                                        aria-label={about(now().key)}
                                                        aria-disabled={props.isBusy(alert.alertId)}
                                                        onClick={run}
                                                    >
                                                        {t(now().key)}
                                                    </button>
                                                )}
                                            </Show>
                                            <Show when={action() && action()!.to !== 'edit'}>
                                                <button
                                                    type="button"
                                                    class="btn btn-text"
                                                    aria-label={about('alerts.edit')}
                                                    data-edit
                                                    onClick={() => props.onEdit(alert)}
                                                >
                                                    {t('alerts.edit')}
                                                </button>
                                            </Show>
                                            <button
                                                type="button"
                                                id={deleteId(alert)}
                                                class="btn btn-text"
                                                aria-label={about('alerts.delete')}
                                                onClick={() => {
                                                    props.onDelete(alert);
                                                    focus(undoId(alert));
                                                }}
                                            >
                                                {t('alerts.delete')}
                                            </button>
                                        </div>
                                    </Show>
                                }
                            >
                                {props.editor(alert.alertId)}
                            </Show>
                        </li>
                    );
                }}
            </For>
        </ul>
    );
}

function OpenSymbol(props: {
    symbol: string;
    locale: Locale;
    open(symbol: string): void;
}): JSX.Element {
    const label = () => alertsT(props.locale)('alerts.open', { symbol: props.symbol });
    return (
        <button
            type="button"
            class="alert-symbol"
            aria-label={label()}
            title={label()}
            onClick={() => props.open(props.symbol)}
        >
            {props.symbol}
        </button>
    );
}

export function FireList(props: {
    locale: Locale;
    fires: readonly { fire: AlertFire; alert: AlertView }[];
    openSymbol(symbol: string): void;
}): JSX.Element {
    return (
        <ul class="alert-list">
            <For each={props.fires}>
                {({ fire, alert }) => (
                    <li class="alert-row">
                        <OpenSymbol
                            symbol={alert.symbol}
                            locale={props.locale}
                            open={props.openSymbol}
                        />
                        <p class="alert-what">
                            <bdi>{describePast(fire, alert, props.locale)}</bdi>
                        </p>
                        <p class="alert-help">
                            <time dateTime={fire.session}>
                                {writeDate(fire.session, props.locale)}
                            </time>
                            {' · '}
                            {describeFire(fire, alert.kind, props.locale)}
                        </p>
                    </li>
                )}
            </For>
        </ul>
    );
}
