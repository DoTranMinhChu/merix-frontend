// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TerminalProps } from '../../terminal/components/Terminal';

// Trang ở trình duyệt; biểu đồ và bảng "của tôi" là bản giả, chỉ ghi ai gọi gì theo thứ tự.
const calls = vi.hoisted(() => [] as unknown[][]);
const fake = vi.hoisted(() => ({
    props: null as unknown,
    mountFails: false,
    mineFails: false,
    mine: null as unknown,
}));
vi.mock('../../terminal/mount', () => ({
    mountTerminal(_el: HTMLElement, props: TerminalProps) {
        calls.push(['mount', props.symbol, props.transientIndicators]);
        if (fake.mountFails) throw new Error('no chart');
        fake.props = props;
        return {
            setSymbol: (symbol: string) => calls.push(['symbol', symbol]),
            setIndicators: (ids: unknown) => calls.push(['indicators', ids]),
            dispose() {},
        };
    },
}));
vi.mock('./mine', () => ({
    mountMine: async (el: HTMLElement, options: unknown) => {
        if (fake.mineFails) throw new Error('no panel');
        fake.mine = options;
        el.append('panel');
        return panel;
    },
}));
const panel = vi.hoisted(() => ({
    setContext: (context: unknown) => calls.push(['context', context]),
    useOwnContext: () => calls.push(['own']),
    take: (target: unknown) => calls.push(['take', target]),
    open: (link: string) => calls.push(['open', link]),
}));

const account = vi.hoisted(() => ({ waiting: false, news: [] as unknown[] }));
vi.mock('../../account/boot', () => ({
    // Như `begin()`: việc dọn tuỳ vào trang có biểu đồ hay không, lúc được gọi.
    waitForAccount: async () => {
        account.waiting = document.getElementById('terminal-root') !== null;
    },
    takeEarlyEvents: () => {
        account.waiting = false;
        return [{ type: 'conflict', keys: [] }];
    },
    keepNews: (event: unknown) => account.news.push(event),
}));

let wide = true;
let widened: () => void = () => {};
/** Phần tài khoản đã biết có biểu đồ ngay khi mã của trang chạy, trước khi biểu đồ được tải. */
let atStart = false;
const rows = (...symbols: string[]) =>
    symbols.map((s) => `<tr data-s="${s}"><th><a href="/asset/${s}">${s}</a></th></tr>`).join('');
async function open(now: string, hash = '', state: unknown = null) {
    document.body.innerHTML = `
        <div class="screen-page" data-now="${now}">
            <aside class="screen-list"><button data-list="closed"></button>
                <a href="?c=kl" data-c="kl">kl</a><a href="?c=rsi30" data-c="rsi30">rsi</a>
                <a href="?c=mine" data-c="mine">mine</a></aside>
            <form class="screen-bar"><select><option value="kl"><option value="rsi30">
                <option value="mine"></select><button type="button" data-list="open"></button></form>
            <div id="screen-pane" class="screen-found">
                <div data-set="kl" data-indicators="volume volumeMa"><table>${rows('AAA', 'BBB', 'CCC')}</table></div>
                <div data-set="rsi30" data-indicators="rsi" hidden><table>${rows('BBB', 'DDD')}</table></div>
                <div data-set="mine" data-locale="vi" data-failed="x" hidden></div>
            </div>
            <a data-open="Mở trang {symbol}"></a>
            <div class="screen-chart"><div class="screen-terminal"></div><p hidden></p></div>
        </div>`;
    history.replaceState(state, '', `/scan?c=${now}${hash}`);
    vi.resetModules();
    await import('./scanPage');
    atStart = account.waiting;
    await settle();
}
const settle = async () => {
    await vi.advanceTimersByTimeAsync(1000);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(1000);
};
const current = () =>
    document.querySelector('[data-set]:not([hidden]) tr[aria-current]')?.getAttribute('data-s');
const click = (selector: string) =>
    document
        .querySelector(selector)!
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
const press = (key: string) =>
    document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );

