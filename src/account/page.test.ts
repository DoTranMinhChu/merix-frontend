// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePageTranslations } from '@core/i18n/page';
import { LOCAL_BACKUP_KEY, SYNC_EVENT, SYNC_META_KEY } from './announce';
import { keptKeyOf } from './keptAge';
import { backupFileName, syncStatusText } from './page';
import type { SyncStatus } from './sync';

const fake = vi.hoisted(() => ({
    ready: null as Promise<void> | null,
    status: null as object | null,
    download: vi.fn(),
}));
vi.mock('./boot', () => ({
    accountReady: () => fake.ready ?? Promise.resolve(),
    signedInUserId: () => 7,
}));
vi.mock('./sync', () => ({ status: () => fake.status }));
vi.mock('../terminal/watchlist/io', () => ({ download: fake.download }));

const vn = usePageTranslations('vi');
const en = usePageTranslations('en');
/** 14:05 theo giờ của máy chạy test, ở múi giờ nào cũng vậy. */
const AT = new Date(2026, 11, 29, 14, 5).toISOString();
const state = (s: Partial<SyncStatus>): SyncStatus => ({
    state: 'idle',
    dirty: 0,
    lastSyncAt: AT,
    ...s,
});

describe('syncStatusText', () => {
    it('says one plain sentence for each state', () => {
        expect(syncStatusText(state({}), vn)).toBe('Đã đồng bộ lúc 14:05.');
        expect(syncStatusText(state({}), en)).toBe('Synced at 14:05.');
        expect(syncStatusText(state({ state: 'pending', dirty: 3 }), vn)).toBe(
            'Còn 3 thay đổi chờ lưu lên tài khoản.',
        );
        expect(syncStatusText(state({ state: 'pending', dirty: 1 }), en)).toBe(
            '1 change waiting to be saved to your account.',
        );
        expect(syncStatusText(state({ state: 'offline', dirty: 2 }), vn)).toBe(
            'Chưa lưu được lên tài khoản. Sẽ thử lại.',
        );
        expect(syncStatusText(state({ state: 'signedOut' }), vn)).toBe(
            'Phiên đăng nhập đã hết. Đăng nhập lại để lưu các thay đổi.',
        );
    });

    it('never says "0 changes", and says nothing before the first sync', () => {
        expect(syncStatusText(state({ state: 'pending' }), vn)).toBe(
            'Một số dữ liệu của tài khoản chưa về máy này. Hãy tải lại trang; nếu vẫn vậy, bộ nhớ trình duyệt có thể đã đầy.',
        );
        expect(syncStatusText(state({ lastSyncAt: null }), vn)).toBe('');
    });

    it('changes the account refused are not "waiting"', () => {
        const refused =
            '2 thay đổi không lưu được lên tài khoản, có thể vì quá lớn hoặc tài khoản đã hết chỗ. Dữ liệu vẫn ở trên máy này.';
        expect(syncStatusText(state({ state: 'pending', dirty: 2 }), vn, 2)).toBe(refused);
        expect(syncStatusText(state({ state: 'pending', dirty: 5 }), vn, 2)).toBe(
            `Còn 3 thay đổi chờ lưu lên tài khoản. ${refused}`,
        );
        expect(syncStatusText(state({ state: 'pending', dirty: 1 }), en, 1)).toMatch(
            /^1 change could not be saved to your account\./,
        );
        // Mất mạng thì chưa biết gì hơn.
        expect(syncStatusText(state({ state: 'offline', dirty: 2 }), vn, 2)).toBe(
            'Chưa lưu được lên tài khoản. Sẽ thử lại.',
        );
    });
});

it('backupFileName follows the locale and the date here', () => {
    const date = new Date(2026, 0, 5, 23, 30);
    expect(backupFileName('vi', date)).toBe('merix-ban-sao-2026-01-05.json');
    expect(backupFileName('en', date)).toBe('merix-backup-2026-01-05.json');
});

