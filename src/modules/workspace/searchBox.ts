/**
 * Ô tìm mã trên thanh đầu trang: phím `/` để vào, gợi ý kèm giá tô theo phiên hôm nay, mũi tên và
 * Enter để mở, Esc để xoá rồi thoát. Để trống thì hiện các mã xem gần đây, chưa xem mã nào thì hiện
 * các mã giao dịch nhiều nhất.
 */
import { boardQuote, type PriceTone } from '@core/api/board';
import { escapeHtml as e, type MarketAsset, type MarketSnapshot } from '@core/api/market';
import type { MarketBoard, SessionTone } from '@core/api/marketBoard';
import { clientTranslations, localePath } from '@core/i18n';
import { formatBoardPct, formatBoardPrice, shortCompanyName } from '@core/i18n/format';
import { SYMBOL_PATTERN } from '../../terminal/workspace/watchlists';
import { getData } from './charts';

export const RECENT_KEY = 'merix.recent';
const MAX_RECENT = 9;
const SHOWN = 8;
const TYPING_MS = 150;

const TONE_CLASS: Record<PriceTone, string> = {
    up: 'tone-up',
    down: 'tone-down',
    ref: 'tone-flat',
    ceil: 'tone-ceiling',
    floor: 'tone-floor',
};

const SESSION_TONE: Record<SessionTone, PriceTone> = {
    UP: 'up',
    DOWN: 'down',
    FLAT: 'ref',
    CEILING: 'ceil',
    FLOOR: 'floor',
};

export function recentSymbols(): string[] {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
        return Array.isArray(saved)
            ? saved.filter((s) => typeof s === 'string' && SYMBOL_PATTERN.test(s))
            : [];
    } catch {
        return [];
    }
}

/** Trang mã gọi khi mở hay đổi mã; mã mới nhất đứng đầu, giữ tối đa 9 mã. */
export function rememberSymbol(symbol: string): void {
    if (!SYMBOL_PATTERN.test(symbol)) return;
    const next = [symbol, ...recentSymbols().filter((s) => s !== symbol)].slice(0, MAX_RECENT);
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
        /* Kho đầy hay bị chặn: chỉ mất phần gợi ý. */
    }
}

const snapshot = async (params: Record<string, string>, signal: AbortSignal) =>
    (await getData<MarketSnapshot>('snapshot', params, signal)).items;

async function findRecent(symbols: string[], signal: AbortSignal): Promise<MarketAsset[]> {
    const params = { symbols: symbols.join(','), limit: String(SHOWN) };
    const pages = await Promise.all(
        ['STOCK', 'MARKET'].map((level) => snapshot({ level, ...params }, signal)),
    );
    const found = new Map(pages.flat().map((a) => [a.symbol, a]));
    return symbols.flatMap((s) => found.get(s) ?? []);
}

type Suggestion = Pick<MarketAsset, 'symbol' | 'name' | 'level' | 'exchange' | 'prices'> & {
    /** Bảng giá đã biết màu, kể cả biên ±40% mà `boardQuote` không biết. */
    tone?: PriceTone;
};

/** Hỏi một lần cho mỗi trang, ở lần đầu người xem vào ô tìm. */
let traded: Suggestion[] | undefined;
async function mostTraded(signal: AbortSignal): Promise<Suggestion[]> {
    if (traded) return traded;
    const board = await getData<MarketBoard>('board', { limit: String(SHOWN) }, signal);
    const price = (date: string, close: number) => ({
        date,
        close,
        open: null,
        high: null,
        low: null,
        volume: null,
    });
    return (traded = board.items.map((i) => ({
        symbol: i.symbol,
        name: i.name,
        level: 'STOCK',
        exchange: i.exchange,
        prices: [price('', i.reference), price(i.tradingDate, i.close)],
        tone: SESSION_TONE[i.tone],
    })));
}

/** Mã trong chữ đã gõ, bỏ dấu: bộ gõ Telex biến GAS thành "gá", HAX thành "hã". */
const plainCode = (text: string) =>
    text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toUpperCase();

/**
 * Mã gõ đúng, chỉ số, mã bắt đầu bằng chữ đã gõ, rồi mã khớp theo tên.
 *
 * Máy chủ xếp theo A–Z nên "vi" ra ABR, ACV… trước VIC cả trăm mã. Con trỏ `after` có dạng
 * `<mã>:<id>`, nên hỏi tiếp từ sau chữ đã gõ là ra đúng các mã bắt đầu bằng nó.
 * shortcut: tìm tên còn phân biệt dấu ("ngan hang" không ra ngân hàng) tới khi máy chủ bỏ dấu.
 */
async function find(query: string, signal: AbortSignal): Promise<MarketAsset[]> {
    const search = query.slice(0, 120);
    const code = plainCode(search);
    const limit = String(SHOWN);
    const [byCode, indices, byName] = await Promise.all([
        /^[A-Z0-9]+$/.test(code)
            ? snapshot({ level: 'STOCK', search: code, limit, after: `${code}:0` }, signal)
            : [],
        snapshot({ level: 'MARKET', search, limit }, signal),
        snapshot({ level: 'STOCK', search, limit }, signal),
    ]);
    const all = [
        ...byCode.filter((a) => a.symbol === code),
        // Sàn HNX không còn cổ phiếu nào; chỉ số của nó đã đứng.
        ...indices.filter((a) => a.symbol !== 'HNXINDEX'),
        ...byCode.filter((a) => a.symbol.startsWith(code)),
        ...byName,
    ];
    return [...new Map(all.map((a) => [a.symbol, a])).values()].slice(0, SHOWN);
}

