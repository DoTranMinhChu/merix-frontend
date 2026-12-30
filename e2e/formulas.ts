import { expect, type Page } from '@playwright/test';
import type { CasePage, CaseView, DecisionInput } from '../src/community/types';
import type { Published, Visibility } from '../src/library/types';
import { editorT } from '../src/terminal/i18n/editor';
import { call, me, newAccount, tt, type TestAccount } from './account';
import { cell, visibleCsv } from './chart';

// Helper chung của các spec có công thức của người dùng: trình soạn, bản nháp, thư viện.

/** Chữ của trình soạn (nạp chậm trên trang). */
export const et = editorT('vi');

let made = 0;
/** Mã định danh chưa ai dùng; tên hiện ra cũng lấy từ nó để tìm được trong thư viện. */
export const uniqueSlug = () => `e2e_${(Date.now() + made++).toString(36)}`;

/** Đường bằng giá đóng cửa cộng một số: đọc số là biết phiên bản và tham số nào đang chạy. */
export const offsetFormula = (extra: number, title = 'Line') =>
    `indicator("Offset", overlay = true)\n` +
    `input shift = float(2, title = "Shift")\n` +
    `plot(close + shift + ${extra}, title = "${title}")\n`;

/** Ghi nháp vào kho trước lượt tải đầu, cùng dạng với `src/terminal/indicators/drafts.ts`. */
export function draftItem(id: string, name: string, source: string): Record<string, string> {
    const now = new Date().toISOString();
    const links = { derivedFrom: null, published: null };
    const draft = { version: 1, id, name, source, params: {}, ...links };
    return {
        [`merix.customIndicators.${id}`]: JSON.stringify({
            ...draft,
            createdAt: now,
            updatedAt: now,
        }),
    };
}

/** Dòng chú giải theo tên hiện ra, kể cả tên có ký tự lạ. */
export const legendRow = (page: Page, name: string) =>
    cell(page)
        .locator('.legend-row')
        .filter({ has: page.locator('.legend-name').getByText(name, { exact: true }) });

/** Dòng đó đã có số (không phải "—" hay câu đang tải). */
export const hasNumber = (page: Page, name: string, timeout = 15_000) =>
    expect(legendRow(page, name).locator('.legend-value').first()).toHaveText(/\d/, { timeout });

/** Giá trị cuối của chỉ báo trừ giá đóng cửa cùng nến, đọc từ CSV của ô. */
export async function lastOffset(page: Page): Promise<number> {
    const lines = await visibleCsv(page);
    const [head, last] = [lines[0]!.split(','), lines.at(-1)!.split(',')];
    const close = Number(last[head.indexOf('close')]);
    return Math.round((Number(last.at(-1)) - close) * 1000) / 1000;
}

export const editor = (page: Page) => page.locator('.formula-editor');
export const codeBox = (page: Page) => page.getByRole('textbox', { name: et('editor.code') });
export const problems = (page: Page) => editor(page).locator('.editor-problems li');
const press = (page: Page, name: string) =>
    editor(page).getByRole('button', { name, exact: true }).click();

/** Mở trình soạn từ menu "Thêm" của thanh trên. */
export async function openEditor(page: Page): Promise<void> {
    await page.locator('.top-bar').getByRole('button', { name: 'Thao tác khác' }).click();
    await page.getByRole('menuitem', { name: et('editor.title') }).click();
    await expect(codeBox(page)).toBeVisible();
}

/** Thay cả công thức và chờ kiểm xong, không lỗi. */
export async function write(page: Page, source: string): Promise<void> {
    await codeBox(page).fill(source);
    await expect(editor(page).getByText(et('editor.noErrors'))).toBeVisible({ timeout: 15_000 });
}

/** Lưu nháp mới dưới `name`. */
export async function saveAs(page: Page, name: string): Promise<void> {
    await press(page, et('editor.save'));
    const field = editor(page).getByRole('textbox', { name: et('editor.name') });
    await field.fill(name);
    await field.press('Enter');
    await expect(editor(page).getByText(et('editor.saved'))).toBeVisible();
}

export const addToChart = (page: Page) => press(page, et('editor.addToChart'));

export const publishPanel = (page: Page) => page.locator('.editor-publish');

/** Nút chọn ai đọc được công thức, trong form đăng. */
export const levelChoice = (page: Page, level: Visibility) =>
    publishPanel(page).getByRole('radio', {
        name: level === 'OPEN' ? et('library.open') : tt('indicator.user.hidden'),
        exact: true,
    });

