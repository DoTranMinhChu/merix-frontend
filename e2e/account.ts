import {
    expect,
    test as base,
    type BrowserContext,
    type BrowserContextOptions,
    type Page,
} from '@playwright/test';
import { accountTranslations } from '../src/account/i18n';
import type { ServerList, SyncSnapshot } from '../src/account/plan';
import type { DocKind } from '../src/account/units';
import { usePageTranslations } from '../src/core/i18n/page';
import type { OwnIndicator } from '../src/library/types';
import { terminalT } from '../src/terminal/i18n';
import '../src/terminal/i18n/vi-panels';
import type { AlertView } from '../src/tools/types';
import { showWatchlist } from './chart';

// Helper của các spec tài khoản. Mỗi test tự tạo tài khoản của nó; máy chủ phải chạy với
// `DEV_MAIL_INBOX=1` (đọc thư) và `AUTH_RATE_LIMITS=off`. Dữ liệu của tài khoản đọc thẳng từ backend
// bằng một phiên riêng, nên biết được cái gì đã tới tài khoản nào bất kể trình duyệt đang là ai.

export const t = usePageTranslations('vi');
/** Chữ của các phần tài khoản nạp chậm. */
export const at = accountTranslations('vi');
export const tt = terminalT('vi');
export const BACKEND = new URL(process.env.BACKEND_URL ?? 'http://127.0.0.1:8080');
// Các spec này đăng ký tài khoản thật: một `BACKEND_URL` còn sót trong shell không được đưa chúng đi xa.
if (!['127.0.0.1', 'localhost', '[::1]'].includes(BACKEND.hostname))
    throw new Error(`the account specs only run against a local backend, not ${BACKEND.host}`);
const API = `${BACKEND.origin}/api/v1`;
/** Đợt đẩy đầu sau một lần sửa mất 1,5 giây; máy bận thì lâu hơn. */
export const SYNCED = { timeout: 15_000 };

export interface TestAccount {
    email: string;
    handle: string;
    displayName: string;
    password: string;
    /** Phiên riêng của test, không phải của trình duyệt. */
    token?: string;
}

const made: TestAccount[] = [];

/** Địa chỉ và tên chưa ai dùng; `forgetAccounts` dọn dữ liệu của nó. */
export function uniqueAccount(): TestAccount {
    const id = Date.now() + made.length;
    const acc = {
        email: `e2e-${id}@merix.local`,
        handle: `e2e${id.toString(36)}`,
        displayName: `Khách ${id}`,
        password: `Mật khẩu ${id}`,
    };
    made.push(acc);
    return acc;
}

/** Gọi backend; lỗi chỉ nêu mã, không nêu thân hay token. */
export async function call<T>(
    method: string,
    path: string,
    body?: unknown,
    token?: string,
): Promise<T> {
    const res = await fetch(`${API}/${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token && { Authorization: `Bearer ${token}` }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = (await res.json().catch(() => null)) as (T & { code?: string }) | null;
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data?.code ?? ''}`);
    return data as T;
}

type MailPath = '/account/verify' | '/account/reset';

/** Thư đã gửi tới `email`, mới nhất trước. Có token: đừng đưa vào `expect`, câu báo lỗi sẽ in nó ra. */
const mails = async (email: string) =>
    (
        await call<{ items: { bodyText: string; createdAt: string }[] }>(
            'GET',
            `dev/outbox?to=${encodeURIComponent(email)}`,
        )
    ).items;

/** Lúc tạo thư mới nhất. Không đếm thư: thư gửi lại thay thư trước nếu thư đó còn trong hàng đợi. */
export const lastMailAt = async (email: string): Promise<string | undefined> =>
    (await mails(email))[0]?.createdAt;

/** Đường dẫn trong thư mới nhất, bỏ origin: test mở nó trên server của test. */
async function latestMailLink(email: string, path: MailPath): Promise<string> {
    const pattern = new RegExp(`${path}\\?token=[0-9a-f]{64}`);
    let link: string | undefined;
    const find = async () => {
        link = (await mails(email)).map((mail) => pattern.exec(mail.bodyText)?.[0]).find(Boolean);
        return link !== undefined;
    };
    await expect.poll(find, { message: `mail with ${path}`, timeout: 10_000 }).toBe(true);
    return link!;
}

