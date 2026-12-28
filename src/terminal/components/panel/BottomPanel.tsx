/**
 * Bảng dưới lưới biểu đồ. Dựa trên broker_intelligence `components/BottomPanel.tsx` và `panelFit`
 * của `workspace/storage.ts` (`750b1eb`); đã sửa: viết lại bằng Solid, chỉ một thẻ "Dữ liệu", không
 * có nút mở rộng, tự đo chỗ của phần tử cha.
 */
import '../../styles/panel.css';
import { createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT } from '../../i18n';
import { MAX_PANEL_HEIGHT, MIN_PANEL_HEIGHT } from '../../workspace/storage';
import { Icon } from '../icons';
import { Resizer } from '../Resizer';

/** Phần biểu đồ ít nhất còn lại trên bảng (px). */
const MIN_CHART_HEIGHT = 160;

/**
 * Chiều cao vẽ trong `room` px chia với biểu đồ (null: chưa đo). Bảng nhường biểu đồ; không đủ chỗ
 * cho cả hai thì bảng phủ lên. Chiều cao đã lưu không đổi.
 */
export function panelFit(saved: number, room: number | null): { height: number; overlay: boolean } {
    if (room === null) return { height: saved, overlay: false };
    const spare = room - MIN_CHART_HEIGHT;
    if (spare < MIN_PANEL_HEIGHT) return { height: saved, overlay: true };
    return { height: Math.min(saved, spare), overlay: false };
}

export function BottomPanel(props: {
    locale: Locale;
    height: number;
    /** `persist=false` trong lúc kéo. */
    onHeight(height: number, persist: boolean): void;
    onClose(): void;
    children: JSX.Element;
}): JSX.Element {
    const tt = terminalT(props.locale);
    const [room, setRoom] = createSignal<number | null>(null);
    let el: HTMLElement | undefined;
    onMount(() => {
        const parent = el!.parentElement!;
        const measure = () => setRoom(parent.clientHeight || null);
        const size = new ResizeObserver(measure);
        size.observe(parent);
        measure();
        onCleanup(() => size.disconnect());
    });
    const fit = () => panelFit(props.height, room());

    return (
        <section
            ref={(node) => (el = node)}
            class="bottom-panel"
            classList={{ overlay: fit().overlay }}
            style={fit().overlay ? undefined : { height: `${fit().height}px` }}
            aria-label={tt('panel.dataWindow')}
        >
            {/* Phủ cả biểu đồ thì mép trên không kéo được: không vẽ thanh kéo. */}
            {!fit().overlay && (
                <Resizer
                    orientation="horizontal"
                    class="panel-resizer"
                    label={tt('panel.resize')}
                    size={fit().height}
                    min={MIN_PANEL_HEIGHT}
                    max={
                        room() === null
                            ? MAX_PANEL_HEIGHT
                            : Math.min(MAX_PANEL_HEIGHT, room()! - MIN_CHART_HEIGHT)
                    }
                    onResize={props.onHeight}
                />
            )}
            <header class="panel-bar">
                <h2 class="panel-title">{tt('panel.dataWindow')}</h2>
                <button
                    type="button"
                    class="panel-close"
                    title={tt('panel.close')}
                    aria-label={tt('panel.close')}
                    onClick={() => props.onClose()}
                >
                    <Icon name="close" />
                </button>
            </header>
            <div class="panel-body">{props.children}</div>
        </section>
    );
}