/**
 * Mở form đăng và bấm "Đăng"; `slug` chỉ có ở lần đăng đầu. Không có `level`: lần đầu để mở, phiên
 * bản sau giữ mức form đã chọn. Không chờ kết quả.
 */
export async function sendPublish(
    page: Page,
    to: { version: string; slug?: string; name?: string; level?: Visibility },
): Promise<void> {
    const panel = publishPanel(page);
    if ((await panel.count()) === 0) await press(page, et('publish.open'));
    const send = panel.getByRole('button', { name: et('publish.send'), exact: true });
    await expect(send).toBeEnabled({ timeout: 15_000 });
    const fill = (label: string, value: string) =>
        panel.getByLabel(label, { exact: true }).fill(value);
    if (to.name !== undefined) await fill(et('publish.name'), to.name);
    if (to.slug !== undefined) await fill(et('publish.slug'), to.slug);
    await fill(et('publish.version'), to.version);
    const level = to.level ?? (to.slug === undefined ? null : 'OPEN');
    if (level) await levelChoice(page, level).check();
    await send.click();
}

/** Đăng bằng form rồi đóng form. */
export async function publish(
    page: Page,
    slug: string,
    version = '1.0.0',
    first: { name?: string } | null = {},
    level?: Visibility,
): Promise<void> {
    await sendPublish(page, { version, level, ...(first && { slug, ...first }) });
    const panel = publishPanel(page);
    await expect(panel.getByText(et('publish.done', { slug, version }))).toBeVisible({
        timeout: 20_000,
    });
    await panel.getByRole('button', { name: 'Đóng' }).click();
    await expect(panel).toHaveCount(0);
}

/** Đăng thẳng qua backend, cho các ca không nói về form đăng. `to`: phiên bản mới của bài đó. */
export const publishByApi = (
    acc: TestAccount,
    source: string,
    meta: { slug: string; name: string; visibility?: 'PROTECTED' },
    to?: { indicatorId: number; version: string },
    visibility: Visibility = 'OPEN',
): Promise<Published> => {
    const version = {
        version: to?.version ?? '1.0.0',
        notes: '',
        source,
        derivedFromVersionId: null,
        visibility,
    };
    return to
        ? me(acc, 'POST', `/indicators/${to.indicatorId}/versions`, version)
        : me(acc, 'POST', '/indicators', {
              ...version,
              ...meta,
              description: '',
              category: 'OTHER',
          });
};

/** Đăng một bản ẩn qua backend rồi đưa khỏi thư viện: trang và biểu đồ của nó vẫn dùng được. */
export async function publishHidden(
    acc: TestAccount,
    source: string,
    meta: { slug: string; name: string },
): Promise<Published> {
    const made = await publishByApi(acc, source, meta, undefined, 'PROTECTED');
    await me(acc, 'PATCH', `/indicators/${made.indicatorId}`, { listed: false });
    return made;
}

/** Gỡ hẳn một chỉ báo bằng quyết định `HIDE` của tài khoản quản trị. */
export async function hideByModerator(slug: string, name: string): Promise<void> {
    const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env;
    // Không bỏ qua: thiếu tài khoản quản trị thì việc gỡ chưa hề được thử.
    if (!email || !password) throw new Error('set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD');
    // Có báo cáo mới có vụ để quyết định.
    const report = { kind: 'INDICATOR', target: slug, rule: 'OTHER', note: 'e2e' };
    await me(await newAccount(), 'POST', '/community/reports', report);
    const { accessToken } = await call<{ accessToken: string }>('POST', 'auth/login', {
        email,
        password,
    });
    let found: CaseView | undefined;
    let before = '';
    do {
        const path = `moderation/queue?state=open${before && `&before=${before}`}`;
        const page = await call<CasePage>('GET', path, undefined, accessToken);
        found = page.cases.find(({ target }) => target.label === name);
        before = page.nextBefore ?? '';
    } while (!found && before);
    expect(found, name).toBeDefined();
    const decision: DecisionInput = {
        caseId: found!.caseId,
        action: 'HIDE',
        rule: 'OTHER',
        note: 'e2e',
        lastDecisionId: null,
    };
    await call('POST', 'moderation/decisions', decision, accessToken);
}

/** Lỗi của trang, lỗi CSP và mọi yêu cầu ra ngoài nơi phục vụ trang (trừ phông chữ của mọi trang). */
export function watch(page: Page) {
    const errors: string[] = [];
    const outside: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
    });
    page.on('request', (request) => {
        const url = new URL(request.url());
        const own = ['[::1]', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname);
        if (/^https?:$/.test(url.protocol) && !own) outside.push(request.url());
    });
    return { errors, outside };
}
