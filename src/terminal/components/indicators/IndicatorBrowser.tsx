/**
 * Trình duyệt chỉ báo. Dựa trên broker_intelligence `components/IndicatorSearch.tsx` và
 * `components/IndicatorBrowser.tsx` (`750b1eb`); đã sửa: gộp thành một component Solid hai dạng
 * (`dialog` mở từ thanh trên hay Alt+I, `panel` ở thanh bên), chỉ 30 chỉ báo dựng sẵn; bỏ "của
 * tôi", thư viện, kéo thả, menu nhân bản. Luôn nạp chậm (`lazy()`), ngoài ngân sách tải của `/chart`.
 *
 * A pick adds and the dialog stays: the row says "✓ Added" and the header
 * counts, so RSI, MACD and Stochastic are three picks, not three trips (K-98).
 */
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { TerminalT } from '../../i18n';
import {
    MAX_INDICATORS,
    ONE_PER_CHART,
    type AddOutcome,
    type IndicatorInstance,
} from '../../indicators/instance';
import {
    loadFavouriteIndicators,
    loadRecentIndicators,
    pushRecentIndicator,
    toggleFavouriteIndicator,
} from '../../indicators/prefs';
import { BUILTINS, type BuiltinId, type IndicatorCategory } from '../../indicators/registry';
import type { NoticeStore } from '../../state/notices';
import { Icon } from '../icons';
import { SearchPicker } from '../SearchPicker';

/** Các thẻ trên đầu (K-97). Task 8 thêm `templates`. */
const TABS = ['all', 'favourites', 'recent', 'trend', 'momentum', 'volatility', 'volume'] as const;
type Tab = (typeof TABS)[number];

interface Row {
    id: BuiltinId;
    /** Tên tắt; Khối lượng không có tên tắt nên là tên đầy đủ. */
    label: string;
    /** Tên đầy đủ theo locale; rỗng khi đã là `label`. */
    name: string;
    category: IndicatorCategory;
}

/** Chữ để so khi tìm: chữ thường, bỏ dấu tiếng Việt; `đ` không tách dấu được nên đổi tay (PF17). */
function fold(text: string): string {
    return text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/\u0111/g, 'd');
}

export interface IndicatorBrowserProps {
    variant: 'dialog' | 'panel';
    /** Chỉ báo của ô đang chọn. */
    indicators: readonly IndicatorInstance[];
    onAdd(defId: BuiltinId): AddOutcome;
    onClose(): void;
    storage: Storage | null;
    notices: Pick<NoticeStore, 'push'>;
    t: TerminalT;
    locale: Locale;
    /** Thêm được một chỉ báo thì đóng (ngăn kéo điện thoại). */
    closeOnAdd?: boolean;
}

