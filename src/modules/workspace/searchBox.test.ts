// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetLevel } from '@core/api/types';
import { boardItem } from './board/fixture';
import { bindSearch, recentSymbols, rememberSymbol } from './searchBox';

const asset = (symbol: string, closes: number[], level: AssetLevel = 'STOCK') => ({
    assetId: 1,
    symbol,
    name: level === 'MARKET' ? 'VN-Index' : `Công ty Cổ phần ${symbol} <b>`,
    level,
    exchange: level === 'STOCK' ? 'HSX' : null,
    sector: null,
    currency: 'VND',
    prices: closes.map((close, i) => ({ date: `2026-12-${29 + i}`, close, volume: 1 })),
    forecast: null,
});

/** Node có `localStorage` riêng che bản của happy-dom, nên dựng một kho nhỏ. */
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    clear: () => kept.clear(),
});

let answer: (params: URLSearchParams) => unknown[];
let asked: URLSearchParams[];
let opened: string[];
let input: HTMLInputElement;
let box: HTMLElement;

const rows = () => [...box.querySelectorAll('li')];
const key = (name: string) =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
};
const enter = () =>
    input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
const shown = () => vi.waitFor(() => expect(box.hidden).toBe(false));
/** Kết quả của chữ vừa gõ, không phải danh sách của ô trống còn hiện lúc chờ. */
const found = (text: string) => vi.waitFor(() => expect(box.textContent).toContain(text));

beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'vi';
    history.replaceState(null, '', '/');
    document.body.innerHTML =
        '<form class="search"><input><p role="status"></p><div class="suggest" hidden><p></p><ul></ul></div></form>';
    input = document.querySelector('input')!;
    box = document.querySelector('.suggest')!;
    asked = [];
    opened = [];
    answer = () => [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            const params = new URL(url, 'http://x').searchParams;
            asked.push(params);
            return Response.json({ items: answer(params) });
        }),
    );
    vi.spyOn(location, 'assign').mockImplementation((url) => void opened.push(String(url)));
    bindSearch(document.querySelector('form')!);
});
afterEach(() => vi.restoreAllMocks());

describe('mã xem gần đây', () => {
    it('mới nhất đứng đầu, không trùng, tối đa 9 mã; dữ liệu hỏng thì coi như rỗng', () => {
        for (const s of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'C']) rememberSymbol(s);
        expect(recentSymbols()).toEqual(['C', 'J', 'I', 'H', 'G', 'F', 'E', 'D', 'B']);
        rememberSymbol('../x');
        expect(recentSymbols()).toHaveLength(9);
        localStorage.setItem('merix.recent', '{"a":');
        expect(recentSymbols()).toEqual([]);
        localStorage.setItem('merix.recent', '["FPT",7,"<b>"]');
        expect(recentSymbols()).toEqual(['FPT']);
    });

    it('ô trống hiện chúng đúng thứ tự, trừ mã đang xem, và không chọn sẵn dòng nào', async () => {
        for (const s of ['HPG', 'FPT', 'VNM']) rememberSymbol(s);
        history.replaceState(null, '', '/asset/VNM');
        answer = (p) =>
            p.get('level') === 'STOCK' ? [asset('HPG', [10, 11]), asset('FPT', [10, 9])] : [];
        input.focus();
        await shown();
        expect(rows().map((r) => r.querySelector('b')!.textContent)).toEqual(['FPT', 'HPG']);
        expect(asked[0]!.get('symbols')).toBe('FPT,HPG');
        expect(box.querySelector('p')!.textContent).toBe('Xem gần đây');
        expect(input.hasAttribute('aria-activedescendant')).toBe(false);
        enter();
        await Promise.resolve();
        expect(opened).toEqual([]);
        key('ArrowUp');
        enter();
        await vi.waitFor(() => expect(opened).toEqual(['/asset/HPG']));
    });

    it('chưa xem mã nào thì gợi ý tám mã giao dịch nhiều nhất, chỉ hỏi khi vào ô và một lần', async () => {
        expect(asked).toEqual([]);
        answer = () => [boardItem(), boardItem({ symbol: 'VBB', tone: 'CEILING' })];
        input.focus();
        await shown();
        expect(box.querySelector('p')!.textContent).toBe('Giao dịch nhiều nhất');
        expect(asked[0]!.toString()).toBe('kind=board&limit=8');
        expect(rows().map((r) => r.querySelector('b')!.className)).toEqual([
            'tone-up',
            'tone-ceiling',
        ]);
        expect(rows()[0]!.textContent).toBe('VICVingroup245.00+0.41%');
        input.blur();
        input.focus();
        await shown();
        expect(asked).toHaveLength(1);
    });
});

