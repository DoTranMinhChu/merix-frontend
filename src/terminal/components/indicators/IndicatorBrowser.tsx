/**
 * Hai dạng: `dialog` và `panel` ở thanh bên. Chọn là thêm và hộp ở lại, để thêm nhiều chỉ báo một
 * lượt. Luôn nạp chậm.
 */
import { createMemo, createSignal, createUniqueId, For, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { TerminalT } from '../../i18n';
import { editorT } from '../../i18n/editor';
import { foldVi } from '../../i18n/fold';
import '../../i18n/vi-panels';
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
import {
    BUILTINS,
    isBuiltinId,
    type BuiltinId,
    type IndicatorCategory,
} from '../../indicators/registry';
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
import type { DefId } from '../../indicators/user';
import type { NoticeStore } from '../../state/notices';
import { noticeNewer } from '../../state/workspace';
import { trapTab } from '../dialogFocus';
import type { EditorTarget } from '../editor/EditorPanel';
import { Icon } from '../icons';
import { SearchPicker } from '../SearchPicker';
import { createLibraryTab } from './LibraryTab';
import { createMineTab, type UserRow, type UserTabDeps } from './MineTab';

/** `templates` là các bộ chỉ báo đã lưu, `mine` là các bản nháp. */
const TABS = [
    'all',
    'favourites',
    'recent',
    'trend',
    'momentum',
    'volatility',
    'volume',
    'templates',
    'mine',
    'library',
] as const;
type Tab = (typeof TABS)[number];

interface Row {
    id: BuiltinId;
    /** Tên tắt; không có thì là tên đầy đủ. */
    label: string;
    /** Theo locale; rỗng khi đã là `label`. */
    name: string;
    category: IndicatorCategory;
}

interface SetRow {
    id: string;
    label: string;
    set: IndicatorSet;
}

type Item = Row | SetRow | UserRow;
const isSet = (item: Item): item is SetRow => 'set' in item;
const isUser = (item: Item): item is UserRow => 'user' in item;

// Để mọi trình duyệt đang mở (hộp thoại và bảng thanh bên) đọc lại kho.
const [prefsVersion, setPrefsVersion] = createSignal(0);
const prefsChanged = () => setPrefsVersion((n) => n + 1);
const sameIds = (a: readonly BuiltinId[] | undefined, b: readonly BuiltinId[]) =>
    a !== undefined && a.length === b.length && a.every((id, i) => id === b[i]);
// Tối đa 50 bộ nhỏ: so cả nội dung cho đơn giản.
const sameSets = (a: readonly IndicatorSet[] | undefined, b: readonly IndicatorSet[]) =>
    a !== undefined && JSON.stringify(a) === JSON.stringify(b);

export interface IndicatorBrowserProps {
    variant: 'dialog' | 'panel';
    indicators: readonly IndicatorInstance[];
    onAdd(defId: DefId): AddOutcome;
    /** Mở trình soạn: công thức mới, sửa bản nháp, hay chép một bản đã xuất bản. */
    onEdit?(target: EditorTarget): void;
    /** `list` đã có id mới và đã `fitList`; người gọi báo kèm hoàn tác. */
    onApplySet(list: readonly IndicatorInstance[], name: string): void;
    onClose(): void;
    storage: Storage | null;
    notices: Pick<NoticeStore, 'push'>;
    t: TerminalT;
    locale: Locale;
    /**
     * Thêm được một chỉ báo thì đóng; lưu bộ xong thì tiêu điểm rời ô tên (bàn phím ảo không che bộ
     * vừa lưu).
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
    // Chỉ báo thay đổi khi danh sách khác thật: mảng mới cùng nội dung làm `SearchPicker` đưa vạch
    // sáng về dòng đầu, Enter lần sau thêm nhầm dòng.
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
    // Dấu và số đếm chỉ tính những cái còn trên biểu đồ đang chọn: đổi ô hay gỡ ở chú giải thì dấu
    // mất theo.
    const [added, setAdded] = createSignal<readonly IndicatorInstance[]>([]);
    const addedHere = createMemo(() => {
        const present = new Set(props.indicators.map((each) => each.id));
        return added().filter((each) => present.has(each.id));
    });
    // Cùng phiên bản với ưa thích: lưu hay xoá ở hộp thoại thì bảng thanh bên thấy ngay.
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

    const mark = (defId: DefId): string | null => {
        if (addedHere().some((each) => each.defId === defId)) return t('indicators.addedMark');
        // Chỉ một mỗi biểu đồ: đã có thì nói luôn trên dòng. Chỉ báo của người dùng cũng vậy: tên
        // do họ đặt, trùng nhau được.
        const told = !isBuiltinId(defId) || ONE_PER_CHART.includes(defId);
        return told && props.indicators.some((i) => i.defId === defId)
            ? t('indicators.added')
            : null;
    };
    const add = (defId: DefId, name: string): boolean => {
        const outcome = props.onAdd(defId);
        if (outcome.ok) {
            if (isBuiltinId(defId)) {
                pushRecentIndicator(defId, props.storage);
                prefsChanged();
            }
            setAdded((current) => [...current, outcome.added]);
            if (props.closeOnAdd) props.onClose();
        } else if (outcome.reason === 'limit') {
            props.notices.push('indicators.limit', { max: MAX_INDICATORS });
        } else {
            props.notices.push('indicators.once', { name });
        }
        return outcome.ok;
    };

    let panel: HTMLDivElement | undefined;
    const holdFocus = (change: () => void) => {
        const had = panel?.contains(document.activeElement) === true;
        change();
        if (had && !panel!.contains(document.activeElement)) panel!.focus();
    };
    const depsOf = (which: Tab): UserTabDeps => ({
        active: () => tab() === which,
        query,
        storage: props.storage,
        notices: props.notices,
        t,
        locale: props.locale,
        add,
        mark,
        edit:
            props.onEdit &&
            ((target) => {
                props.onEdit?.(target);
                props.onClose();
            }),
        holdFocus,
    });
    const et = editorT(props.locale);
    const mine = createMineTab(depsOf('mine'));
    const library = createLibraryTab(depsOf('library'));
    /** Thẻ tự lọc, tự nói khi trống và có phần riêng trên, dưới danh sách. */
    const userTab = () => (tab() === 'mine' ? mine : tab() === 'library' ? library : null);

    const shelf = (): readonly Item[] => {
        const current = tab();
        if (current === 'templates')
            return sets().map((set): SetRow => ({ id: set.id, label: set.name, set }));
        if (current === 'favourites') return favourites().flatMap((id) => byId().get(id) ?? []);
        if (current === 'recent') return recents().flatMap((id) => byId().get(id) ?? []);
        if (current === 'all') return rows();
        return rows().filter((row) => row.category === current);
    };
    const items = createMemo((): readonly Item[] => {
        const user = userTab();
        if (user) return user.rows();
        const needle = foldVi(query().trim());
        if (needle === '') return shelf();
        return shelf().filter(
            (item) =>
                foldVi(item.label).includes(needle) ||
                ('name' in item && foldVi(item.name).includes(needle)),
        );
    });
    const EMPTY: Partial<Record<Tab, Parameters<TerminalT>[0]>> = {
        favourites: 'indicators.noFavourites',
        recent: 'indicators.noRecent',
        templates: 'indicators.noTemplates',
    };
    const onSets = () => tab() === 'templates';
    const emptyText = () =>
        userTab()?.empty() ??
        t(
            (query().trim() === '' && EMPTY[tab()]) ||
                (onSets() ? 'indicators.noTemplateMatch' : 'indicators.none'),
        );
    const searchLabel = () =>
        userTab()?.search ?? t(onSets() ? 'indicators.templateSearch' : 'indicators.search');

    const choose = (item: Item) => {
        if (isUser(item)) {
            item.user.add();
            return;
        }
        if (isSet(item)) {
            props.onApplySet(instancesOf(item.set), item.set.name);
            if (props.closeOnAdd) props.onClose();
            return;
        }
        add(item.id, item.label);
    };
    const toggleStar = (row: Row) => {
        toggleFavouriteIndicator(row.id, props.storage);
        prefsChanged();
    };
    // Shift+Enter đổi sao; ở thẻ bộ chỉ báo thì nó (và Delete) xoá bộ đang sáng. Bản nháp và thư
    // viện không có phím tắt: các nút của dòng nhận Tab.
    const rowAction = (item: Item) => {
        if (isSet(item)) removeSet(item.set);
        else if (!isUser(item)) toggleStar(item);
    };
    /** Trả đúng bộ cũ, nhưng không đè một bộ cùng tên vừa lưu trong lúc chờ. */
    const restoreSet = (set: IndicatorSet) => {
        const { result } = restoreIndicatorSet(set, props.storage);
        prefsChanged();
        if (result === 'taken') props.notices.push('indicators.templateTaken', { name: set.name });
        else if (result === 'full') props.notices.push('indicators.setsFull', { max: MAX_SETS });
        else if (result === 'newer') noticeNewer(props.notices);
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
            // tác dụng. Hộp thoại: về ô tên. Bảng: về chính form, không về ô chữ, để bàn phím ảo
            // không che bộ vừa lưu; Enter ở ô tên của ngăn kéo cũng rời ô vì lẽ ấy.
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
        else if (result === 'newer') noticeNewer(props.notices);
        else if (result === 'failed') props.notices.push('indicators.notSaved');
    };

    // Bảng thanh bên không có gì để thu: danh sách vẫn hiện, bàn phím trả về trang trước khi ngăn
    // kéo (nếu có) đóng.
    const onSearchEscape = () => {
        if (props.variant === 'dialog') {
            props.onClose();
            return;
        }
        (document.activeElement as HTMLElement | null)?.blur();
        props.onClose();
        return false as const;
    };
    // Mũi tên trái, phải đi giữa các thẻ: một điểm dừng Tab cho cả hàng.
    const onTabKey = (event: KeyboardEvent) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const next = TABS[(TABS.indexOf(tab()) + step + TABS.length) % TABS.length]!;
        setTab(next);
        document.getElementById(tabId(next))?.focus();
    };

    if (props.variant === 'dialog') {
        // Đóng thì tiêu điểm về chỗ đã mở hộp.
        const opener = document.activeElement as HTMLElement | null;
        let box: HTMLDivElement | undefined;
        onCleanup(() => {
            const active = document.activeElement;
            if (active === null || active === document.body || box?.contains(active) === true)
                opener?.focus();
        });
        // Esc trong ô tìm không nổi lên tới đây; Tab đi vòng trong hộp.
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                props.onClose();
            } else if (event.key === 'Tab' && box) {
                trapTab(event, box, 'input, a[href], button:not([tabindex="-1"], [disabled])');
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
                    {/* Thanh bên đã có tên trang: ở bảng, tiêu đề chỉ cho trình đọc màn hình. */}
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
                    class="tabs indicator-tabs"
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
                                class="tab"
                                aria-selected={tab() === each}
                                aria-controls={panelId}
                                tabIndex={tab() === each ? 0 : -1}
                                // Bấm chuột không lấy tiêu điểm của ô tìm.
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => setTab(each)}
                            >
                                {each === 'mine' || each === 'library'
                                    ? et(`${each}.tab`)
                                    : t(`indicators.tab.${each}`)}
                            </button>
                        )}
                    </For>
                </div>
                {/* Nhận tiêu điểm khi nút đang giữ nó biến mất (xem `holdFocus`). */}
                <div
                    ref={(el) => (panel = el)}
                    id={panelId}
                    class="indicator-tabpanel"
                    role="tabpanel"
                    tabIndex={-1}
                    aria-labelledby={tabId(tab())}
                >
                    {userTab()?.head?.()}
                    <Show when={tab() === 'templates'}>
                        {/* Nhận tiêu điểm sau khi lưu trong bảng (xem `saveSet`). */}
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
                                class="btn btn-primary"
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
                        onAction={userTab() ? undefined : rowAction}
                        deleteKey={onSets()}
                        // "Tải thêm" không đưa vạch sáng về dòng đầu.
                        keepHighlight={tab() === 'library'}
                        renderItem={(item) =>
                            isUser(item) ? (
                                item.user.body()
                            ) : isSet(item) ? (
                                <span class="search-label">{item.label}</span>
                            ) : (
                                <>
                                    <span class="search-label">{item.label}</span>
                                    <span class="search-name">{item.name}</span>
                                    <span class="search-meta">
                                        {t(`indicators.tab.${item.category}`)}
                                    </span>
                                    <span class="search-mark">{mark(item.id)}</span>
                                </>
                            )
                        }
                        renderAction={(item) => {
                            if (isUser(item)) return item.user.actions();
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
                                    // Bàn phím dùng Shift+Enter trên ô tìm; Tab không dừng ở từng
                                    // sao.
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
                    {userTab()?.foot?.()}
                </div>
            </>
        );
    }
}
