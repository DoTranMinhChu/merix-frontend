/**
 * Chạy công thức từng câu lệnh trong worker của trình soạn. Dựa trên broker_intelligence
 * `ide/DebugPanel.tsx` (`750b1eb`); đã sửa: phiên gỡ lỗi nằm trong worker, chọn nến theo ngày. Mã,
 * tham số hay nến đổi thì phiên dừng: các bước của nó không còn là của công thức đang thấy.
 */
import { createEffect, createSignal, For, on, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { NO_VALUE } from '@core/i18n/format';
import { dayOf } from '../../data/merixBars';
import {
    PREVIEW_ID,
    type DebugStep,
    type Failure,
    type Params,
    type Workbench,
} from '../../formula/protocol';
import type { TerminalT } from '../../i18n';
import type { EditorT } from '../../i18n/editor';
import { formatNumber } from '../../i18n/numbers';
import { failureText } from '../../indicators/lines';
import type { EditorChart } from './EditorPanel';

export function DebugPanel(props: {
    loadHost(): Promise<Workbench>;
    source: string;
    params: Params;
    chart: EditorChart | null;
    /** `source` không còn lỗi. */
    fine: boolean;
    onLine(line: number | null): void;
    locale: Locale;
    t: EditorT;
    tt: TerminalT;
}): JSX.Element {
    const [step, setStep] = createSignal<DebugStep | null>(null);
    const [failure, setFailure] = createSignal('');
    /** Ngày đã chọn; `null` là nến cuối. */
    const [day, setDay] = createSignal<string | null>(null);
    let workbench: Workbench | undefined;
    let turn = 0;
    let busy = false;

    const bars = () => props.chart?.bars ?? [];
    /** Nến cuối cùng không sau ngày đã chọn. */
    const barIndex = () => {
        const wanted = day();
        let at = bars().length - 1;
        while (wanted !== null && at > 0 && dayOf(bars()[at]!.time) > wanted) at -= 1;
        return at;
    };

    const stop = () => {
        turn += 1;
        busy = false;
        workbench?.debugStop();
        setStep(null);
        setFailure('');
        props.onLine(null);
    };
    createEffect(on([() => props.source, () => props.params, () => props.chart], stop));
    onCleanup(stop);

    /** Một lúc một lời gọi: bước sau tính từ bước trước. */
    const call = async (ask: (host: Workbench) => Promise<DebugStep | Failure>) => {
        if (busy) return;
        busy = true;
        const mine = turn;
        const reply = await props
            .loadHost()
            .then((host) => ask((workbench = host)))
            .catch((): Failure => ({ ok: false, reason: 'crashed', diagnostics: [] }));
        if (mine !== turn) return;
        busy = false;
        if (!('ok' in reply)) {
            setFailure('');
            setStep(reply);
            props.onLine(reply.done ? null : reply.line);
        } else if (reply.reason !== 'superseded') {
            stop();
            setFailure(failureText(reply.reason, props.tt, PREVIEW_ID));
        }
    };
    const start = () =>
        void call((host) => {
            const { bars, timeframe } = props.chart!;
            return host.debugStart(props.source, props.params, bars, timeframe);
        });
    const go = (to: 'next' | 'end') => void call((host) => host.debugStep(to, barIndex()));

    return (
        <Show
            when={props.fine && bars().length > 0}
            fallback={
                <p class="editor-note">
                    {props.t(props.fine ? 'results.noBars' : 'debug.fixFirst')}
                </p>
            }
        >
            <div class="editor-row">
                <Show
                    when={step()}
                    fallback={
                        <button type="button" class="btn btn-secondary" onClick={start}>
                            {props.t('debug.start')}
                        </button>
                    }
                >
                    {(now) => (
                        <>
                            <button
                                type="button"
                                class="btn btn-secondary"
                                aria-disabled={now().done}
                                onClick={() => !now().done && go('next')}
                            >
                                {props.t('debug.next')}
                            </button>
                            <button
                                type="button"
                                class="btn btn-secondary"
                                aria-disabled={now().done}
                                onClick={() => !now().done && go('end')}
                            >
                                {props.t('debug.end')}
                            </button>
                            <button type="button" class="btn btn-secondary" onClick={stop}>
                                {props.t('debug.stop')}
                            </button>
                        </>
                    )}
                </Show>
                <label class="editor-inline">
                    {props.t('debug.bar')}
                    <input
                        type="date"
                        min={dayOf(bars()[0]!.time)}
                        max={dayOf(bars().at(-1)!.time)}
                        value={dayOf(bars()[barIndex()]!.time)}
                        onChange={(event) => {
                            setDay(event.currentTarget.value || null);
                            // Đã chạy hết thì đọc lại ngay; đang giữa chừng thì áp ở bước sau.
                            if (step()?.done) go('end');
                        }}
                    />
                </label>
            </div>
            <Show when={failure()}>
                <p class="editor-note bad" role="alert">
                    {failure()}
                </p>
            </Show>
            <Show when={step()}>
                {(now) => (
                    <>
                        <Show when={now().done}>
                            <p class="editor-note" role="status">
                                {props.t('debug.done')}
                            </p>
                        </Show>
                        <Show
                            when={now().values.length > 0}
                            fallback={<p class="editor-note">{props.t('debug.noNames')}</p>}
                        >
                            <dl class="editor-values">
                                <For each={now().values}>
                                    {({ name, value }) => (
                                        <div classList={{ current: now().names.includes(name) }}>
                                            <dt>{name}</dt>
                                            <dd>
                                                {value === null
                                                    ? NO_VALUE
                                                    : formatNumber(value, props.locale)}
                                            </dd>
                                        </div>
                                    )}
                                </For>
                            </dl>
                        </Show>
                    </>
                )}
            </Show>
        </Show>
    );
}
