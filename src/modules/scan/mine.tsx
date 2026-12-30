/**
 * "Điều kiện của tôi" của trang Lọc mã: bảng lọc bằng công thức, nạp khi mở mục này. Kho chỉ báo và danh
 * mục là của biểu đồ bên cạnh; không có biểu đồ (điện thoại, tải hỏng) thì tự tạo.
 */
import { createRoot, createSignal, Show } from 'solid-js';
import { render } from 'solid-js/web';
import type { Locale } from '@core/i18n';
import { signedInUserId } from '../../account/boot';
import { ScanPanel } from '../../terminal/components/tools/ScanPanel';
import { toolTarget } from '../../terminal/components/tools/target';
import type { ToolTarget } from '../../terminal/components/tools/types';
import { loadBuffer } from '../../terminal/editor/session';
import { PREVIEW_ID, type Workbench } from '../../terminal/formula/protocol';
import { loadTerminalCatalog, terminalT } from '../../terminal/i18n';
import { scanT, type ScanKey } from '../../terminal/i18n/scan';
import type { IndicatorInstance, WantedIndicator } from '../../terminal/indicators/instance';
import { isUserDefId } from '../../terminal/indicators/user';
import { createUserIndicators } from '../../terminal/state/userIndicators';
import { createWatchlistStore, type WatchlistStore } from '../../terminal/state/watchlists';
import { browserStorage } from '../../terminal/workspace/watchlists';
// Cùng một gói với biểu đồ: tách phần dùng chung ra thì trang mã phải tải thêm 3 kB ngay lúc đầu. Điện
// thoại tải cả gói ở mục này, và dùng lại nó khi bấm một mã.
import '../../terminal/mount';

export interface MineContext {
    loadHost(): Promise<Workbench>;
    /** Chỉ khi có biểu đồ. */
    indicators?(): readonly IndicatorInstance[];
    readonly lists: Pick<WatchlistStore, 'state' | 'actions'>;
}

export interface MinePanel {
    /** `null`: kho cũ sắp bị thay, bảng chờ kho mới. */
    setContext(context: MineContext | null): void;
    useOwnContext(): void;
    /** Công thức từ trình soạn ở biểu đồ bên cạnh. */
    take(target: ToolTarget): void;
    /** Phần sau `#scan=`: số phiên bản của thư viện, hay `formula` là công thức đang soạn. */
    open(link: string): void;
}

export async function mountMine(
    el: HTMLElement,
    options: {
        locale: Locale;
        /** Bảng kết quả vừa có danh sách khác. */
        onListed(): void;
        /** Kết quả đang hiện là của các chỉ báo này. */
        onRan(indicators: readonly WantedIndicator[]): void;
    },
): Promise<MinePanel> {
    const { locale } = options;
    const t = scanT(locale);
    await loadTerminalCatalog(locale).catch((error: unknown) => console.error(error));
    const [context, setContext] = createSignal<MineContext | null>(null);
    const [target, setTarget] = createSignal<ToolTarget | null>(null);
    /** Vì sao liên kết không dùng được. */
    const [badLink, setBadLink] = createSignal<ScanKey | null>(null);
    let own: { context: MineContext; dispose(): void } | null = null;
    /** Công thức mang từ trang khác sang: phải gắn vào host trước lần chạy đầu. */
    let carried: string | null = null;
    let attached: Promise<unknown> | null = null;

    const setNow = (next: MineContext | null) => {
        if (next === context()) return;
        attached = null;
        setContext(next);
        if (own && next !== own.context) {
            own.dispose();
            own = null;
        }
    };
    const loadHost = async () => {
        const host = await context()!.loadHost();
        if (carried !== null) await (attached ??= host.setPreview(carried));
        return host;
    };
    const take = (next: ToolTarget | null, source: string | null = null) => {
        // Trước `setTarget`: bảng hỏi host ngay khi có công thức mới.
        carried = source;
        attached = null;
        setBadLink(null);
        setTarget(next);
    };

    render(
        () => (
            <>
                <Show when={badLink()}>
                    {(why) => (
                        <p class="screen-empty" role="alert">
                            {t(why())}
                        </p>
                    )}
                </Show>
                <Show when={context()} fallback={<p class="screen-empty">{t('scan.loading')}</p>}>
                    {(now) => {
                        const list = () => now().lists.state.lists[now().lists.state.active];
                        return (
                            <ScanPanel
                                locale={locale}
                                target={target()}
                                signedIn={signedInUserId() !== null}
                                loadHost={loadHost}
                                chartIndicators={now().indicators}
                                addToWatchlist={(symbols) =>
                                    symbols.forEach(now().lists.actions.add)
                                }
                                removeFromWatchlist={(symbols) =>
                                    symbols.forEach(now().lists.actions.remove)
                                }
                                watchlist={() => list()?.symbols ?? []}
                                watchlistId={list()?.id ?? ''}
                                // Danh mục đầu có thể chưa ai đặt tên.
                                watchlistName={
                                    list()?.name || terminalT(locale)('watchlist.defaultName')
                                }
                                onListed={options.onListed}
                                onRan={options.onRan}
                            />
                        );
                    }}
                </Show>
            </>
        ),
        el,
    );

    return {
        setContext: setNow,
        useOwnContext() {
            own ??= createRoot((dispose) => {
                const storage = browserStorage();
                const indicators = createUserIndicators(storage);
                return {
                    context: {
                        loadHost: indicators.load,
                        lists: createWatchlistStore(storage, locale),
                    },
                    dispose() {
                        indicators.dispose();
                        dispose();
                    },
                };
            });
            setNow(own.context);
        },
        take: (next) => take(next),
        open(link) {
            if (link === 'formula') {
                let session: Storage | null = null;
                try {
                    session = sessionStorage;
                } catch {
                    // Bị chặn: không có gì để mang sang.
                }
                const typed = loadBuffer(session);
                if (typed === null) return void setBadLink('fail.noFormula');
                const { source, params, name } = typed;
                const live = toolTarget({ defId: PREVIEW_ID, params }, locale);
                const handed: ToolTarget = {
                    defId: PREVIEW_ID,
                    source,
                    get params() {
                        return live.params;
                    },
                    get name() {
                        return name || live.name;
                    },
                };
                return take(handed, source);
            }
            const defId = `lib:${link}`;
            if (isUserDefId(defId)) take(toolTarget({ defId, params: {} }, locale));
            else setBadLink('fail.missing');
        },
    };
}
