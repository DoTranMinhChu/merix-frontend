/**
 * Phát lại của một ô, nạp chậm: giữ trạng thái phát lại và lớp chọn nến, hẹn giờ chạy, và nói ô vẽ
 * tới con trỏ. Chỉ gắn khi đang chọn nến hay đang phát (`ChartCell` gỡ nó là thoát phát lại).
 * Dựa trên phần phát lại của broker_intelligence `App.tsx` (`750b1eb`), viết lại bằng Solid.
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
    /** Nến (chỉ số từ 0) để phát lại từ đó; `null` là mở lớp chọn nến. */
    readonly at: number | null;
}

export interface ReplayControllerProps {
    cell: ChartCell;
    /** Lần xin mới nhất: mỗi lần xin là một đối tượng mới. */
    ask: ReplayAsk;
    locale: Locale;
    /** Bề rộng ô, đỉnh và chiều cao khung biểu đồ (px). */
    width: number;
    top: number;
    height: number;
    /** Hết việc (thoát phát lại, huỷ chọn nến): `ChartCell` gỡ lớp này và ô vẽ lại đủ nến. */
    onClose(): void;
    focusChart(): void;
}

export function ReplayController(props: ReplayControllerProps): JSX.Element {
    const [replay, setReplay] = createSignal<ReplayState | null>(null);
    const [picking, setPicking] = createSignal(false);
    const update = (rule: (s: ReplayState) => ReplayState) => setReplay((s) => s && rule(s));
    /**
     * Thời gian nến đã chọn khi ô chưa `ready` (đang nạp lại): áp khi ô sẵn sàng, không bỏ im lặng.
     * Giữ theo thời gian: lần nạp lại có thể đánh số lại nến.
     */
    let pending: number | null = null;

    const begin = (index: number) => {
        props.cell.startReplay(index);
        if (!props.cell.isReplaying()) {
            pending = props.cell.chart.barAt(index)?.time ?? null;
            return;
        }
        pending = null;
        setPicking(false);
        setReplay(startReplay(props.cell.replayTotal(), index + 1));
    };
    /** Phát lại từ nến `index`; đang phát lại thì tua tới đó. */
    const startAt = (index: number) => {
        if (replay()) update((s) => seek(s, index + 1));
        else begin(index);
    };
    onCleanup(
        props.cell.onStatus((s) => {
            if (pending === null) return;
            if (s.kind === 'ready') begin(Math.max(0, props.cell.barIndexAt(pending)));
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
                // Như BI: xin phát lại khi đang phát thì thoát rồi chọn nến lại.
                if (replay()) props.cell.stopReplay();
                setReplay(null);
                setPicking(true);
            },
        ),
    );
    // Ô vẽ theo con trỏ.
    createEffect(on(replay, (r) => r && props.cell.replayTo(r.index - 1), { defer: true }));
    // Hẹn giờ `1000 / speed` ms khi đang chạy; tới cuối `step` tự dừng nên hẹn giờ cũng dừng.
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