describe('gợi ý', () => {
    it('chỉ số, mã bắt đầu bằng chữ đã gõ, rồi mã khớp tên; màu theo phiên, tên được làm sạch', async () => {
        answer = (p) =>
            p.get('level') === 'MARKET'
                ? [asset('VNINDEX', [1500, 1510], 'MARKET'), asset('HNXINDEX', [2, 1], 'MARKET')]
                : p.get('after') === 'VN:0'
                  ? [asset('VNM', [50_000, 53_500]), asset('VRE', [1, 1])]
                  : [asset('BVN', [10_000, 9_300]), asset('DVN', [10_000, 10_000])];
        input.focus();
        type('vn');
        await found('BVN');
        expect(rows().map((r) => r.querySelector('b')!.textContent)).toEqual([
            'VN-Index',
            'VNM',
            'BVN',
            'DVN',
        ]);
        expect(rows().map((r) => r.querySelector('b')!.className)).toEqual([
            'tone-up',
            'tone-ceiling',
            'tone-floor',
            'tone-flat',
        ]);
        expect(rows()[1]!.textContent).toContain('53.50 giá trần');
        expect(rows()[1]!.textContent).toContain('+7.00%');
        expect(rows()[1]!.querySelector('.name')!.innerHTML).toBe('VNM &lt;b&gt;');
        expect(rows()[0]!.getAttribute('aria-selected')).toBe('true');
        key('ArrowDown');
        expect(input.getAttribute('aria-activedescendant')).toBe('suggest-VNM');
        enter();
        await vi.waitFor(() => expect(opened).toEqual(['/asset/VNM']));
    });

    it('gõ xong bấm Enter ngay thì mở đúng mã vừa gõ, không mở dòng của chữ trước', async () => {
        answer = (p) =>
            p.get('level') === 'STOCK' ? [asset(p.get('search')!.toUpperCase(), [1, 2])] : [];
        input.focus();
        type('fp');
        await shown();
        type('hpg');
        enter();
        await vi.waitFor(() => expect(opened).toEqual(['/asset/HPG']));
    });

    it('chữ có dấu do bộ gõ Telex vẫn tìm ra mã', async () => {
        answer = (p) =>
            p.get('after') === 'GA:0' && p.get('search') === 'GA' ? [asset('GAS', [1, 2])] : [];
        input.focus();
        type('gá');
        await found('GAS');
        expect(rows().map((r) => r.querySelector('b')!.textContent)).toEqual(['GAS']);
    });

    it('Enter rồi đổi ý trước khi có kết quả thì không mở dòng của danh sách cũ', async () => {
        rememberSymbol('HPG');
        answer = (p) => (p.get('level') === 'STOCK' ? [asset('HPG', [1, 2])] : []);
        input.focus();
        type('hp');
        await vi.waitFor(() => expect(rows()[0]?.getAttribute('aria-selected')).toBe('true'));
        vi.stubGlobal(
            'fetch',
            (_url: string, { signal }: RequestInit) =>
                new Promise((_ok, fail) =>
                    signal!.addEventListener('abort', () => fail(signal!.reason)),
                ),
        );
        type('hpgx');
        enter();
        key('Escape');
        await new Promise((ok) => setTimeout(ok, 20));
        expect(opened).toEqual([]);
        type('fpt');
        enter();
        type('fptx');
        await new Promise((ok) => setTimeout(ok, 200));
        expect(opened).toEqual([]);
    });

    it('không khớp hay lỗi tải thì nói ra', async () => {
        input.focus();
        type('zzz');
        await found('Không có mã hay công ty nào khớp.');
        expect(rows()).toEqual([]);
        expect(input.form!.querySelector('[role="status"]')!.textContent).toBe(
            'Không có mã hay công ty nào khớp.',
        );
        vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
        type('zz');
        await vi.waitFor(() =>
            expect(box.querySelector('p')!.textContent).toBe('Không tải được dữ liệu.'),
        );
        expect(rows()).toEqual([]);
    });

    it('trả lời về sau khi đã rời ô thì không bật khung lên', async () => {
        input.focus();
        type('fpt');
        enter();
        input.blur();
        await new Promise((ok) => setTimeout(ok, 20));
        expect(box.hidden).toBe(true);
        expect(opened).toEqual([]);
    });

    it('phím / không kéo con trỏ ra khỏi hộp thoại của biểu đồ', () => {
        document.body.insertAdjacentHTML('beforeend', '<div role="dialog" aria-modal="true">');
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
        expect(document.activeElement).not.toBe(input);
    });

    it('Esc xoá chữ trước, rồi mới rời ô; phím / đưa con trỏ vào', async () => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
        expect(document.activeElement).toBe(input);
        type('fpt');
        await shown();
        key('Escape');
        expect(input.value).toBe('');
        expect(document.activeElement).toBe(input);
        key('Escape');
        expect(document.activeElement).not.toBe(input);
    });
});
