/**
 * Bảng dưới lưới biểu đồ. Dựa trên broker_intelligence `components/BottomPanel.tsx` và `panelFit`
 * của `workspace/storage.ts` (`750b1eb`); đã sửa: viết lại bằng Solid, năm thẻ soạn công thức, dữ
 * liệu, kết quả, lọc mã, kiểm thử, không có nút mở rộng, tự đo chỗ của phần tử cha.
 */
import '../../styles/panel.css';
import { createSignal, createUniqueId, For, onCleanup, onMount, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT } from '../../i18n';
import '../../i18n/vi-panels';
import {
    MAX_PANEL_HEIGHT,
    MIN_PANEL_HEIGHT,
    PANEL_TABS,
    type PanelTab,
} from '../../workspace/storage';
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

/** Hàng thẻ và thân của thẻ đang chọn; ngăn kéo điện thoại cũng dùng, với hai thẻ công thức. */
export function TabbedPanel(props: {
    locale: Locale;
    tabs: readonly PanelTab[];
    tab: PanelTab;
    onTab(tab: PanelTab): void;
    /** Nút ở cuối hàng thẻ. */
    end?: JSX.Element;
    children: JSX.Element;
}): JSX.Element {
    const tt = terminalT(props.locale);
    const id = createUniqueId();
    const tabId = (tab: PanelTab) => `${id}-${tab}`;
    const onKeyDown = (event: KeyboardEvent) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const { tabs } = props;
        const next = tabs[(tabs.indexOf(props.tab) + step + tabs.length) % tabs.length]!;
        props.onTab(next);
        document.getElementById(tabId(next))?.focus();
    };
    return (
        <>
            <header class="panel-bar">
                <div
                    class="panel-tabs"
                    role="tablist"
                    aria-label={tt('panel.title')}
                    onKeyDown={onKeyDown}
                >
                    <For each={props.tabs}>
                        {(tab) => (
                            <button
                                type="button"
                                role="tab"
                                id={tabId(tab)}
                                class="panel-tab"
                                aria-selected={props.tab === tab}
                                aria-controls={id}
                                tabIndex={props.tab === tab ? 0 : -1}
                                onClick={() => props.onTab(tab)}
                            >
                                {tt(`panel.tab.${tab}`)}
                            </button>
                        )}
                    </For>
                </div>
                {props.end}
            </header>
            <div
                id={id}
                class="panel-body"
                role="tabpanel"
                aria-labelledby={tabId(props.tab)}
                // Thẻ dữ liệu không có gì nhận tiêu điểm: bàn phím cuộn nó qua chính khung này.
                tabIndex={props.tab === 'data' ? 0 : undefined}
            >
                {props.children}
            </div>
        </>
    );
}

export function BottomPanel(props: {
    locale: Locale;
    height: number;
    /** `persist=false` trong lúc kéo. */
    onHeight(height: number, persist: boolean): void;
    tab: PanelTab;
    onTab(tab: PanelTab): void;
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
            aria-label={tt('panel.title')}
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
            <TabbedPanel
                locale={props.locale}
                tabs={PANEL_TABS}
                tab={props.tab}
                onTab={props.onTab}
                end={
                    <button
                        type="button"
                        class="panel-close"
                        title={tt('panel.close')}
                        aria-label={tt('panel.close')}
                        onClick={() => props.onClose()}
                    >
                        <Icon name="close" />
                    </button>
                }
            >
                {props.children}
            </TabbedPanel>
        </section>
    );
}
