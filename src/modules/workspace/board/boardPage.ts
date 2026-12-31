/**
 * Trang Thị trường ở trình duyệt: bảy thẻ, xếp theo cột, lọc ngành, sao, và nhớ chỗ đang xem. Các dòng
 * máy chủ đã dựng được dùng lại; chỉ mã đang theo dõi nằm ngoài 250 mã mới phải tải thêm.
 */
import { clientTranslations } from '@core/i18n';
import { ageOf, ASK_MS, awaited } from '@core/api/m0';
import type { MarketBoard } from '@core/api/marketBoard';
import {
    WATCHLISTS_KEY,
    addSymbol,
    browserStorage,
    isFull,
    loadWatchlists,
    removeSymbol,
    saveWatchlists,
} from '../../../terminal/workspace/watchlists';
import { getData, toast } from '../charts';
import {
    openTab,
    parseSaved,
    sortBy,
    stateFromUrl,
    visibleRows,
    type BoardRow,
    type BoardState,
    type BoardTab,
    type SortKey,
} from './boardState';
import { SORT_KEYS, rowHtml } from './boardTable';

const STATE_KEY = 'merix.board';
const RELOAD_KEY = 'merix.board.reloaded';
/** Máy chủ giữ bảng giá chừng ấy lâu (`cachedApiGet`): tải lại sớm hơn vẫn ra trang cũ. */
const SERVER_CACHE_MS = 60_000;
type Row = BoardRow & { el: HTMLTableRowElement };

function readRow(el: HTMLTableRowElement): Row {
    const values = el.dataset.k!.split(',');
    const numbers = SORT_KEYS.map((key, i) => [key, values[i] ? Number(values[i]) : null]);
    return {
        ...(Object.fromEntries(numbers) as Omit<BoardRow, 'symbol' | 'sector'>),
        symbol: el.dataset.s!,
        sector: values[SORT_KEYS.length] || null,
        el,
    };
}

/** Tải lại trang, tối đa một lần trong thời gian máy chủ còn giữ bảng cũ để không lặp mãi. */
function reloadPage(): boolean {
    try {
        if (Date.now() - Number(sessionStorage.getItem(RELOAD_KEY)) < SERVER_CACHE_MS) return false;
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
        return false;
    }
    location.reload();
    return true;
}

/** Người xem đang gõ dở hay đang mở hộp thoại: tải lại sẽ làm mất. */
const busy = () =>
    !!document.querySelector('input:focus, textarea:focus, dialog[open], [role="dialog"]') ||
    [...document.querySelectorAll<HTMLInputElement>('input, textarea')].some(
        (field) => field.value !== field.defaultValue,
    );

/**
 * Mỗi dự báo ở mỗi tuổi chỉ tải lại một lần. Đồng hồ của máy này có thể lệch với máy chủ, khi đó trang mới
 * vẫn trông như phải tải lại. Không có chỗ để nhớ thì không tải lại.
 */
function reloadOnce(staleFrom: string) {
    if (busy()) return;
    const key = `${RELOAD_KEY}:${staleFrom} ${ageOf(staleFrom)}`;
    try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, '1');
    } catch {
        return;
    }
    location.reload();
}