/**
 * Mở liên kết trong thư, rồi chờ token rời thanh địa chỉ. Token không được vào log, trace hay câu báo
 * lỗi: `page.goto` và `toHaveURL` in cả địa chỉ, nên trang tự chuyển và ở đây chỉ so đúng/sai.
 */
export async function openMailLink(page: Page, email: string, path: MailPath): Promise<void> {
    const { trace = 'off' } = test.info().project.use;
    if ((typeof trace === 'string' ? trace : trace.mode) !== 'off')
        throw new Error('a trace would keep the token of the mail link: run without --trace');
    const link = await latestMailLink(email, path);
    await page.evaluate((to) => void setTimeout(() => location.assign(to)), link);
    const opened = () => {
        const { pathname, search } = new URL(page.url());
        return pathname === path && search === '';
    };
    await expect.poll(opened, { message: `${path} without its token`, ...SYNCED }).toBe(true);
}

/** Tài khoản đã xác minh, tạo thẳng qua backend cho các test không nói về đăng ký. */
export async function newAccount(): Promise<TestAccount> {
    const acc = uniqueAccount();
    const { email, handle, displayName, password } = acc;
    await call('POST', 'auth/signup', { email, handle, displayName, password, locale: 'vi' });
    const link = await latestMailLink(email, '/account/verify');
    const token = link.split('token=')[1];
    const pair = await call<{ accessToken: string }>('POST', 'auth/verify-email', {
        token,
        password,
    });
    acc.token = pair.accessToken;
    return acc;
}

export async function me<T>(
    acc: TestAccount,
    method: string,
    path: string,
    body?: unknown,
): Promise<T> {
    const { email, password } = acc;
    acc.token ??= (
        await call<{ accessToken: string }>('POST', 'auth/login', { email, password })
    ).accessToken;
    return call<T>(method, `me${path}`, body, acc.token);
}

export const snapshot = (acc: TestAccount) => me<SyncSnapshot>(acc, 'GET', '/sync');
export const profile = (acc: TestAccount) =>
    me<{ id: number; displayName: string }>(acc, 'GET', '');

/** Các mã trong danh mục mặc định của tài khoản trên máy chủ. */
export const serverSymbols = async (acc: TestAccount): Promise<string[]> =>
    (await snapshot(acc)).watchlists.find((l) => l.id === 'default')?.symbols ?? [];

/** Thân tài liệu trên máy chủ; null khi tài khoản không có. */
export async function serverDoc<T = Record<string, unknown>>(
    acc: TestAccount,
    kind: DocKind,
    key = 'default',
): Promise<T | null> {
    const { documents } = await snapshot(acc);
    if (!documents.some((d) => d.kind === kind && d.key === key)) return null;
    return (await me<{ body: T }>(acc, 'GET', `/documents/${kind}/${key}`)).body;
}

/** Ghi như một máy khác của người này: theo phiên bản đang có trên máy chủ. */
export async function putServerDoc(
    acc: TestAccount,
    kind: DocKind,
    body: unknown,
    key = 'default',
): Promise<void> {
    const { documents } = await snapshot(acc);
    const version = documents.find((d) => d.kind === kind && d.key === key)?.version ?? 0;
    await me(acc, 'PUT', `/documents/${kind}/${key}`, { body, version });
}

export async function putServerSymbols(acc: TestAccount, symbols: string[]): Promise<void> {
    const { watchlists } = await snapshot(acc);
    const { name = '', version = 0 } = watchlists.find((l) => l.id === 'default') ?? {};
    const list: Omit<ServerList, 'id' | 'updatedAt'> = {
        name,
        position: 0,
        sort: null,
        symbols,
        version,
    };
    await me(acc, 'PUT', '/watchlists/default', list);
}

