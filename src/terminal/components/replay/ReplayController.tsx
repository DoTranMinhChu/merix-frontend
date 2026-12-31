/**
 * Giữ trạng thái phát lại, hẹn giờ chạy, và nói ô vẽ tới con trỏ. `ChartCell` gỡ nó là thoát phát
 * lại.
 */
import { createEffect, createMemo, createSignal, on, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { ChartCell } from '../../chartCell';
import {
    pause,
    play,
    seek,
    setSpeed,
    startReplay,
    step,
    stepBack,
    type ReplayState,
} from '../../replay/state';
import { ReplayBar } from './ReplayBar';
import { ReplayPicker } from './ReplayPicker';

export interface ReplayAsk {
    /** Chỉ số từ 0; `null` là mở lớp chọn nến. */
    readonly at: number | null;
}

export interface ReplayControllerProps {
    cell: ChartCell;
    /** Mỗi lần xin là một đối tượng mới. */
    ask: ReplayAsk;
    locale: Locale;
    /** Của ô và khung biểu đồ (px). */
    width: number;
    top: number;
    height: number;
    /** `ChartCell` gỡ lớp này và ô vẽ lại đủ nến. */
    onClose(): void;
    focusChart(): void;
}

export function ReplayController(props: ReplayControllerProps): JSX.Element {
    const [replay, setReplay] = createSignal<ReplayState | null>(null);
    const [picking, setPicking] = createSignal(false);
    const update = (rule: (s: ReplayState) => ReplayState) => setReplay((s) => s && rule(s));
    /**
     * Nến đã chọn khi ô chưa `ready`: áp khi ô sẵn sàng. Giữ theo thời gian, vì lần nạp lại có thể
     * đánh số lại nến.
     */
    let pending: number | null = null;

    const begin = (index: number) => {
        props.cell.startReplay(index);
        if (!props.cell.isReplaying()) {
            pending = props.cell.replayTimeAt(index);
            return;
        }
        pending = null;
        setPicking(false);
        setReplay(startReplay(props.cell.replayTotal(), index + 1));
    };
    /** Đang phát lại thì tua tới đó. */
    const startAt = (index: number) => {
        if (replay()) update((s) => seek(s, index + 1));
        else begin(index);
    };
    onCleanup(
        props.cell.onStatus((s) => {
            if (pending === null) return;
            if (s.kind === 'ready') begin(Math.max(0, props.cell.replayIndexAt(pending)));
            else if (s.kind !== 'loading') {
                // Lỗi hay không có nến: dòng trạng thái của ô đã báo; thôi chờ, đóng lớp chọn.
                pending = null;
                props.onClose();
                props.focusChart();
            }
        }),
    );
    createEffect(
        on(
            () => props.ask,
            (ask) => {
                if (ask.at !== null) return startAt(ask.at);
                // Xin phát lại khi đang phát thì thoát rồi chọn nến lại.
                if (replay()) props.cell.stopReplay();
                setReplay(null);
                setPicking(true);
            },
        ),
    );
    createEffect(on(replay, (r) => r && props.cell.replayTo(r.index - 1), { defer: true }));
    // Tới cuối thì `step` tự dừng, nên hẹn giờ cũng dừng.
    const clock = createMemo(() => {
        const r = replay();
        return r?.playing ? r.speed : 0;
    });
    createEffect(() => {
        const speed = clock();
        if (speed === 0) return;
        const timer = setInterval(() => update(step), 1000 / speed);
        onCleanup(() => clearInterval(timer));
    });

    return (
        <>
            <Show when={picking()}>
                <ReplayPicker
                    cell={props.cell}
                    locale={props.locale}
                    top={props.top}
                    height={props.height}
                    onPick={(index) => {
                        begin(index);
                        if (replay()) props.focusChart();
                    }}
                    onCancel={() => props.onClose()}
                />
            </Show>
            <Show when={replay()}>
                {(r) => (
                    <ReplayBar
                        locale={props.locale}
                        state={r()}
                        width={props.width}
                        onPlay={() => update(play)}
                        onPause={() => update(pause)}
                        onStep={() => update(step)}
                        onStepBack={() => update(stepBack)}
                        onSpeed={(speed) => update((s) => setSpeed(s, speed))}
                        onSeek={(index) => update((s) => seek(s, index))}
                        onStop={() => {
                            props.onClose();
                            props.focusChart();
                        }}
                    />
                )}
            </Show>
        </>
    );
}