function start(pane: HTMLElement) {
    const t = clientTranslations();
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
        document.querySelector<T>(selector)!;
    const table = pane.querySelector('table')!;
    const body = table.tBodies[0]!;
    const empty = $('#board-empty');
    const missing = $('#board-missing');
    const retry = missing.querySelector('button')!;
    const listNote = $('#board-list');
    const count = $('#board-count');
    const select = $<HTMLSelectElement>('#sector-select');
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[data-tab]')];
    const searching = count.dataset.search !== undefined;
    /** Câu của máy chủ khi bảng không có dòng nào (chưa có phiên, tìm không ra), và tiêu đề kết quả tìm. */
    const said = { empty: empty.textContent!.trim(), count: count.textContent };

    const rows = [...body.rows].map(readRow);
    const known = new Set(rows.map((r) => r.symbol));
    /** Mã theo dõi ngoài 250; `null` là máy chủ không có giá phiên này. */
    const extra = new Map<string, Row | null>();
    let request: AbortController | undefined;
    let failed = false;
    let state: BoardState = stateFromUrl(new URLSearchParams(location.search));
    let lists = loadWatchlists(browserStorage());
    const watched = () => lists.lists[lists.active]?.symbols ?? [];

    function save() {
        if (searching) return;
        try {
            sessionStorage.setItem(STATE_KEY, JSON.stringify({ ...state, top: pane.scrollTop }));
        } catch {
            /* Không có chỗ lưu thì quay lại trang sẽ mở từ đầu. */
        }
    }

    function drawStars() {
        const on = new Set(watched());
        for (const r of [...rows, ...extra.values()])
            r?.el
                .querySelector('[data-star]')!
                .setAttribute('aria-pressed', String(on.has(r.symbol)));
    }

    function draw() {
        const list = watched();
        const watching = state.tab === 'watch';
        const all = watching ? [...rows, ...[...extra.values()].filter((r) => r !== null)] : rows;
        const shown = visibleRows(all, state, new Set(list));
        for (const r of shown) r.el.hidden = false;
        body.replaceChildren(...shown.map((r) => r.el));
        table.hidden = !shown.length;

        // Có từ hai danh mục trở lên thì phải nói đang xem danh mục nào.
        const name =
            watching && lists.lists.length > 1
                ? lists.lists[lists.active]!.name || t('board.defaultList')
                : '';
        const waiting = watching && list.some((s) => !known.has(s) && !extra.has(s));
        const stuck = waiting && failed;
        empty.textContent =
            watching && !list.length
                ? name
                    ? t('board.noWatchedList', name)
                    : t('board.noWatched')
                : waiting
                  ? t('load.stocks')
                  : !rows.length && !watching
                    ? said.empty
                    : t(state.sector ? 'board.noSector' : 'board.none');
        empty.hidden = shown.length > 0 || stuck || !empty.textContent;
        const absent = watching ? list.filter((s) => extra.get(s) === null) : [];
        missing.hidden = !absent.length && !stuck;
        missing.querySelector('span')!.textContent = [
            absent.length ? t('board.missing', absent.join(', ')) : '',
            stuck ? t('load.failedData') : '',
        ]
            .join(' ')
            .trim();
        retry.hidden = !stuck;

        count.textContent =
            searching && !watching
                ? said.count
                : !shown.length
                  ? '' // Câu trong khung bảng đã nói.
                  : watching
                    ? name
                        ? t('board.countList', shown.length, name)
                        : t('board.countWatched', shown.length)
                    : shown.length === rows.length
                      ? t('board.count', rows.length)
                      : t('board.countPart', shown.length, rows.length);
        listNote.hidden = !name || !shown.length;
        listNote.textContent = count.textContent;
        for (const tab of tabs) {
            const on = tab.dataset.tab === state.tab;
            tab.setAttribute('aria-selected', String(on));
            tab.tabIndex = on ? 0 : -1;
            if (on) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        for (const button of table.querySelectorAll<HTMLElement>('[data-sort]')) {
            const head = button.parentElement!;
            if (button.dataset.sort === state.sort)
                head.setAttribute('aria-sort', state.asc ? 'ascending' : 'descending');
            else head.removeAttribute('aria-sort');
        }
        for (const button of document.querySelectorAll<HTMLElement>('[data-sector]'))
            button.setAttribute('aria-pressed', String(button.dataset.sector === state.sector));
        select.value = state.sector;
        select.toggleAttribute('data-on', !!state.sector);
    }

    async function loadExtra() {
        if (state.tab !== 'watch') return;
        const wanted = watched().filter((s) => !known.has(s) && !extra.has(s));
        request?.abort();
        if (!wanted.length) return;
        const { signal } = (request = new AbortController());
        failed = false;
        try {
            const board = await getData<MarketBoard>('board', { symbols: wanted.join() }, signal);
            // Trang mở từ trước khi có phiên, số khối ngoại hay dự báo mới: hai phiên không đứng chung.
            if (
                (board.tradingDate ?? '') !== table.dataset.session ||
                (board.foreignDate ?? '') !== table.dataset.foreign ||
                (board.forecastSession ?? '') !== table.dataset.forecast
            ) {
                if (reloadPage()) return;
                throw new Error('board of another session');
            }
            for (const symbol of wanted) extra.set(symbol, null);
            const holder = document.createElement('tbody');
            holder.innerHTML = board.items.map((item) => rowHtml(item, t)).join('');
            for (const el of holder.rows) extra.set(el.dataset.s!, readRow(el));
            drawStars();
        } catch {
            if (signal.aborted) return;
            failed = true;
        }
        if (state.tab === 'watch') draw();
    }

    let askedAt = Date.now();
    /**
     * Trang để mở: có dự báo mới, hay dự báo đang hiện vừa thành cũ, thì tải lại để máy chủ viết lại chữ và
     * ngày. Hỏi trước rồi mới tải lại, kẻo máy chủ đang hỏng thì mất luôn trang đang xem.
     */
    async function checkForecast() {
        const { staleFrom, forecast, age } = table.dataset;
        const aged = !!staleFrom && ageOf(staleFrom) !== age;
        if (document.visibilityState !== 'visible' || !(aged || awaited(staleFrom))) return;
        if (Date.now() - askedAt < ASK_MS || busy()) return;
        askedAt = Date.now();
        try {
            const board = await getData<MarketBoard>('board', { symbols: rows[0]?.symbol ?? '' });
            const next = board.staleFrom;
            // Bảng của cả trang có thể còn nằm trong cache của máy chủ: chờ nó hết hạn.
            if (next && board.forecastSession !== forecast)
                setTimeout(() => reloadOnce(next), SERVER_CACHE_MS);
            else if (aged) reloadOnce(staleFrom);
        } catch {
            /* Lỗi mạng hay máy chủ: chờ lượt sau. */
        }
    }

    function show(next: BoardState) {
        state = next;
        void loadExtra();
        draw();
        pane.scrollTop = 0;
        save();
    }

    function reloadLists() {
        lists = loadWatchlists(browserStorage());
        drawStars();
        if (state.tab !== 'watch') return;
        void loadExtra();
        draw();
    }

    function toggleStar(button: HTMLElement) {
        const symbol = button.dataset.star!;
        const storage = browserStorage();
        // Trang về từ bfcache có thể đã lỡ sự kiện `storage` của biểu đồ: đọc lại trước khi ghi.
        if (storage) lists = loadWatchlists(storage);
        const had = watched().includes(symbol);
        if (!had && isFull(lists)) {
            drawStars();
            toast(t('workspace.watchlistFull'));
            return;
        }
        lists = had ? removeSymbol(lists, symbol) : addSymbol(lists, symbol);
        if (saveWatchlists(lists, storage) !== 'saved') toast(t('workspace.watchlistNotSaved'));
        drawStars();
        if (state.tab !== 'watch') return;
        // Dòng vừa bỏ biến mất: giữ con trỏ bàn phím ở dòng thế chỗ nó.
        const at = [...body.rows].findIndex((r) => r.contains(button));
        draw();
        if (!had) return;
        const next = body.rows[Math.min(at, body.rows.length - 1)];
        (next?.querySelector<HTMLElement>('[data-star]') ?? pane).focus({ preventScroll: true });
    }

    const pickSector = (code: string) =>
        show({ ...state, sector: code === state.sector ? '' : code });

    for (const [i, tab] of tabs.entries()) {
        tab.addEventListener('click', () =>
            show(openTab(tab.dataset.tab as BoardTab, state.sector)),
        );
        tab.addEventListener('keydown', (event) => {
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            const next = tabs[(i + step + tabs.length) % tabs.length]!;
            next.click();
            next.focus();
        });
    }
    select.addEventListener('change', () => show({ ...state, sector: select.value }));
    document.querySelector('.sector-table')?.addEventListener('click', (event) => {
        const row = (event.target as Element).closest('tbody tr');
        const code = row?.querySelector<HTMLElement>('[data-sector]')?.dataset.sector;
        if (code) pickSector(code);
    });
    table.addEventListener('click', (event) => {
        const target = event.target as Element;
        const button = target.closest<HTMLElement>('button');
        if (button?.dataset.sort) show(sortBy(state, button.dataset.sort as SortKey));
        else if (button?.dataset.star) toggleStar(button);
        else if (!button && !target.closest('a')) {
            // Cả dòng bấm được; kéo để bôi đen chữ thì không phải là bấm.
            const link = target.closest('tbody tr')?.querySelector('a');
            if (link && !getSelection()?.toString())
                link.dispatchEvent(new MouseEvent('click', event)); // Giữ Ctrl để mở thẻ mới.
        }
    });
    retry.addEventListener('click', () => {
        void loadExtra();
        draw();
        pane.focus({ preventScroll: true }); // Nút vừa ẩn.
    });
    window.addEventListener('storage', (event) => {
        if (event.key === WATCHLISTS_KEY || event.key === null) reloadLists();
    });
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) reloadLists();
    });
    window.addEventListener('pagehide', save);
    setInterval(() => void checkForecast(), 300_000);
    document.addEventListener('visibilitychange', () => void checkForecast());

    // Địa chỉ ghi rõ thẻ hay ngành thì theo địa chỉ, trừ khi đang quay lại hay tải lại trang.
    const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const asked = /[?&](sector|view)=/.test(location.search) && visit?.type === 'navigate';
    let saved: ReturnType<typeof parseSaved> = null;
    try {
        saved = searching || asked ? null : parseSaved(sessionStorage.getItem(STATE_KEY));
    } catch {
        /* Kho bị chặn: mở từ đầu. */
    }
    if (saved) {
        const { top, ...rest } = saved;
        state = rest;
        const loaded = loadExtra();
        draw();
        pane.scrollTop = top;
        // Mã phải tải thêm làm bảng dài ra: đặt lại chỗ cuộn, trừ khi người xem đã tự cuộn.
        const reached = pane.scrollTop;
        void loaded.then(() => {
            if (pane.scrollTop === reached) pane.scrollTop = top;
        });
    } else if (state.tab === 'watch') {
        void loadExtra();
        draw();
    }
    drawStars();
}

const pane = document.querySelector<HTMLElement>('#board');
if (pane) start(pane);
