/**
 * Dựa trên broker_intelligence `frontend/src/components/ReplayBar.tsx` (`ReplayPicker`,
 * `750b1eb`); đã sửa: viết lại bằng Solid, đọc nến qua ô (`indexAtX`), trả chỉ số nến thay vì thời
 * gian, Esc bắt ở pha capture như các hộp khác của MERIX, huỷ thì tiêu điểm về chỗ đã mở.
 *
 * Choosing where a replay starts: over the chart, a vertical guide on the
 * bar under the pointer or finger, and a click or tap picks that bar. From
 * the keyboard it is a slider over the bars: the arrows move the guide
 * (Shift for ten), Home and End go to the ends, Enter picks.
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
    /** Đỉnh và chiều cao khung biểu đồ trong ô (px). */
    top: number;
    height: number;
    /** Chỉ số nến được chọn (từ 0). */
    onPick(index: number): void;
    onCancel(): void;
}

export function ReplayPicker(props: ReplayPickerProps): JSX.Element {
    const tt = terminalT(props.locale);
    const chart = props.cell.chart;
    const cell = props.cell;
    // Chỉ số theo bước phát lại của ô (phiên thật với Renko, Kagi…), không theo nến vẽ.
    const count = () => cell.replayTotal();
    const [cursor, setCursor] = createSignal<number | null>(null);
    let self: HTMLDivElement | undefined;
    const opener = document.activeElement as HTMLElement | null;

    const clamp = (index: number) => Math.min(count() - 1, Math.max(0, index));
    /** Where the keys start: the bar in the middle of the view. */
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
        // Focused on opening, so the keys work at once.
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
    /** Nến bàn phím đang đứng: con trỏ, chưa có thì nến giữa khung (trình đọc nghe ngay từ đầu). */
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
            // On the click, not the release: unmounted on the release, the tap's
            // click would land on whatever lay under the finger.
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
            {/* Its own presses stay its own: the cancel is not a pick. */}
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
