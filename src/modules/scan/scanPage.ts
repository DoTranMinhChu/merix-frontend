/**
 * Trang Lọc mã ở trình duyệt: đổi bảng nào hiện, chọn dòng bằng chuột hay mũi tên, và gắn biểu đồ sau khi
 * bảng đã dùng được. Màn hẹp hơn 1024px không có biểu đồ: bấm dòng là mở trang mã.
 */
import { DEFAULT_LOCALE, isLocale, localePath } from '@core/i18n';
import type { PageContext } from '../../terminal/components/Terminal';
import type { TerminalHandle } from '../../terminal/mount';
import type { DefId } from '../../terminal/indicators/user';
import type { MinePanel } from './mine';

const LIST_KEY = 'merix.scanList';
const MINE = 'mine';
/** Giữ phím mũi tên thì lướt qua nhiều mã: chỉ tải biểu đồ của mã dừng lại. */
const CHART_WAIT = 150;
/** Phần sau `#` của các liên kết "Lọc mã bằng chỉ báo này". */
const LINK = /^#scan=(.*)$/;

interface Kept {
    symbol: string;
    top: number;
}

function start(page: HTMLElement) {
    const $ = <E extends HTMLElement>(selector: string) => page.querySelector<E>(selector)!;
    const pane = $('#screen-pane');
    const select = $<HTMLSelectElement>('.screen-bar select');
    const opener = $<HTMLAnchorElement>('[data-open]');
    const mineSet = $(`[data-set=${MINE}]`);
    const sets = [...page.querySelectorAll<HTMLElement>('[data-set]')];
    const links = [...page.querySelectorAll<HTMLAnchorElement>('.screen-list [data-c]')];
    const wide = window.matchMedia('(min-width: 1024px)');
    const lang = mineSet.dataset.locale;
    const locale = isLocale(lang) ? lang : DEFAULT_LOCALE;

    let now = page.dataset.now!;
    let symbol = '';
    let chart: TerminalHandle | null = null;
    /** Chỉ báo mà điều kiện của tôi vừa chạy bằng. */
    let own: readonly DefId[] = [];

    /* ------------------------------------------------------------------ dòng */

    const rows = () => [
        ...pane.querySelectorAll<HTMLTableRowElement>('[data-set]:not([hidden]) tr[data-s]'),
    ];
    const mark = () => {
        for (const row of rows())
            if (row.dataset.s === symbol) row.setAttribute('aria-current', 'true');
            else row.removeAttribute('aria-current');
        opener.hidden = symbol === '';
        opener.textContent = opener.dataset.open!.replace('{symbol}', symbol);
        opener.href = localePath(locale, `/asset/${encodeURIComponent(symbol)}`);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Chọn một mã; `fromChart` thì biểu đồ đã đổi rồi. */
    const pick = (next: string, fromChart = false) => {
        if (next === symbol) return;
        symbol = next;
        mark();
        if (fromChart) return;
        clearTimeout(timer);
        timer = setTimeout(() => chart?.setSymbol(symbol), CHART_WAIT);
    };
    /** Mã đang xem không có trong bảng thì xem mã đầu bảng. */
    const pickFirst = () => {
        const list = rows().map((row) => row.dataset.s!);
        if (list.length > 0 && !list.includes(symbol)) pick(list[0]!);
        else mark();
    };

    pane.addEventListener('click', (event) => {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
            return;
        const row = (event.target as Element).closest<HTMLElement>('tr[data-s]');
        if (!row || !wide.matches) return;
        event.preventDefault();
        pick(row.dataset.s!);
    });
    document.addEventListener('keydown', (event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step || !wide.matches || event.defaultPrevented) return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        // Ô nhập, biểu đồ và danh sách điều kiện có việc riêng cho hai phím này.
        if (
            (event.target as Element).closest(
                'input, select, textarea, .screen-list, .screen-chart',
            )
        )
            return;
        const list = rows();
        const at = list.findIndex((row) => row.dataset.s === symbol);
        const next = list[at < 0 ? 0 : at + step];
        if (list.length === 0) return;
        event.preventDefault();
        if (!next) return;
        pick(next.dataset.s!);
        next.scrollIntoView({ block: 'nearest' });
    });

    /* ------------------------------------------------------------- điều kiện */

    const indicators = (): readonly DefId[] => {
        if (now === MINE) return own;
        const ids = sets.find((set) => set.dataset.set === now)?.dataset.indicators;
        return ids ? (ids.split(' ') as DefId[]) : [];
    };
    const show = (next: string) => {
        now = next;
        page.dataset.now = next;
        select.value = next;
        for (const set of sets) set.hidden = set.dataset.set !== next;
        for (const each of page.querySelectorAll<HTMLElement>('[data-common]'))
            each.hidden = next === MINE;
        for (const link of links)
            if (link.dataset.c === next) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
        if (next === MINE) void openMine();
        chart?.setIndicators(indicators());
        pickFirst();
    };
    const choose = (next: string) => {
        if (next === now) return;
        pane.scrollTop = 0;
        history.replaceState(null, '', `?c=${next}`);
        show(next);
    };
    select.addEventListener('change', () => choose(select.value));
    for (const link of links)
        link.addEventListener('click', (event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            choose(link.dataset.c!);
        });

    /* ------------------------------------------------------ điều kiện của tôi */

    let context: PageContext | null = null;
    let mine: Promise<MinePanel> | null = null;
    const openMine = async () => {
        mine ??= import('./mine').then((m) =>
            m.mountMine(mineSet, {
                locale,
                onListed: () => now === MINE && pickFirst(),
                onRan: (ids) => {
                    own = ids;
                    if (now === MINE) chart?.setIndicators(own);
                },
            }),
        );
        try {
            const panel = await mine;
            // Màn rộng: chờ kho và danh mục của biểu đồ, kẻo trang có hai bản.
            if (context) panel.setContext(context);
            else if (!wide.matches || failed) panel.useOwnContext();
            return panel;
        } catch (error) {
            console.error(error);
            mine = null;
            mineSet.textContent = mineSet.dataset.failed!;
            return null;
        }
    };
    const openLink = async () => {
        const [, id] = LINK.exec(location.hash) ?? [];
        if (id === undefined) return;
        if (now !== MINE) history.replaceState(null, '', `?c=${MINE}${location.hash}`);
        show(MINE);
        (await openMine())?.open(id);
    };
    window.addEventListener('hashchange', () => void openLink());

    /* --------------------------------------------------------------- biểu đồ */

    let failed = false;
    let mounting = false;
    const mountChart = async () => {
        if (mounting || !wide.matches) return;
        mounting = true;
        const el = $('.screen-terminal');
        // Phần tài khoản nhận ra trang có biểu đồ qua id này.
        el.id = 'terminal-root';
        try {
            const { mountTerminal } = await import('../../terminal/mount');
            const { DEFAULT_SYMBOL } = await import('../../terminal/workspace/storage');
            // Cửa sổ vừa kéo rộng: kho bảng này tự tạo phải nhả trước khi biểu đồ tạo kho của nó.
            (await mine?.catch(() => null))?.setContext(null);
            const first = symbol || DEFAULT_SYMBOL;
            chart = mountTerminal(el, {
                symbol: first,
                locale,
                persist: false,
                transientIndicators: indicators(),
                onSymbol: (next) => pick(next, true),
                onScan: (target) => {
                    choose(MINE);
                    void openMine().then((panel) => target && panel?.take(target));
                },
                page: (ctx) => {
                    context = ctx;
                    void mine?.then((panel) => panel.setContext(ctx));
                },
            });
            if (symbol === '') pick(first, true);
            else if (symbol !== first) chart.setSymbol(symbol);
        } catch (error) {
            console.error(error);
            failed = true;
            el.hidden = true;
            el.nextElementSibling!.removeAttribute('hidden');
            void mine?.then((panel) => panel.useOwnContext());
        }
    };
    wide.addEventListener('change', () => void mountChart());

    /* ------------------------------------------------- danh sách mở hay đóng */

    const setList = (state: string | undefined) => (page.dataset.list = state);
    try {
        setList(localStorage.getItem(LIST_KEY) ?? undefined);
    } catch {
        /* Kho bị chặn: theo bề rộng màn hình. */
    }
    for (const button of page.querySelectorAll<HTMLButtonElement>('button[data-list]'))
        button.addEventListener('click', () => {
            const state = button.dataset.list!;
            setList(state);
            const other = state === 'open' ? 'closed' : 'open';
            $(`button[data-list=${other}]`).focus();
            try {
                localStorage.setItem(LIST_KEY, state);
            } catch {
                /* Chỉ nhớ tới khi rời trang. */
            }
        });

    /* ------------------------------------------------------------- lần mở này */

    // Quay lại hay tải lại thì về đúng dòng và chỗ cuộn cũ.
    const kept = (history.state as { scan?: Kept } | null)?.scan;
    if (kept) symbol = kept.symbol;
    window.addEventListener('pagehide', () =>
        history.replaceState({ scan: { symbol, top: pane.scrollTop } satisfies Kept }, ''),
    );
    if (now === MINE || LINK.test(location.hash)) void (location.hash ? openLink() : show(MINE));
    else show(now);
    if (kept) pane.scrollTop = kept.top;
    // Bảng dùng được trước, biểu đồ sau.
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 200));
    idle(() => void mountChart());
}

const page = document.querySelector<HTMLElement>('.screen-page');
if (page) start(page);
