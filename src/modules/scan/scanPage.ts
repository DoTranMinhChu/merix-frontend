/**
 * Trang Lọc mã ở trình duyệt: đổi bảng nào hiện, chọn dòng bằng chuột hay mũi tên, và gắn biểu đồ sau khi
 * bảng đã dùng được. Màn hẹp hơn 1024px không có biểu đồ: bấm dòng là mở trang mã.
 */
import { DEFAULT_LOCALE, isLocale, localePath } from '@core/i18n';
import { keepNews, takeEarlyEvents, waitForAccount } from '../../account/boot';
import type { PageContext } from '../../terminal/components/Terminal';
import type { TerminalHandle } from '../../terminal/mount';
import type { WantedIndicator } from '../../terminal/indicators/instance';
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

    const el = $('.screen-terminal');
    /** Phần tài khoản nhận ra trang có biểu đồ qua id này, và chờ nó đọc kho. */
    const expectChart = () => {
        el.id = 'terminal-root';
        void waitForAccount(0);
    };
    // Ngay từ đầu, trước `shell.ts`: biểu đồ gắn muộn, mà dữ liệu của người trước phải được dọn trước đó.
    if (wide.matches) expectChart();

    let now = page.dataset.now!;
    let symbol = '';
    let chart: TerminalHandle | null = null;
    /** Chỉ báo mà kết quả của điều kiện của tôi đã chạy bằng. */
    let own: readonly WantedIndicator[] = [];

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
        const target = event.target as Element;
        const row = target.closest<HTMLElement>('tr[data-s]');
        if (!row) return;
        // Không có biểu đồ: cả dòng là liên kết tới trang mã.
        if (!wide.matches) {
            if (!target.closest('a')) row.querySelector('a')!.click();
            return;
        }
        event.preventDefault();
        pick(row.dataset.s!);
    });
    document.addEventListener('keydown', (event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step || !wide.matches || event.defaultPrevented) return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        // Ngoài cột kết quả thì hai phím này có việc riêng: biểu đồ, các menu và hộp gắn thẳng vào `body`.
        const target = event.target as Element;
        if (target !== document.body && !target.closest('.screen-found')) return;
        if (target.closest('input, select, textarea')) return;
        const list = rows();
        const at = list.findIndex((row) => row.dataset.s === symbol);
        const next = list[at < 0 ? 0 : at + step];
        if (list.length === 0) return;
        event.preventDefault();
        if (!next) return;
        pick(next.dataset.s!);
        // Tiêu điểm đi theo: Enter và trình đọc màn hình ở đúng dòng này.
        if (pane.contains(target)) next.querySelector('a')!.focus({ preventScroll: true });
        next.scrollIntoView({ block: 'nearest' });
    });

    /* ------------------------------------------------------------- điều kiện */

    const indicators = (): readonly WantedIndicator[] => {
        if (now === MINE) return own;
        const ids = sets.find((set) => set.dataset.set === now)?.dataset.indicators;
        return ids ? ids.split(' ').map((defId) => ({ defId: defId as DefId })) : [];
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
        mine ??= import('./mine').then((m) => {
            // Lời báo của lần tải hỏng trước.
            mineSet.textContent = '';
            return m.mountMine(mineSet, {
                locale,
                onListed: () => {
                    if (now !== MINE) return;
                    pickFirst();
                    if (top) pane.scrollTop = top;
                    top = 0;
                },
                onRan: (ran) => {
                    own = ran;
                    if (now === MINE) chart?.setIndicators(own);
                },
            });
        });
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
        expectChart();
        try {
            const { mountTerminal } = await import('./chart');
            // Cửa sổ vừa kéo rộng: kho bảng này tự tạo phải nhả trước khi biểu đồ tạo kho của nó.
            (await mine?.catch(() => null))?.setContext(null);
            const first = symbol || page.dataset.symbol!;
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
        } catch (error) {
            console.error(error);
            failed = true;
            // Không còn biểu đồ nào để chờ: việc cần báo để dành cho biểu đồ sau.
            el.id = '';
            takeEarlyEvents().forEach(keepNews);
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
    /** Chỗ cuộn cũ ở kết quả của tôi, chờ bảng ấy hiện ra. */
    let top = now === MINE && kept ? kept.top : 0;
    window.addEventListener('pagehide', () =>
        history.replaceState({ scan: { symbol, top: pane.scrollTop } satisfies Kept }, ''),
    );
    if (LINK.test(location.hash)) void openLink();
    else show(now);
    if (kept) pane.scrollTop = kept.top;
    // Bảng dùng được trước, biểu đồ sau.
    const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 200));
    idle(() => void mountChart());
}

const page = document.querySelector<HTMLElement>('.screen-page');
if (page) start(page);