describe('/account', () => {
    const entry = (key: string, value: string, extra = {}) => ({
        key,
        value,
        savedAt: AT,
        ...extra,
    });
    const LISTS = entry('merix.watchlists', '{"a":1}');
    const FPT = entry('merix.drawings.FPT', '{"b":2}', { owner: 7 });
    const THEIRS = entry('merix.shortcuts', '{"secret":1}', { owner: 8 });
    const store = (entries: unknown) =>
        localStorage.setItem(LOCAL_BACKUP_KEY, JSON.stringify({ version: 1, entries }));
    const stored = () => JSON.parse(localStorage.getItem(LOCAL_BACKUP_KEY) ?? 'null');

    const $ = (name: string) => document.querySelector<HTMLElement>(`[data-${name}]`)!;
    const rows = () => [...$('backup-list').children].map((li) => li.textContent);
    const say = () =>
        window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: { type: 'synced' } }));

    async function open() {
        document.documentElement.lang = 'vi';
        document.body.innerHTML = `
            <main id="main-content" tabindex="-1"></main>
            <p data-sync-status></p>
            <section data-local-backup hidden>
                <ul data-backup-list></ul>
                <button data-backup-download></button>
                <button data-backup-delete>Xoá tất cả bản cũ</button>
            </section>`;
        vi.resetModules();
        await import('./page');
    }

    beforeEach(() => {
        const data = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => data.get(k) ?? null,
            setItem: (k: string, v: string) => void data.set(k, v),
            removeItem: (k: string) => void data.delete(k),
        });
        fake.ready = null;
        fake.status = state({});
        fake.download.mockClear();
    });
    afterEach(() => vi.unstubAllGlobals());

    it('shows the state after the first sync and follows every event', async () => {
        let finish!: () => void;
        fake.ready = new Promise((resolve) => (finish = resolve));
        await open();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect($('sync-status').textContent).toBe('');
        finish();
        await vi.waitFor(() => expect($('sync-status').textContent).toBe('Đã đồng bộ lúc 14:05.'));
        fake.status = state({ state: 'offline' });
        say();
        expect($('sync-status').textContent).toBe('Chưa lưu được lên tài khoản. Sẽ thử lại.');
    });

    it('counts the refused changes from what sync has noted', async () => {
        const docs = {
            'workspace/default': { v: 1, dirty: true, error: 'tooLarge' },
            'shortcuts/default': { v: 1, dirty: true },
            // Không phải bị từ chối: chờ lượt kéo sau.
            'drawings/FPT': { v: 1, dirty: true, error: 'held' },
            'assetChart/default': { v: 1, dirty: true, error: 'full' },
        };
        const lists = { w: { v: 0, digest: 'x', dirty: true, error: 'rejected' } };
        const meta = { version: 1, userId: 7, docs, lists, lastSyncAt: AT };
        localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
        fake.status = state({ state: 'pending', dirty: 5 });
        await open();
        await vi.waitFor(() =>
            expect($('sync-status').textContent).toMatch(
                /^Còn 2 thay đổi chờ lưu lên tài khoản\. 3 thay đổi không lưu được/,
            ),
        );
    });

    it('no copy: the block stays hidden', async () => {
        await open();
        expect($('local-backup').hidden).toBe(true);
        store([THEIRS]);
        say();
        expect($('local-backup').hidden).toBe(true);
    });

    it('lists what each copy is and when, and downloads only this person’s', async () => {
        store([LISTS, THEIRS, FPT]);
        await open();
        expect($('local-backup').hidden).toBe(false);
        expect(rows()).toHaveLength(2);
        expect(rows()[0]).toMatch(/^Danh mục theo dõi: .*2026/);
        expect(rows()[0]).toContain('14:05');
        expect(rows()[1]).toMatch(/^Hình vẽ của FPT: /);
        $('backup-download').click();
        const [name, text, type] = fake.download.mock.calls[0]!;
        expect(name).toMatch(/^merix-ban-sao-\d{4}-\d\d-\d\d\.json$/);
        expect(type).toBe('application/json');
        expect(JSON.parse(text)).toEqual({ version: 1, entries: [LISTS, FPT] });
    });

    it('deletes on the second press, only what was listed', async () => {
        store([LISTS, THEIRS, FPT]);
        await open();
        const button = $('backup-delete');
        button.click();
        expect(button.textContent).toBe('Bấm lần nữa để xoá hẳn');
        expect(stored().entries).toHaveLength(3);
        button.dispatchEvent(new Event('blur'));
        expect(button.textContent).toBe('Xoá tất cả bản cũ');
        button.click();
        // Một thẻ khác vừa thêm một bản mà người dùng chưa thấy.
        const unseen = entry('merix.workspace', '{}');
        store([LISTS, THEIRS, FPT, unseen]);
        button.click();
        expect(stored()).toEqual({ version: 1, entries: [THEIRS, unseen] });
        expect(rows()).toHaveLength(1);
        button.click();
        button.click();
        expect($('local-backup').hidden).toBe(true);
        expect(document.activeElement?.id).toBe('main-content');
    });

    it('removes the key when nothing is left', async () => {
        store([LISTS]);
        await open();
        $('backup-delete').click();
        $('backup-delete').click();
        expect(localStorage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
    });

    it('a double click does not delete the only copies', async () => {
        store([LISTS]);
        await open();
        const click = (detail: number) =>
            $('backup-delete').dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
        click(1);
        click(2);
        click(3);
        expect(stored().entries).toHaveLength(1);
        expect($('backup-delete').textContent).toBe('Bấm lần nữa để xoá hẳn');
        click(1);
        expect(stored()).toBeNull();
    });

    it('copies of a newer MERIX cannot be deleted from here', async () => {
        const raw = '{"version":2,"entries":[]}';
        localStorage.setItem(LOCAL_BACKUP_KEY, raw);
        await open();
        expect($('local-backup').hidden).toBe(false);
        expect(rows()).toEqual([
            'Các bản cũ ở đây được lưu bằng phiên bản MERIX mới hơn. Tải lại trang để xem.',
        ]);
        expect($('backup-download').hidden).toBe(true);
        expect($('backup-delete').hidden).toBe(true);
        // Bản đọc được quay lại thì các nút cũng vậy.
        store([LISTS]);
        say();
        expect($('backup-delete').hidden).toBe(false);
    });

    it.each(['{', '7', '{"version":1}', '{"version":0,"entries":[]}'])(
        'a corrupt value (%s) can only be deleted',
        async (raw) => {
            localStorage.setItem(LOCAL_BACKUP_KEY, raw);
            await open();
            expect(rows()).toEqual([
                'Các bản cũ ở đây đã hỏng và không mở được. Hãy xoá chúng để MERIX giữ được các bản cũ sau này.',
            ]);
            expect($('backup-download').hidden).toBe(true);
            $('backup-delete').click();
            $('backup-delete').click();
            expect(localStorage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
            expect($('local-backup').hidden).toBe(true);
        },
    );

    it('skips broken entries and survives a bad date', async () => {
        store([null, 5, { key: 1 }, { ...LISTS, savedAt: 'x' }, entry('merix.what', '1')]);
        await open();
        expect(rows()[0]).toBe('Danh mục theo dõi');
        expect(rows()[1]).toMatch(/^Dữ liệu khác: /);
        expect(rows()).toHaveLength(2);
        store([entry(keptKeyOf(7), '{', { owner: 7 })]);
        say();
        expect(rows()[0]).toMatch(/^Thay đổi chưa gửi từ lần trước: /);
    });
});