/** Xoá dữ liệu các tài khoản của spec. Bản thân tài khoản thì không có API nào xoá. */
export async function forgetAccounts(): Promise<void> {
    for (const acc of made.splice(0)) {
        try {
            // Token của lúc đăng ký có thể đã quá hạn 15 phút.
            acc.token = undefined;
            // Trước hết là cảnh báo: để lại thì vòng xét của máy chủ còn chạy công thức của nó mỗi phiên.
            for (const { alertId } of await me<AlertView[]>(acc, 'GET', '/alerts'))
                await me(acc, 'DELETE', `/alerts/${alertId}`);
            const own = await me<OwnIndicator[]>(acc, 'GET', '/indicators');
            for (const { card, state } of own)
                if (state === 'LISTED')
                    await me(acc, 'PATCH', `/indicators/${card.indicatorId}`, { listed: false });
            const { watchlists, documents } = await snapshot(acc);
            for (const { kind, key, version } of documents)
                await me(acc, 'DELETE', `/documents/${kind}/${key}?version=${version}`);
            for (const { id, version } of watchlists)
                if (id !== 'default')
                    await me(acc, 'DELETE', `/watchlists/${id}?version=${version}`);
            await putServerSymbols(acc, []);
        } catch (error) {
            // Tài khoản chưa xác minh không đăng nhập được, và cũng không có dữ liệu.
            const { message } = error as Error;
            if (!message.includes('EMAIL_NOT_VERIFIED'))
                console.warn(`data of ${acc.email} left behind: ${message}`);
        }
    }
}

type Device = (options?: BrowserContextOptions) => Promise<Page>;

/** `device()` mở một trình duyệt trống khác (kho và cookie riêng). */
export const test = base.extend<{ market: void; device: Device }>({
    // Lần đọc giá đầu trên máy bận có thể quá hạn 3 giây của trang, và ô biểu đồ khi ấy đứng yên.
    market: [
        async ({ request }, use) => {
            const bars = () => request.get('/api/market?kind=bars&symbol=FPT&limit=500');
            await expect.poll(async () => (await bars()).ok(), { timeout: 30_000 }).toBe(true);
            await use();
        },
        // Hạn riêng: lần chờ này không ăn vào thời gian của test.
        { auto: true, timeout: 40_000 },
    ],
    device: async ({ browser }, use) => {
        const open: BrowserContext[] = [];
        await use(async (options) => {
            const context = await browser.newContext(options);
            open.push(context);
            return context.newPage();
        });
        await Promise.all(open.map((context) => context.close()));
    },
});

export const field = (page: Page, label: string) =>
    page.locator('main').getByLabel(label, { exact: true });
export const button = (page: Page, name: string) =>
    page.locator('main').getByRole('button', { name, exact: true });

export async function fillSignIn(page: Page, email: string, password: string): Promise<void> {
    await field(page, t('auth.email')).fill(email);
    await field(page, t('auth.password')).fill(password);
    await button(page, t('auth.signIn')).click();
}

/** Đăng nhập bằng form; xong thì ở `/account` với tên của người đó trên thanh trên. */
export async function signIn(page: Page, acc: TestAccount): Promise<void> {
    await page.goto('/account/sign-in');
    await fillSignIn(page, acc.email, acc.password);
    await expect(page).toHaveURL(/\/account$/);
    await expect(accountBox(page)).toHaveAccessibleName(t('account.menu', acc.handle));
}

/**
 * Mở trang và chờ lượt kéo của chính nó. Dấu `merix.sync` không nói được điều này: trang trước đã ghi
 * nó, và câu trả lời tới muộn của trang trước cũng không được tính.
 */
export async function openPulled(page: Page, path: string): Promise<void> {
    const [pulled] = await Promise.all([
        page.waitForResponse(
            (r) => r.url().endsWith('/api/account/sync') && page.url().endsWith(path),
        ),
        page.goto(path),
    ]);
    expect(pulled.status()).toBe(200);
}

/** Ô tài khoản đang hiện: ở thanh đầu trang trên máy tính, ở thanh dưới trên điện thoại. */
export const accountBox = (page: Page) =>
    page.locator('header.top .account:visible, .tabbar a[rel="nofollow"]:visible');

/** Bấm "Đăng xuất" của trang `/account` đang mở; không chờ kết quả. */
export async function pressSignOut(page: Page): Promise<void> {
    // Bấm trước khi script của form tới thì form gửi thẳng: chờ lượt đồng bộ đầu hiện trạng thái.
    await expect(page.locator('[data-sync-status]')).not.toHaveText('');
    await button(page, t('account.signOut')).click();
}

/** Đăng xuất khi không còn gì chờ gửi: về trang chủ. */
export async function signOut(page: Page): Promise<void> {
    await page.goto('/account');
    await pressSignOut(page);
    await expect(page).toHaveURL(/\/$/);
    await expect(accountBox(page)).toHaveText(t('auth.signIn'));
}

export const stored = (page: Page, key: string) =>
    page.evaluate((k) => localStorage.getItem(k), key);

