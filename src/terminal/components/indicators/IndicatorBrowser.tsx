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
import {
    deleteIndicatorSet,
    instancesOf,
    loadIndicatorSets,
    MAX_SET_NAME,
    MAX_SETS,
    restoreIndicatorSet,
    saveIndicatorSet,
    type IndicatorSet,
} from '../../indicators/sets';
import type { NoticeStore } from '../../state/notices';
import { Icon } from '../icons';
import { SearchPicker } from '../SearchPicker';

/** Các thẻ trên đầu (K-97); `templates` là các bộ chỉ báo đã lưu. */
const TABS = [
    'all',
    'favourites',
    'recent',
    'trend',
    'momentum',
    'volatility',
    'volume',
    'templates',
] as const;
type Tab = (typeof TABS)[number];

interface Row {
    id: BuiltinId;
    /** Tên tắt; Khối lượng không có tên tắt nên là tên đầy đủ. */
    label: string;
    /** Tên đầy đủ theo locale; rỗng khi đã là `label`. */
    name: string;
    category: IndicatorCategory;
}

/** Một bộ chỉ báo trong danh sách của thẻ `templates`. */
interface SetRow {
    id: string;
    label: string;
    set: IndicatorSet;
}

type Item = Row | SetRow;
const isSet = (item: Item): item is SetRow => 'set' in item;

/** Chữ để so khi tìm: chữ thường, bỏ dấu tiếng Việt; `đ` không tách dấu được nên đổi tay (PF17). */
function fold(text: string): string {
    return text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/\u0111/g, 'd');
}

// Ưa thích, gần đây vừa đổi: mọi trình duyệt đang mở (hộp thoại và bảng thanh bên) đọc lại kho.
const [prefsVersion, setPrefsVersion] = createSignal(0);
const prefsChanged = () => setPrefsVersion((n) => n + 1);
const sameIds = (a: readonly BuiltinId[] | undefined, b: readonly BuiltinId[]) =>
    a !== undefined && a.length === b.length && a.every((id, i) => id === b[i]);
// Tối đa 50 bộ nhỏ: so cả nội dung cho đơn giản.
const sameSets = (a: readonly IndicatorSet[] | undefined, b: readonly IndicatorSet[]) =>
    a !== undefined && JSON.stringify(a) === JSON.stringify(b);

export interface IndicatorBrowserProps {
    variant: 'dialog' | 'panel';
    /** Chỉ báo của ô đang chọn. */
    indicators: readonly IndicatorInstance[];
    onAdd(defId: BuiltinId): AddOutcome;
    /** Áp một bộ lên ô đang chọn: `list` đã có id mới và đã `fitList`; người gọi báo kèm hoàn tác. */
    onApplySet(list: readonly IndicatorInstance[], name: string): void;
    onClose(): void;
    storage: Storage | null;
    notices: Pick<NoticeStore, 'push'>;
    t: TerminalT;
    locale: Locale;
    /**
     * Ngăn kéo điện thoại: thêm được một chỉ báo thì đóng; lưu bộ xong thì tiêu điểm rời ô tên
     * (bàn phím ảo không che bộ vừa lưu).
     */
    closeOnAdd?: boolean;
}