/** Trang của ca trước không được nghe phím của ca sau. */
const heard: [string, EventListener][] = [];
beforeEach(() => {
    vi.useFakeTimers();
    const listen = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation(((
        type: string,
        run: EventListener,
    ) => {
        heard.push([type, run]);
        listen(type, run);
    }) as typeof document.addEventListener);
    vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run, 10));
    vi.stubGlobal('matchMedia', () => ({
        get matches() {
            return wide;
        },
        addEventListener: (_: string, run: () => void) => (widened = run),
    }));
    calls.length = 0;
    account.waiting = false;
    account.news.length = 0;
    fake.mountFails = false;
    fake.mineFails = false;
    wide = true;
});
afterEach(() => {
    for (const [type, run] of heard.splice(0)) document.removeEventListener(type, run);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('the first row is on the chart with the indicators of the condition', async () => {
    await open('kl');
    expect(calls).toEqual([['mount', 'AAA', [{ defId: 'volume' }, { defId: 'volumeMa' }]]]);
    expect(current()).toBe('AAA');
    click('[data-s=CCC]');
    await settle();
    expect(calls.at(-1)).toEqual(['symbol', 'CCC']);
    expect(document.querySelector('[data-open]')!.textContent).toBe('Mở trang CCC');
});

it('the account knows of the chart from the start, and is let go when there is none', async () => {
    await open('kl');
    expect(atStart).toBe(true);
    fake.mountFails = true;
    await open('kl');
    expect([atStart, account.waiting, account.news.length]).toEqual([true, false, 1]);
    expect(document.getElementById('terminal-root')).toBeNull();
    fake.mountFails = false;
    wide = false;
    await open('kl');
    expect([atStart, account.waiting]).toEqual([false, false]);
    wide = true;
    widened();
    await settle();
    expect(account.waiting).toBe(true);
});

it('running through the rows with the arrow keys loads only the one it stops at', async () => {
    await open('kl');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    await settle();
    expect(calls.slice(1)).toEqual([['symbol', 'CCC']]);
    press('ArrowUp');
    expect(current()).toBe('BBB');
});

it('the arrow keys of a menu outside the chart are left to the menu', async () => {
    await open('kl');
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.innerHTML = '<button></button>';
    document.body.append(menu);
    const event = new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true,
        cancelable: true,
    });
    menu.querySelector('button')!.dispatchEvent(event);
    expect([event.defaultPrevented, current()]).toEqual([false, 'AAA']);
    press('ArrowDown');
    expect(current()).toBe('BBB');
});

it('the focus goes with the arrow keys, so Enter stays on the marked row', async () => {
    await open('kl');
    const link = document.querySelector<HTMLElement>('[data-s=AAA] a')!;
    link.focus();
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement!.textContent).toBe('BBB');
    (document.activeElement as HTMLElement).click();
    expect(current()).toBe('BBB');
});

it('another condition changes the table, the address and the indicators, and keeps the symbol it can', async () => {
    await open('kl');
    click('[data-s=BBB]');
    click('[data-c=rsi30]');
    await settle();
    expect(location.search).toBe('?c=rsi30');
    expect(current()).toBe('BBB');
    expect(calls).toContainEqual(['indicators', [{ defId: 'rsi' }]]);
    expect(document.querySelector('[data-set=kl]')!.hasAttribute('hidden')).toBe(true);
    // Mã đổi từ chính biểu đồ: đánh dấu dòng, không gọi biểu đồ lần nữa.
    calls.length = 0;
    (fake.props as TerminalProps).onSymbol!('DDD');
    await settle();
    expect([current(), calls]).toEqual(['DDD', []]);
});

it('on a narrow screen a tap anywhere in a row follows its link, and there is no chart', async () => {
    wide = false;
    await open('kl');
    expect(calls).toEqual([]);
    const follow = vi.fn((event: Event) => event.preventDefault());
    document.querySelector('[data-s=CCC] a')!.addEventListener('click', follow);
    click('[data-s=CCC] th');
    expect(follow).toHaveBeenCalledOnce();
    click('[data-s=CCC] a');
    expect(follow).toHaveBeenCalledTimes(2);
});

it('a link with an indicator opens my own condition with it', async () => {
    await open('kl', '#scan=41');
    expect(location.search + location.hash).toBe('?c=mine#scan=41');
    expect(calls).toContainEqual(['open', '41']);
});

it('my own condition opens whatever else the address ends in', async () => {
    await open('mine', '#main-content');
    expect(document.querySelector('[data-set=mine]')!.textContent).toBe('panel');
    expect(document.querySelector('[data-set=mine]')!.hasAttribute('hidden')).toBe(false);
});

it('a panel that loads at the second try does not stand under the old error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.mineFails = true;
    await open('mine');
    const set = document.querySelector('[data-set=mine]')!;
    expect(set.textContent).toBe('x');
    fake.mineFails = false;
    click('[data-c=kl]');
    click('[data-c=mine]');
    await settle();
    expect(set.textContent).toBe('panel');
});

it('coming back to my own results finds the row and the place in the list', async () => {
    await open('mine', '', { scan: { symbol: 'FPT', top: 90 } });
    const pane = document.querySelector('#screen-pane')!;
    document.querySelector('[data-set=mine]')!.innerHTML = `<table>${rows('VCB', 'FPT')}</table>`;
    const { onListed } = fake.mine as { onListed(): void };
    onListed();
    expect([current(), pane.scrollTop]).toEqual(['FPT', 90]);
    // Danh sách lọc lại sau đó thì không nhảy nữa.
    pane.scrollTop = 0;
    onListed();
    expect(pane.scrollTop).toBe(0);
});

it('a window made wide lets go of the store of the page before the chart makes its own', async () => {
    wide = false;
    await open('mine');
    expect(calls).toContainEqual(['own']);
    calls.length = 0;
    wide = true;
    widened();
    await settle();
    expect(calls.map(([name, value]) => [name, name === 'context' ? value : 0])).toEqual([
        ['context', null],
        ['mount', 0],
    ]);
});

it('a chart that does not load says so and leaves the tables', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.mountFails = true;
    await open('mine');
    expect(document.querySelector('.screen-chart p')!.hasAttribute('hidden')).toBe(false);
    expect(calls.at(-1)).toEqual(['own']);
});