/** Mọi khoá và giá trị trong kho, thành một chuỗi: để tìm dấu vết của người khác. */
export const wholeStorage = (page: Page) => page.evaluate(() => JSON.stringify(localStorage));

/** Số hình của mã trong kho của trình duyệt. */
export const localDrawings = async (page: Page, symbol = 'FPT'): Promise<number> =>
    JSON.parse((await stored(page, `merix.drawings.${symbol}`)) ?? '{"drawings":[]}').drawings
        .length;

export const serverDrawings = async (acc: TestAccount, symbol = 'FPT'): Promise<number> =>
    (await serverDoc<{ drawings: unknown[] }>(acc, 'drawings', symbol))?.drawings.length ?? 0;

/** Mở biểu đồ và chờ vẽ được (thanh công cụ vẽ hết khoá). */
export async function openChart(page: Page, path = '/asset/FPT'): Promise<void> {
    await page.goto(path);
    await chartReady(page);
}

export async function chartReady(page: Page): Promise<void> {
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1, {
        timeout: 15_000,
    });
    await expect(page.locator('.drawing-rail button.tool').first()).toBeEnabled();
}

/** Vẽ một đường ngang (Alt+H, bấm một điểm). Không chờ nó được ghi. */
export async function pressHorizontal(page: Page, fy = 0.5): Promise<void> {
    await page.locator('[data-slot="0"] .chart-host').focus();
    await page.keyboard.press('Alt+H');
    const box = (await page.locator('[data-slot="0"] .chart-host').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * fy);
}

/** Vẽ một đường ngang và chờ nó vào kho của trình duyệt. */
export async function drawHorizontal(page: Page, fy = 0.5): Promise<void> {
    const before = await localDrawings(page);
    await pressHorizontal(page, fy);
    await expect.poll(() => localDrawings(page)).toBe(before + 1);
}

type Range = '1M' | '3M' | '1Y';
export const rangeButton = (page: Page, range: Range) =>
    page
        .locator('.range-bar')
        .getByRole('button', { name: t(`chart.range.${range}`), exact: true });

/** Chọn mốc thời gian của ô; mốc nằm trong bố cục (`merix.workspace`). */
export const pickRange = (page: Page, range: Range) => rangeButton(page, range).click();

export const rangeOf = (workspace: unknown): unknown =>
    (workspace as { slots?: { range?: unknown }[] } | null)?.slots?.[0]?.range;

const watchRows = (page: Page) => page.locator('.watchlist-row .ticker');

/** Mở danh mục ở thanh bên, và nó có đúng các mã này. */
export async function expectWatched(page: Page, symbols: string[]): Promise<void> {
    await showWatchlist(page);
    await expect(watchRows(page)).toHaveText(symbols);
}

/** Thêm mã vào danh mục từ bảng bên của terminal. */
export async function addToWatchlist(page: Page, symbol: string): Promise<void> {
    await showWatchlist(page);
    await page
        .locator('.watchlist')
        .getByRole('button', { name: tt('watchlist.add') })
        .click();
    const input = page.locator('.watchlist-picker').getByRole('combobox');
    await input.fill(symbol);
    await expect(page.locator('.watchlist-picker [role="option"]').first()).toContainText(symbol);
    await input.press('Enter');
    await expect(watchRows(page).filter({ hasText: symbol })).toHaveCount(1);
}

export const notices = (page: Page) => page.locator('.terminal-notices p');
export const reloadNotice = (page: Page) =>
    notices(page).getByRole('button', { name: tt('notice.reload') });

/** Cùng lời báo đó trên trang không có biểu đồ. */
export const pageReload = (page: Page) =>
    page.getByRole('alert').getByRole('button', { name: at('reload') });

/**
 * Thẻ ẩn hay hiện. Trình duyệt không giao diện coi mọi thẻ là đang hiện, nên trạng thái phải giả;
 * phần phản ứng với nó thì chạy thật.
 */
export const setHidden = (page: Page, hidden: boolean) =>
    page.evaluate((value) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => (value ? 'hidden' : 'visible'),
        });
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    }, hidden);

/** Bỏ phiên của trình duyệt như khi nó hết hạn: không ai bấm "Đăng xuất". */
export const expireSession = async (context: BrowserContext): Promise<void> => {
    await context.clearCookies({ name: 'merix_at' });
    await context.clearCookies({ name: 'merix_rt' });
    await context.clearCookies({ name: 'merix_me' });
};