export function IndicatorBrowser(props: IndicatorBrowserProps): JSX.Element {
    const t = (...args: Parameters<TerminalT>) => props.t(...args);
    const titleId = createUniqueId();
    const tabId = (each: Tab) => `${titleId}-tab-${each}`;
    const panelId = `${titleId}-panel`;
    const [tab, setTab] = createSignal<Tab>('all');
    const [query, setQuery] = createSignal('');
    // Đọc lại mỗi lần đổi, nhưng chỉ báo thay đổi khi danh sách khác thật: mảng mới cùng nội dung
    // làm `SearchPicker` đưa vạch sáng về dòng đầu, Enter lần sau thêm nhầm dòng.
    const favourites = createMemo(
        () => {
            prefsVersion();
            return loadFavouriteIndicators(props.storage);
        },
        undefined,
        { equals: sameIds },
    );
    const recents = createMemo(
        () => {
            prefsVersion();
            return loadRecentIndicators(props.storage);
        },
        undefined,
        { equals: sameIds },
    );
    // Phiên bản đã thêm từ trình duyệt này. Dấu và số đếm chỉ tính những cái còn trên biểu đồ đang
    // chọn: đổi ô hay gỡ ở chú giải thì dấu mất theo.
    const [added, setAdded] = createSignal<readonly IndicatorInstance[]>([]);
    const addedHere = createMemo(() => {
        const present = new Set(props.indicators.map((each) => each.id));
        return added().filter((each) => present.has(each.id));
    });
    // Bộ chỉ báo theo cùng phiên bản: lưu hay xoá ở hộp thoại thì bảng thanh bên thấy ngay (M7).
    const sets = createMemo(
        () => {
            prefsVersion();
            return loadIndicatorSets(props.storage);
        },
        undefined,
        { equals: sameSets },
    );
    const [setName, setSetName] = createSignal('');

    const rows = createMemo(() =>
        BUILTINS.map((def): Row => ({
            id: def.id,
            label: def.short || t(def.labelKey),
            name: def.short ? t(def.labelKey) : '',
            category: def.category,
        })),
    );
    const byId = createMemo(() => new Map(rows().map((row) => [row.id, row])));
    const shelf = (): readonly Item[] => {
        const current = tab();
        if (current === 'templates')
            return sets().map((set): SetRow => ({ id: set.id, label: set.name, set }));
        if (current === 'favourites') return favourites().flatMap((id) => byId().get(id) ?? []);
        if (current === 'recent') return recents().flatMap((id) => byId().get(id) ?? []);
        if (current === 'all') return rows();
        return rows().filter((row) => row.category === current);
    };
    const items = createMemo(() => {
        const needle = fold(query().trim());
        if (needle === '') return shelf();
        return shelf().filter(
            (item) =>
                fold(item.label).includes(needle) ||
                (!isSet(item) && fold(item.name).includes(needle)),
        );
    });
    const EMPTY: Partial<Record<Tab, Parameters<TerminalT>[0]>> = {
        favourites: 'indicators.noFavourites',
        recent: 'indicators.noRecent',
        templates: 'indicators.noTemplates',
    };
    const onSets = () => tab() === 'templates';
    const emptyText = () =>
        t(
            (query().trim() === '' && EMPTY[tab()]) ||
                (onSets() ? 'indicators.noTemplateMatch' : 'indicators.none'),
        );
    const searchLabel = () => t(onSets() ? 'indicators.templateSearch' : 'indicators.search');

    const mark = (row: Row): string | null => {
        if (addedHere().some((each) => each.defId === row.id)) return t('indicators.addedMark');
        // Khối lượng, VPVR chỉ một mỗi biểu đồ: đã có thì nói luôn trên dòng.
        if (ONE_PER_CHART.includes(row.id) && props.indicators.some((i) => i.defId === row.id))
            return t('indicators.added');
        return null;
    };

    const choose = (item: Item) => {
        if (isSet(item)) {
            props.onApplySet(instancesOf(item.set), item.set.name);
            if (props.closeOnAdd) props.onClose();
            return;
        }
        const row = item;
        const outcome = props.onAdd(row.id);
        if (outcome.ok) {
            pushRecentIndicator(row.id, props.storage);
            prefsChanged();
            setAdded((current) => [...current, outcome.added]);
            if (props.closeOnAdd) props.onClose();
        } else if (outcome.reason === 'limit') {
            props.notices.push('indicators.limit', { max: MAX_INDICATORS });
        } else {
            props.notices.push('indicators.once', { name: row.label });
        }
    };
    const toggleStar = (row: Row) => {
        toggleFavouriteIndicator(row.id, props.storage);
        prefsChanged();
    };
    // Shift+Enter đổi sao; ở thẻ bộ chỉ báo thì nó (và Delete) xoá bộ đang sáng, có hoàn tác.
    const rowAction = (item: Item) => (isSet(item) ? removeSet(item.set) : toggleStar(item));
    /** Hoàn tác xoá: trả đúng bộ cũ; không bao giờ đè một bộ cùng tên vừa lưu trong lúc chờ. */
    const restoreSet = (set: IndicatorSet) => {
        const { result } = restoreIndicatorSet(set, props.storage);
        prefsChanged();
        if (result === 'taken') props.notices.push('indicators.templateTaken', { name: set.name });
        else if (result === 'full') props.notices.push('indicators.setsFull', { max: MAX_SETS });
        else if (result === 'failed') props.notices.push('indicators.notSaved');
    };
    const removeSet = (set: IndicatorSet) => {
        const next = deleteIndicatorSet(set.id, props.storage);
        prefsChanged();
        if (next.some((each) => each.id === set.id)) {
            props.notices.push('indicators.notSaved');
            return;
        }
        props.notices.push(
            'indicators.templateDeleted',
            { name: set.name },
            { labelKey: 'toast.undo', run: () => restoreSet(set) },
        );
    };
    const saveSet = (event: SubmitEvent) => {
        event.preventDefault();
        const name = setName().normalize('NFC').trim();
        const { result } = saveIndicatorSet(name, props.indicators, props.storage);
        prefsChanged();
        if (result === 'saved' || result === 'replaced') {
            const form = event.currentTarget as HTMLFormElement;
            const active = document.activeElement;
            const onButton = active !== null && active === form.querySelector('[type="submit"]');
            setSetName('');
            // Nút Lưu vừa tắt (tên rỗng): tiêu điểm ở nút sẽ rơi khỏi trình duyệt, Esc và Tab mất
            // tác dụng. Hộp thoại: về ô tên. Bảng: về chính form, không về ô chữ, kẻo bàn phím ảo
            // bật lại che bộ vừa lưu. Ngăn kéo điện thoại: Enter ở ô tên cũng rời ô vì cùng lẽ ấy.
            // Còn lại (Enter ở ô tên trên máy tính) thì tiêu điểm ở yên trong ô.
            if (onButton || (props.closeOnAdd === true && form.contains(active)))
                (props.variant === 'dialog'
                    ? form.querySelector<HTMLInputElement>('input[name="name"]')
                    : form
                )?.focus();
            // Ô tên có `maxLength` bằng `MAX_SET_NAME`: tên đã lưu đúng là `name`.
            const key =
                result === 'saved' ? 'indicators.templateSaved' : 'indicators.templateReplaced';
            props.notices.push(key, { name });
        } else if (result === 'full') props.notices.push('indicators.setsFull', { max: MAX_SETS });
        else if (result === 'failed') props.notices.push('indicators.notSaved');
    };

    // Esc trong ô tìm. Bảng thanh bên không có gì để thu: danh sách vẫn hiện, bàn phím trả về trang
    // (phím tắt) trước khi ngăn kéo (nếu có) đóng và đưa tiêu điểm về nút đã mở nó.
    const onSearchEscape = () => {
        if (props.variant === 'dialog') {
            props.onClose();
            return;
        }
        (document.activeElement as HTMLElement | null)?.blur();
        props.onClose();
        return false as const;
    };
    // Mũi tên trái, phải đi giữa các thẻ (một điểm dừng Tab cho cả hàng).
    const onTabKey = (event: KeyboardEvent) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const next = TABS[(TABS.indexOf(tab()) + step + TABS.length) % TABS.length]!;
        setTab(next);
        document.getElementById(tabId(next))?.focus();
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
        // Esc ở thẻ hay nút sao (Esc trong ô tìm không nổi lên tới đây); Tab đi vòng trong hộp.
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                props.onClose();
            } else if (event.key === 'Tab' && box) {
                const stops = [
                    ...box.querySelectorAll<HTMLElement>('[role="tab"][tabindex="0"], input'),
                ];
                const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
                if (document.activeElement !== edge) return;
                event.preventDefault();
                (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
            }
        };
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
        <section
            class="indicator-browser panel"
            aria-labelledby={titleId}
            onKeyDown={(event) => {
                if (event.key !== 'Escape' || event.defaultPrevented) return;
                event.preventDefault();
                props.onClose();
            }}
        >
            {body()}
        </section>
    );

    function body(): JSX.Element {
        return (
            <>
                <header class="indicator-browser-head">
                    {/* Thanh bên đã có tên trang (thanh ngăn kéo): ở bảng, tiêu đề chỉ cho trình đọc. */}
                    <h2
                        id={titleId}
                        class={props.variant === 'panel' ? 'sr-only' : 'indicator-browser-title'}
                    >
                        {t('indicators.title')}
                    </h2>
                    <Show when={addedHere().length > 0}>
                        <span class="indicator-browser-count" role="status">
                            {t('indicators.addedCount', { count: addedHere().length })}
                        </span>
                    </Show>
                </header>
                <div
                    class="indicator-tabs"
                    role="tablist"
                    aria-label={t('indicators.title')}
                    onKeyDown={onTabKey}
                >
                    <For each={TABS}>
                        {(each) => (
                            <button
                                type="button"
                                role="tab"
                                id={tabId(each)}
                                class="indicator-tab"
                                aria-selected={tab() === each}
                                aria-controls={panelId}
                                tabIndex={tab() === each ? 0 : -1}
                                // Bấm chuột không lấy tiêu điểm của ô tìm: gõ tiếp vẫn lọc.
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => setTab(each)}
                            >
                                {t(`indicators.tab.${each}`)}
                            </button>
                        )}
                    </For>
                </div>
                <div
                    id={panelId}
                    class="indicator-tabpanel"
                    role="tabpanel"
                    aria-labelledby={tabId(tab())}
                >
                    <Show when={tab() === 'templates'}>
                        {/* `tabIndex={-1}`: nhận tiêu điểm sau khi lưu trong bảng (xem `saveSet`). */}
                        <form
                            class="name-field indicator-set-form"
                            tabIndex={-1}
                            aria-label={t('indicators.templateSave')}
                            onSubmit={saveSet}
                        >
                            <input
                                name="name"
                                aria-label={t('indicators.templateName')}
                                placeholder={t('indicators.templateName')}
                                maxLength={MAX_SET_NAME}
                                value={setName()}
                                onInput={(event) => setSetName(event.currentTarget.value)}
                            />
                            <button
                                type="submit"
                                class="name-button"
                                disabled={props.indicators.length === 0 || setName().trim() === ''}
                            >
                                {t('indicators.templateSave')}
                            </button>
                        </form>
                    </Show>
                    <SearchPicker<Item>
                        items={items()}
                        label={searchLabel()}
                        placeholder={searchLabel()}
                        emptyText={emptyText()}
                        autoFocus={props.variant === 'dialog'}
                        onQuery={setQuery}
                        onChoose={choose}
                        onClose={onSearchEscape}
                        onAction={rowAction}
                        deleteKey={onSets()}
                        renderItem={(item) =>
                            isSet(item) ? (
                                <span class="search-label">{item.label}</span>
                            ) : (
                                <>
                                    <span class="search-label">{item.label}</span>
                                    <span class="search-name">{item.name}</span>
                                    <span class="search-meta">
                                        {t(`indicators.tab.${item.category}`)}
                                    </span>
                                    <span class="search-mark">{mark(item)}</span>
                                </>
                            )
                        }
                        renderAction={(item) => {
                            if (isSet(item)) {
                                const label = t('indicators.templateDelete');
                                return (
                                    <button
                                        type="button"
                                        tabIndex={-1}
                                        class="search-star"
                                        aria-label={`${label} ${item.label}`}
                                        title={label}
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => removeSet(item.set)}
                                    >
                                        <Icon name="trash" />
                                    </button>
                                );
                            }
                            const row = item;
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
                </div>
            </>
        );
    }
}
