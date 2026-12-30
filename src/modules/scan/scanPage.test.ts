// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TerminalProps } from '../../terminal/components/Terminal';

// Trang ở trình duyệt; biểu đồ và bảng "của tôi" là bản giả, chỉ ghi ai gọi gì theo thứ tự.
const calls = vi.hoisted(() => [] as unknown[][]);
const fake = vi.hoisted(() => ({ props: null as unknown, mountFails: false, own: false }));
vi.mock('../../terminal/mount', () => ({
    mountTerminal(_el: HTMLElement, props: TerminalProps) {
        calls.push(['mount', props.symbol, props.transientIndicators]);
        if (fake.mountFails) throw new Error('no chart');
        fake.props = props;
        return {
            setSymbol: (symbol: string) => calls.push(['symbol', symbol]),
            setIndicators: (ids: unknown) => calls.push(['indicators', ids]),
            destroy() {},
        };
    },
}));
vi.mock('./mine', () => ({
    mountMine: async () => ({
        setContext: (context: unknown) => calls.push(['context', context]),
        useOwnContext: () => calls.push(['own']),
        take: (target: unknown) => calls.push(['take', target]),
        open: (link: string) => calls.push(['open', link]),
    }),
}));

let wide = true;
let widened: () => void = () => {};
const rows = (...symbols: string[]) =>
    symbols.map((s) => `<tr data-s="${s}"><th><a href="/asset/${s}">${s}</a></th></tr>`).join('');
async function open(now: string, hash = '') {
    document.body.innerHTML = `
        <div class="screen-page" data-now="${now}">
            <aside class="screen-list"><button data-list="closed"></button>
                <a href="?c=kl" data-c="kl">kl</a><a href="?c=rsi30" data-c="rsi30">rsi</a>
                <a href="?c=mine" data-c="mine">mine</a></aside>
            <form class="screen-bar"><select><option value="kl"><option value="rsi30">
                <option value="mine"></select><button type="button" data-list="open"></button></form>
            <div id="screen-pane">
                <div data-set="kl" data-indicators="volume volumeMa"><table>${rows('AAA', 'BBB', 'CCC')}</table></div>
                <div data-set="rsi30" data-indicators="rsi" hidden><table>${rows('BBB', 'DDD')}</table></div>
                <div data-set="mine" data-locale="vi" data-failed="x" hidden></div>
            </div>
            <a data-open="Mở trang {symbol}"></a>
            <div class="screen-chart"><div class="screen-terminal"></div><p hidden></p></div>
        </div>`;
    history.replaceState(null, '', `/scan?c=${now}${hash}`);
    vi.resetModules();
    await import('./scanPage');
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
    fake.mountFails = false;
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
    expect(calls).toEqual([['mount', 'AAA', ['volume', 'volumeMa']]]);
    expect(current()).toBe('AAA');
    click('[data-s=CCC]');
    await settle();
    expect(calls.at(-1)).toEqual(['symbol', 'CCC']);
    expect(document.querySelector('[data-open]')!.textContent).toBe('Mở trang CCC');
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

it('another condition changes the table, the address and the indicators, and keeps the symbol it can', async () => {
    await open('kl');
    click('[data-s=BBB]');
    click('[data-c=rsi30]');
    await settle();
    expect(location.search).toBe('?c=rsi30');
    expect(current()).toBe('BBB');
    expect(calls).toContainEqual(['indicators', ['rsi']]);
    expect(document.querySelector('[data-set=kl]')!.hasAttribute('hidden')).toBe(true);
    // Mã đổi từ chính biểu đồ: đánh dấu dòng, không gọi biểu đồ lần nữa.
    calls.length = 0;
    (fake.props as TerminalProps).onSymbol!('DDD');
    await settle();
    expect([current(), calls]).toEqual(['DDD', []]);
});

it('on a narrow screen a row is a plain link and there is no chart', async () => {
    wide = false;
    await open('kl');
    expect(calls).toEqual([]);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    document.querySelector('[data-s=CCC] a')!.addEventListener('click', (e) => {
        queueMicrotask(() => e.preventDefault());
    });
    document.querySelector('[data-s=CCC] th')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
});

it('a link with an indicator opens my own condition with it', async () => {
    await open('kl', '#scan=41');
    expect(location.search + location.hash).toBe('?c=mine#scan=41');
    expect(calls).toContainEqual(['open', '41']);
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
