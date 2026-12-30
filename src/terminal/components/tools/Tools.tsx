/**
 * Ba bảng lọc mã, kiểm thử, cảnh báo, và những gì chúng hỏi về terminal. Mỗi bảng nạp khi mở lần đầu,
 * rồi chỉ ẩn đi ở thẻ khác để không mất kết quả; chỗ chứa đóng thì gỡ cả. Luôn nạp chậm (`lazy`).
 */
import { createEffect, createMemo, createSignal, lazy, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { signedInUserId } from '../../../account/boot';
import type { ChartCell } from '../../chartCell';
import type { Workbench } from '../../formula/protocol';
import { isUserDefId, userInfo } from '../../indicators/user';
import type { NoticeStore } from '../../state/notices';
import type { WatchlistStore } from '../../state/watchlists';
import type { WorkspaceActions } from '../../state/workspace';
import type { PanelTab, TerminalWorkspace } from '../../workspace/storage';
import type { ActiveReading } from '../ChartCell';
import { LazyPanel } from '../LazyPanel';
import { toolTarget } from './target';
import type { ToolAsks, ToolKind } from './types';

const ScanPanel = lazy(() => import('./ScanPanel').then((m) => ({ default: m.ScanPanel })));
const TesterPanel = lazy(() => import('./TesterPanel').then((m) => ({ default: m.TesterPanel })));
const AlertsPanel = lazy(() => import('./AlertsPanel').then((m) => ({ default: m.AlertsPanel })));

export interface ToolsProps {
    locale: Locale;
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    lists: WatchlistStore;
    cells: ReadonlyMap<number, ChartCell>;
    /** Đổi mỗi lần ô đang chọn có số đọc mới: `cells` không báo gì. */
    reading: ActiveReading | undefined;
    notices: Pick<NoticeStore, 'push'>;
    loadHost(): Promise<Workbench>;
    /** Thẻ đang mở ở chỗ chứa; có thể không phải là một trong ba bảng. */
    show: PanelTab | ToolKind | undefined;
    asks: ToolAsks;
    /** Bảng đã gỡ: bỏ yêu cầu của nó, kẻo lần mở sau làm lại. */
    onGone(kind: ToolKind): void;
    /** Đã mở một mã trên biểu đồ. */
    onPicked?(): void;
    onFail(): void;
}

export function Tools(props: ToolsProps): JSX.Element {
    const signedIn = signedInUserId() !== null;
    const slot = () => props.ws.slots[props.ws.activeSlot]!;
    const openSymbol = (symbol: string) => {
        props.actions.setSymbol(props.ws.activeSlot, symbol);
        props.onPicked?.();
    };
    // Memo: một bảng được yêu cầu thì hai bảng kia không tính lại.
    const scan = createMemo(() => props.asks.scan ?? null);
    const tester = createMemo(() => props.asks.tester ?? null);
    const draft = createMemo(() => props.asks.alerts ?? null);
    // Công thức chưa có trên biểu đồ nào thì chưa ai nạp host, mà bảng cần tên và tham số của nó.
    createEffect(() => {
        const now = draft();
        const targets = [scan(), tester(), now && 'target' in now ? now.target : null];
        if (targets.some((each) => each && isUserDefId(each.defId)))
            void props.loadHost().catch(() => {});
    });

    const chart = createMemo(() => ({ symbol: slot().symbol, timeframe: slot().timeframe }));
    const choices = createMemo(() =>
        slot()
            .indicators.filter(({ defId }) => {
                const info = isUserDefId(defId) ? userInfo(defId) : null;
                return info?.state === 'ready' && info.signals.includes('BUY');
            })
            .map((each) => toolTarget(each, props.locale)),
    );
    const list = () => props.lists.state.lists[props.lists.state.active];
    const listed = () => list()?.symbols ?? [];

    const cellsOf = (symbol: string) => {
        void props.reading;
        return [...props.cells.values()].filter((cell) => cell.barsRef()?.symbol === symbol);
    };
    const lastClose = (symbol: string) =>
        cellsOf(symbol)
            .find((cell) => !cell.isReplaying())
            ?.readout(null).real?.close ?? null;

    const View = (view: { kind: ToolKind; children: JSX.Element }) => {
        const [opened, setOpened] = createSignal(false);
        createEffect(() => {
            if (props.show === view.kind) setOpened(true);
        });
        // Chưa mở ở chỗ chứa này thì yêu cầu là của chỗ khác (bảng dưới và thanh bên cùng mở được).
        onCleanup(() => opened() && props.onGone(view.kind));
        return (
            <Show when={opened()}>
                <div class="tool-view" hidden={props.show !== view.kind}>
                    <LazyPanel
                        onFail={() => {
                            setOpened(false);
                            props.onFail();
                        }}
                        notices={props.notices}
                    >
                        {view.children}
                    </LazyPanel>
                </div>
            </Show>
        );
    };
    return (
        <>
            <View kind="scan">
                <ScanPanel
                    locale={props.locale}
                    target={scan()}
                    signedIn={signedIn}
                    loadHost={props.loadHost}
                    openSymbol={openSymbol}
                    addToWatchlist={(symbols) => symbols.forEach(props.lists.actions.add)}
                    removeFromWatchlist={(symbols) => symbols.forEach(props.lists.actions.remove)}
                    watchlist={listed}
                    watchlistId={list()?.id ?? ''}
                />
            </View>
            <View kind="tester">
                <TesterPanel
                    locale={props.locale}
                    target={tester()}
                    signedIn={signedIn}
                    loadHost={props.loadHost}
                    chart={chart()}
                    choices={choices}
                />
            </View>
            <View kind="alerts">
                <AlertsPanel
                    locale={props.locale}
                    signedIn={signedIn}
                    draft={draft()}
                    symbol={slot().symbol}
                    lastClose={lastClose}
                    loadHost={props.loadHost}
                    openSymbol={openSymbol}
                />
            </View>
        </>
    );
}
