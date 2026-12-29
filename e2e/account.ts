import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { accountTranslations } from '../src/account/i18n';
import type { ServerList, SyncSnapshot } from '../src/account/plan';
import type { DocKind } from '../src/account/units';
import { usePageTranslations } from '../src/core/i18n/page';
import { terminalT } from '../src/terminal/i18n';

// Helper của các spec tài khoản. Mỗi test tự tạo tài khoản của nó; máy chủ phải chạy với
// `DEV_MAIL_INBOX=1` (đọc thư) và `AUTH_RATE_LIMITS=off`. Dữ liệu của tài khoản đọc thẳng từ backend
// bằng một phiên riêng, nên biết được cái gì đã tới tài khoản nào bất kể trình duyệt đang là ai.

export const t = usePageTranslations('vi');
/** Chữ của các phần tài khoản nạp chậm. */
export const at = accountTranslations('vi');
export const tt = terminalT('vi');
const API = `${process.env.BACKEND_URL ?? 'http://127.0.0.1:8080'}/api/v1`;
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
async function call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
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

/** Đường dẫn trong thư mới nhất gửi tới `email`, bỏ origin: test mở nó trên server của test. */
export async function latestMailLink(
    email: string,
    path: '/account/verify' | '/account/reset',
): Promise<string> {
    const pattern = new RegExp(`${path}\\?token=[0-9a-f]{64}`);
    let link: string | undefined;
    const find = async () => {
        const { items } = await call<{ items: { bodyText: string }[] }>(
            'GET',
            `dev/outbox?to=${encodeURIComponent(email)}`,
        );
        link = items.map((mail) => pattern.exec(mail.bodyText)?.[0]).find(Boolean);
        return link !== undefined;
    };
    await expect.poll(find, { message: `mail with ${path}`, timeout: 10_000 }).toBe(true);
    return link!;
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

async function me<T>(acc: TestAccount, method: string, path: string, body?: unknown): Promise<T> {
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
            const { watchlists, documents } = await snapshot(acc);
            for (const { kind, key, version } of documents)
                await me(acc, 'DELETE', `/documents/${kind}/${key}?version=${version}`);
            for (const { id, version } of watchlists)
                if (id !== 'default')
                    await me(acc, 'DELETE', `/watchlists/${id}?version=${version}`);
            await putServerSymbols(acc, []);
        } catch {
            // Tài khoản chưa xác minh không đăng nhập được, và cũng không có dữ liệu.
        }
    }
}

/** `device()` mở một trình duyệt trống khác (kho và cookie riêng). */
export const test = base.extend<{ market: void; device: () => Promise<Page> }>({
    // Lần đọc giá đầu trên máy bận có thể quá hạn 3 giây của trang, và ô biểu đồ khi ấy đứng yên.
    market: [
        async ({ request }, use) => {
            const bars = () => request.get('/api/market?kind=bars&symbol=FPT&limit=500');
            await expect.poll(async () => (await bars()).ok(), { timeout: 30_000 }).toBe(true);
            await use();
        },
        { auto: true },
    ],
    device: async ({ browser }, use) => {
        const open: BrowserContext[] = [];
        await use(async () => {
            const context = await browser.newContext();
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

export const accountBox = (page: Page) => page.locator('header.top .account');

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
export async function openChart(page: Page, path = '/chart/FPT'): Promise<void> {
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

/** Chọn mốc thời gian của ô; mốc nằm trong bố cục (`merix.workspace`). */
export const pickRange = (page: Page, range: '1M' | '3M' | '1Y') =>
    page
        .locator('.range-bar')
        .getByRole('button', { name: t(`chart.range.${range}`), exact: true })
        .click();

export const rangeOf = (workspace: unknown): unknown =>
    (workspace as { slots?: { range?: unknown }[] } | null)?.slots?.[0]?.range;

export const watchRows = (page: Page) => page.locator('.watchlist-row .ticker');

/** Thêm mã vào danh mục từ bảng bên của terminal. */
export async function addToWatchlist(page: Page, symbol: string): Promise<void> {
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