export function IndicatorBrowser(props: IndicatorBrowserProps): JSX.Element {
    const t = (...args: Parameters<TerminalT>) => props.t(...args);
    const titleId = createUniqueId();
    const [tab, setTab] = createSignal<Tab>('all');
    const [query, setQuery] = createSignal('');
    const [favourites, setFavourites] = createSignal(loadFavouriteIndicators(props.storage));
    const [recents, setRecents] = createSignal(loadRecentIndicators(props.storage));
    // Mọi lần thêm được, theo thứ tự: RSI hai lần là hai RSI trên biểu đồ.
    const [added, setAdded] = createSignal<readonly BuiltinId[]>([]);

    const rows = createMemo(() =>
        BUILTINS.map((def): Row => ({
            id: def.id,
            label: def.short || t(def.labelKey),
            name: def.short ? t(def.labelKey) : '',
            category: def.category,
        })),
    );
    const byId = createMemo(() => new Map(rows().map((row) => [row.id, row])));
    const shelf = (): readonly Row[] => {
        const current = tab();
        if (current === 'favourites') return favourites().flatMap((id) => byId().get(id) ?? []);
        if (current === 'recent') return recents().flatMap((id) => byId().get(id) ?? []);
        if (current === 'all') return rows();
        return rows().filter((row) => row.category === current);
    };
    const items = createMemo(() => {
        const needle = fold(query().trim());
        if (needle === '') return shelf();
        return shelf().filter(
            (row) => fold(row.label).includes(needle) || fold(row.name).includes(needle),
        );
    });
    const emptyText = () =>
        query().trim() === ''
            ? tab() === 'favourites'
                ? t('indicators.noFavourites')
                : tab() === 'recent'
                  ? t('indicators.noRecent')
                  : t('indicators.none')
            : t('indicators.none');

    const mark = (row: Row): string | null => {
        if (added().includes(row.id)) return t('indicators.addedMark');
        // Khối lượng, VPVR chỉ một mỗi biểu đồ: đã có thì nói luôn trên dòng.
        if (ONE_PER_CHART.includes(row.id) && props.indicators.some((i) => i.defId === row.id))
            return t('indicators.added');
        return null;
    };

    const choose = (row: Row) => {
        const outcome = props.onAdd(row.id);
        if (outcome.ok) {
            setRecents(pushRecentIndicator(row.id, props.storage));
            setAdded((current) => [...current, row.id]);
            if (props.closeOnAdd) props.onClose();
        } else if (outcome.reason === 'limit') {
            props.notices.push('indicators.limit', { max: MAX_INDICATORS });
        } else {
            props.notices.push('indicators.once', { name: row.label });
        }
    };
    const toggleStar = (row: Row) => setFavourites(toggleFavouriteIndicator(row.id, props.storage));

    // Esc ở thẻ hay nút sao; Esc trong ô tìm do `SearchPicker` xử lý và không nổi lên tới đây.
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        props.onClose();
    };
    if (props.variant === 'dialog') {
        // Tiêu điểm đang ở trong hộp (thẻ, nút sao) khi đóng: về chỗ đã mở hộp.
        const opener = document.activeElement as HTMLElement | null;
        let box: HTMLDivElement | undefined;
        onCleanup(() => {
            const active = document.activeElement;
            if (active === null || active === document.body || box?.contains(active) === true)
                opener?.focus();
        });
        return (
            <>
                <div class="indicator-backdrop" onClick={() => props.onClose()} />
                <div
                    ref={(el) => (box = el)}
                    class="indicator-browser dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    onKeyDown={onKeyDown}
                >
                    {body()}
                </div>
            </>
        );
    }
    return (
        <section class="indicator-browser panel" aria-labelledby={titleId} onKeyDown={onKeyDown}>
            {body()}
        </section>
    );

    function body(): JSX.Element {
        return (
            <>
                <header class="indicator-browser-head">
                    <h2 id={titleId} class="indicator-browser-title">
                        {t('indicators.title')}
                    </h2>
                    <Show when={added().length > 0}>
                        <span class="indicator-browser-count" role="status">
                            {t('indicators.addedCount', { count: added().length })}
                        </span>
                    </Show>
                </header>
                <div class="indicator-tabs" role="tablist" aria-label={t('indicators.title')}>
                    <For each={TABS}>
                        {(each) => (
                            <button
                                type="button"
                                role="tab"
                                class="indicator-tab"
                                aria-selected={tab() === each}
                                onClick={() => setTab(each)}
                            >
                                {t(`indicators.tab.${each}`)}
                            </button>
                        )}
                    </For>
                </div>
                <SearchPicker
                    items={items()}
                    label={t('indicators.search')}
                    placeholder={t('indicators.search')}
                    emptyText={emptyText()}
                    onQuery={setQuery}
                    onChoose={choose}
                    onClose={() => props.onClose()}
                    onAction={toggleStar}
                    renderItem={(row) => (
                        <>
                            <span class="search-label">{row.label}</span>
                            <span class="search-name">{row.name}</span>
                            <span class="search-meta">{t(`indicators.tab.${row.category}`)}</span>
                            <span class="search-mark">{mark(row)}</span>
                        </>
                    )}
                    renderAction={(row) => {
                        const on = () => favourites().includes(row.id);
                        const label = () =>
                            t(on() ? 'indicators.unfavourite' : 'indicators.favourite');
                        return (
                            <button
                                type="button"
                                // Bàn phím dùng Shift+Enter trên ô tìm; Tab không dừng ở từng sao.
                                tabIndex={-1}
                                class="search-star"
                                classList={{ on: on() }}
                                aria-pressed={on()}
                                aria-label={`${label()} ${row.label}`}
                                title={label()}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => toggleStar(row)}
                            >
                                <Icon name="star" />
                            </button>
                        );
                    }}
                />
            </>
        );
    }
}
