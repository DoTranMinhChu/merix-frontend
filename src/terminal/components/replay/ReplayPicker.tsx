/**
 * Với bàn phím đây là một slider trên các nến: mũi tên dời vạch (Shift: mười nến), Home và End về
 * hai đầu, Enter chọn. Esc bắt ở pha capture.
 */
import { createSignal, onCleanup, onMount, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { ChartCell } from '../../chartCell';
import { dayOf } from '../../data/merixBars';
import { formatDate } from '../../data/navigation';
import { terminalT } from '../../i18n';
import '../../i18n/vi-panels';
import { focusBack } from '../dialogFocus';
import { Icon } from '../icons';
import '../../styles/replay.css';

export interface ReplayPickerProps {
    cell: ChartCell;
    locale: Locale;
    /** Của khung biểu đồ trong ô (px). */
    top: number;
    height: number;
    /** `index` từ 0. */
    onPick(index: number): void;
    onCancel(): void;
}

export function ReplayPicker(props: ReplayPickerProps): JSX.Element {
    const tt = terminalT(props.locale);
    const chart = props.cell.chart;
    const cell = props.cell;
    // Theo bước phát lại của ô (phiên thật với Renko, Kagi…), không theo nến vẽ.
    const count = () => cell.replayTotal();
    const [cursor, setCursor] = createSignal<number | null>(null);
    let self: HTMLDivElement | undefined;
    const opener = document.activeElement as HTMLElement | null;

    const clamp = (index: number) => Math.min(count() - 1, Math.max(0, index));
    /** Phím bắt đầu từ nến giữa khung nhìn. */
    const middle = () => {
        const range = chart.timeScale().visibleLogicalRange();
        const drawn = Math.min(
            chart.barCount() - 1,
            Math.max(0, Math.round((range.from + range.to) / 2)),
        );
        return clamp(cell.replayIndexAt(chart.barAt(drawn)?.time ?? -Infinity));
    };
    const pick = (index: number) => {
        if (index >= 0 && index < count()) props.onPick(index);
    };
    const cancel = () => {
        props.onCancel();
        focusBack(opener);
    };
    const at = (e: MouseEvent) => props.cell.indexAtX(e.clientX);

    onMount(() => {
        // Nhận tiêu điểm khi mở, để phím dùng được ngay.
        self?.focus({ preventScroll: true });
        const onEscape = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopImmediatePropagation();
            cancel();
        };
        document.addEventListener('keydown', onEscape, true);
        onCleanup(() => document.removeEventListener('keydown', onEscape, true));
    });

    const guide = () => {
        const i = cursor();
        const time = i === null ? null : cell.replayTimeAt(i);
        if (time === null) return null;
        // Vạch trên nến vẽ chứa phiên ấy.
        return chart.paneRect('main').x + chart.timeScale().indexToX(cell.barIndexAt(time));
    };
    /** Chưa có con trỏ thì nến giữa khung: trình đọc màn hình nghe ngay từ đầu. */
    const current = () => cursor() ?? (count() > 0 ? middle() : null);
    const dateText = () => {
        const i = current();
        const time = i === null ? null : cell.replayTimeAt(i);
        if (time === null) return undefined;
        const [year, month, day] = dayOf(time).split('-').map(Number) as [number, number, number];
        return formatDate({ year, month, day }, props.locale);
    };

    return (
        <div
            ref={(el) => (self = el)}
            class="replay-pick"
            style={{ top: `${props.top}px`, height: `${props.height}px` }}
            role="slider"
            tabIndex={0}
            aria-label={tt('replay.pick')}
            aria-valuemin={0}
            aria-valuemax={Math.max(0, count() - 1)}
            aria-valuenow={current() ?? undefined}
            aria-valuetext={dateText()}
            onPointerMove={(e) => setCursor(at(e))}
            onPointerDown={(e) => setCursor(at(e))}
            // Theo `click`, không theo lúc nhả: gỡ ở lúc nhả thì `click` của lần chạm rơi vào thứ
            // nằm dưới ngón tay.
            onClick={(e) => pick(at(e))}
            onKeyDown={(e) => {
                const from = current();
                if (from === null) return;
                const step = e.shiftKey ? 10 : 1;
                const next =
                    e.key === 'ArrowLeft'
                        ? from - step
                        : e.key === 'ArrowRight'
                          ? from + step
                          : e.key === 'Home'
                            ? 0
                            : e.key === 'End'
                              ? count() - 1
                              : null;
                if (next !== null) {
                    e.preventDefault();
                    setCursor(clamp(next));
                } else if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    pick(from);
                }
            }}
        >
            <Show when={guide() !== null}>
                <div class="replay-pick-guide" style={{ left: `${guide()}px` }} />
            </Show>
            {/* Bấm nút huỷ không phải là chọn nến. */}
            <div
                class="replay-pick-hint"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
            >
                <span>{tt('replay.pick')}</span>
                <button
                    type="button"
                    class="replay-button"
                    title={tt('replay.cancelPick')}
                    aria-label={tt('replay.cancelPick')}
                    onClick={cancel}
                >
                    <Icon name="close" />
                </button>
            </div>
        </div>
    );
}