export function bindSearch(form: HTMLFormElement): void {
    const t = clientTranslations();
    const input = form.querySelector('input')!;
    const box = form.querySelector<HTMLElement>('.suggest')!;
    const note = box.querySelector('p')!;
    // Nằm ngoài khung ẩn: trình đọc màn hình bỏ qua câu xuất hiện cùng lúc với vùng chứa nó.
    const spoken = form.querySelector('[role="status"]')!;
    const list = box.querySelector('ul')!;
    if (window.innerWidth < 1024) input.placeholder = t('search.short');
    let items: Suggestion[] = [];
    let active = -1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;
    let loading = Promise.resolve();

    const mark = (index: number) => {
        active = index < 0 || !items.length ? -1 : index % items.length;
        [...list.children].forEach((row, i) => {
            row.setAttribute('aria-selected', String(i === active));
            if (i === active) row.scrollIntoView({ block: 'nearest' });
        });
        if (active < 0) input.removeAttribute('aria-activedescendant');
        else input.setAttribute('aria-activedescendant', list.children[active]!.id);
    };
    /** Bàn phím ảo che phần dưới mà không đổi chiều cao trang: khung chỉ dài tới mép trên của nó. */
    const fit = () => {
        const seen = window.visualViewport;
        if (!seen || box.hidden) return;
        const room = seen.offsetTop + seen.height - box.getBoundingClientRect().top - 8;
        box.style.maxHeight = `${Math.max(room, 120)}px`;
    };
    const close = () => {
        clearTimeout(timer);
        timer = undefined;
        request?.abort();
        box.hidden = true;
        spoken.textContent = '';
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
    };
    const row = (a: Suggestion) => {
        const q = boardQuote(a);
        const priceTone = a.tone ?? q.tone;
        const tone = priceTone ? TONE_CLASS[priceTone] : '';
        const stock = a.level === 'STOCK';
        const limit =
            priceTone === 'ceil'
                ? t('search.atCeiling')
                : priceTone === 'floor'
                  ? t('search.atFloor')
                  : '';
        return (
            `<li role="option" id="suggest-${e(a.symbol)}" aria-selected="false">` +
            `<b class="${tone}">${e(stock ? a.symbol : a.name)}</b>` +
            `<span class="name">${stock ? e(shortCompanyName(a.name)) : ''}</span>` +
            `<span class="${tone}">${formatBoardPrice(q.price, a.level)}${limit && `<span class="sr-only"> ${e(limit)}</span>`}</span>` +
            `<span class="${tone}">${formatBoardPct(q.changePct)}</span></li>`
        );
    };
    const refresh = async () => {
        request?.abort();
        const { signal } = (request = new AbortController());
        const query = input.value.trim();
        const here = /\/(?:asset|chart)\/([^/]+)/.exec(location.pathname)?.[1];
        const recent = query ? [] : recentSymbols().filter((s) => s !== here);
        let message = query ? '' : t(recent.length ? 'search.recent' : 'search.mostTraded');
        try {
            const found = await (query
                ? find(query, signal)
                : recent.length
                  ? findRecent(recent.slice(0, SHOWN), signal)
                  : mostTraded(signal));
            if (signal.aborted) return;
            items = found;
            if (query && !items.length) message = t('search.none');
        } catch {
            if (signal.aborted) return;
            items = [];
            message = t('load.failedData');
        }
        note.textContent = spoken.textContent = message;
        list.innerHTML = items.map(row).join('');
        box.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        fit();
        // Đang gõ thì chọn sẵn dòng đầu để Enter mở nó; danh sách gần đây thì chờ người dùng chọn.
        mark(query ? 0 : -1);
    };
    const run = () => {
        clearTimeout(timer);
        timer = undefined;
        loading = refresh();
    };
    const open = (a: Suggestion | undefined) => {
        if (!a) return;
        input.value = '';
        close();
        location.assign(localePath(t.locale, `/asset/${encodeURIComponent(a.symbol)}`));
    };

    window.visualViewport?.addEventListener('resize', fit);
    input.addEventListener('focus', run);
    input.addEventListener('blur', close);
    input.addEventListener('click', () => {
        if (box.hidden) run();
    });
    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(run, TYPING_MS);
    });
    // Giữ con trỏ trong ô: bấm chọn mà ô mất focus thì danh sách đóng trước cú bấm.
    box.addEventListener('pointerdown', (event) => event.preventDefault());
    list.addEventListener('click', (event) => {
        const hit = (event.target as Element).closest('li');
        if (hit) open(items[[...list.children].indexOf(hit)]);
    });
    input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (box.hidden) run();
            else if (event.key === 'ArrowDown') mark(active + 1);
            else mark(active > 0 ? active - 1 : items.length - 1);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            if (input.value) {
                input.value = '';
                run();
            } else input.blur();
        }
    });
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        // Gõ xong bấm Enter ngay: chờ kết quả của đúng chữ vừa gõ, không mở dòng của chữ trước.
        if (timer !== undefined) run();
        const mine = loading;
        await mine;
        // Trong lúc chờ mà đã gõ tiếp hay bấm Esc thì cú Enter này hết hiệu lực.
        if (mine === loading && timer === undefined && !box.hidden) open(items[active]);
    });
    document.addEventListener('keydown', (event) => {
        const at = event.target as HTMLElement;
        if (
            event.key !== '/' ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.defaultPrevented ||
            at.isContentEditable ||
            at.matches?.('input, textarea, select') ||
            document.querySelector('dialog[open], [aria-modal="true"]')
        )
            return;
        event.preventDefault();
        input.focus();
    });
}
