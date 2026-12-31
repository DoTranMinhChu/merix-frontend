// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import { keptKeyOf } from '../../account/keptAge';
import type { SyncEvent } from '../../account/sync';
import type { Locale } from '@core/i18n';
import { showSyncEvent } from './accountSync';
import { createNotices, NOTICE_ACTION_MS, type NoticeStore } from './notices';

const LISTS = 'merix.watchlists';
const FPT = 'merix.drawings.FPT';
const WS = 'merix.workspace';
const DRAFT = 'merix.customIndicators.0b0c1d2e-0000-4000-8000-000000000001';

const withNotices = <T>(fn: (notices: NoticeStore) => T): T =>
    createRoot((dispose) => {
        try {
            return fn(createNotices());
        } finally {
            dispose();
        }
    });
const shown = (events: SyncEvent[], locale: Locale = 'vi') =>
    withNotices((notices) => {
        for (const event of events) showSyncEvent(event, notices, locale);
        return [...notices.list()];
    });
const texts = (event: SyncEvent) =>
    (['vi', 'en'] as const).map((locale) => shown([event], locale)[0]?.text);

/** Mỗi câu một sự kiện. */
const ALL: SyncEvent[] = [
    { type: 'late', keys: [WS] },
    { type: 'lateEdit', keys: [WS] },
    { type: 'dropped', keys: [WS] },
    { type: 'accountChanged' },
    { type: 'newerVersion', keys: [WS] },
    { type: 'conflict', keys: [WS] },
    { type: 'conflict', keys: [DRAFT] },
    { type: 'signedOut' },
    { type: 'storageFull', keys: [WS] },
    { type: 'storageFull', keys: [] },
    { type: 'backupFailed', keys: [WS] },
    { type: 'tooLarge', key: WS },
    { type: 'rejected', key: LISTS, code: 'TOO_MANY_LISTS' },
    { type: 'rejected', key: WS, code: 'STORAGE_FULL' },
    { type: 'rejected', key: WS, code: 'BAD_REQUEST' },
];

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('showSyncEvent', () => {
    it.each<[SyncEvent, string, string]>([
        [
            { type: 'late', keys: [WS] },
            'Có bản mới từ tài khoản: Bố cục biểu đồ. Tải lại trang để áp dụng.',
            'New in your account: Chart layout. Reload the page to apply it.',
        ],
        [
            { type: 'lateEdit', keys: [WS] },
            'Thay đổi vừa làm chưa vào tài khoản: Bố cục biểu đồ. Tài khoản đã có bản mới hơn. Khi tải lại trang, bản đó sẽ thay cho thay đổi này. Hãy tải lại rồi sửa lại nếu cần.',
            'Your last change is not in your account: Chart layout. The account has a newer copy. When you reload, that copy replaces your change. Reload, then make the change again if you still need it.',
        ],
        [
            { type: 'conflict', keys: [FPT] },
            'Thay đổi trên máy này đã bị thay bằng bản mới hơn từ thiết bị khác: Hình vẽ của FPT.',
            'A newer copy from another device replaced your change on this device: Drawings on FPT.',
        ],
        [
            { type: 'conflict', keys: [LISTS, WS] },
            'Thay đổi trên máy này đã bị thay bằng bản mới hơn từ thiết bị khác: Danh mục theo dõi, Bố cục biểu đồ. Bản bị thay ở trang Tài khoản.',
            'A newer copy from another device replaced your change on this device: Watchlists, Chart layout. The replaced copy is on the Account page.',
        ],
        [
            { type: 'signedOut' },
            'Phiên đăng nhập đã hết. Thay đổi được giữ trên máy này tới khi bạn đăng nhập lại.',
            'Your session ended. Changes stay on this device until you sign in again.',
        ],
        [
            { type: 'tooLarge', key: FPT },
            'Quá lớn để lưu lên tài khoản (tối đa 1 MB): Hình vẽ của FPT. Dữ liệu vẫn được giữ trên máy này.',
            'Too large to save to your account (1 MB at most): Drawings on FPT. It stays on this device.',
        ],
        [
            { type: 'rejected', key: WS, code: 'BAD_REQUEST' },
            'Chưa lưu được lên tài khoản: Bố cục biểu đồ. Dữ liệu vẫn ở trên máy này và sẽ được gửi lại khi bạn sửa nó.',
            'Could not save to your account: Chart layout. It stays on this device and is sent again the next time you change it.',
        ],
        [
            { type: 'rejected', key: LISTS, code: 'TOO_MANY_LISTS' },
            'Tài khoản chỉ lưu được 20 danh mục theo dõi, nên danh mục mới chưa được lưu lên tài khoản. Hãy xoá một danh mục không dùng nữa.',
            'Your account can hold 20 watchlists, so the new one is not saved to it. Delete a watchlist you no longer need.',
        ],
    ])('%o', (event, inVietnamese, inEnglish) => {
        expect(texts(event)).toEqual([inVietnamese, inEnglish]);
    });

    it('dropped: true both for an edit just refused and for work found at sign-in', () => {
        expect(texts({ type: 'dropped', keys: [WS, LISTS] })).toEqual([
            'Một số thay đổi không còn ở đây: Bố cục biểu đồ, Danh mục theo dõi. Chúng thuộc về tài khoản đăng nhập trước trên máy này. Nếu bạn vừa sửa các phần đó, hãy tải lại trang rồi sửa lại.',
            'Some changes are no longer here: Chart layout, Watchlists. They belong to the account that was signed in on this device before. If you just made them, reload the page and make them again.',
        ]);
    });

    it('damaged work kept from last time is not called a newer copy from another device', () => {
        const kept = keptKeyOf(7);
        const damaged = [
            'Không mở lại được các thay đổi chưa gửi từ lần đăng nhập trước. Bản lưu của chúng ở trang Tài khoản.',
            'Your unsent changes from last time could not be opened again. A saved copy of them is on the Account page.',
        ];
        expect(texts({ type: 'conflict', keys: [kept] })).toEqual(damaged);
        const both = shown([{ type: 'conflict', keys: [kept, WS] }]).map((n) => n.text);
        expect(both).toEqual([
            damaged[0],
            'Thay đổi trên máy này đã bị thay bằng bản mới hơn từ thiết bị khác: Bố cục biểu đồ. Bản bị thay ở trang Tài khoản.',
        ]);
    });

    it('a clash on drafts says that both copies are kept, not that one was replaced', () => {
        const inVietnamese =
            'Có hai bản sửa của cùng một nháp chỉ báo, thường là từ hai thiết bị. Nếu nội dung khác nhau thì cả hai đều được giữ: bản của máy này có thêm số ở tên, ví dụ “RSI (2)”, hoặc nằm trong phần bản cũ ở trang Tài khoản.';
        expect(texts({ type: 'conflict', keys: [DRAFT] })).toEqual([
            inVietnamese,
            'The same indicator draft was edited twice, usually on two devices. If the contents differ, both are kept: the one from this device has a number added to its name, such as “RSI (2)”, or is with the old copies on the Account page.',
        ]);
        const all = shown([{ type: 'conflict', keys: [WS, DRAFT, keptKeyOf(7)] }]);
        expect(all.map((n) => n.text)).toEqual([
            expect.stringMatching(/^Không mở lại được/),
            inVietnamese,
            'Thay đổi trên máy này đã bị thay bằng bản mới hơn từ thiết bị khác: Bố cục biểu đồ. Bản bị thay ở trang Tài khoản.',
        ]);
        expect(texts({ type: 'tooLarge', key: DRAFT })).toEqual([
            expect.stringContaining('Bản nháp chỉ báo'),
            expect.stringContaining('Indicator drafts'),
        ]);
    });

    it('a full account has one text, whichever limit was reached', () => {
        const [bytes, count] = ['STORAGE_FULL', 'TOO_MANY_DOCUMENTS'].map((code) =>
            texts({ type: 'rejected', key: FPT, code }),
        );
        expect(count).toEqual(bytes);
        expect(count![0]).toMatch(/^Tài khoản đã hết chỗ/);
        expect(count!.join()).not.toMatch(/\d/);
    });

    it('every event has its own text, and never shows a storage key', () => {
        for (const locale of ['vi', 'en'] as const) {
            const all = ALL.map((event) => shown([event], locale)[0]!.text);
            expect(new Set(all).size).toBe(ALL.length);
            for (const text of all) expect(text).not.toMatch(/merix\.|[{}]|undefined/);
        }
    });

    it('says nothing when all is well or a retry is on its way', () => {
        expect(shown([{ type: 'synced' }, { type: 'offline' }])).toEqual([]);
    });

    it('offers a reload exactly where a reload helps, always as a GET', () => {
        const replace = vi.spyOn(location, 'replace').mockImplementation(() => {});
        const reload = vi.spyOn(location, 'reload').mockImplementation(() => {});
        const RELOAD = ['late', 'lateEdit', 'dropped', 'accountChanged', 'newerVersion'];
        for (const event of ALL) {
            const { action } = shown([event])[0]!;
            expect(action?.labelKey, event.type).toBe(
                RELOAD.includes(event.type) ? 'notice.reload' : undefined,
            );
            action?.run();
        }
        expect(replace).toHaveBeenCalledTimes(RELOAD.length);
        expect(reload).not.toHaveBeenCalled();
    });

    it('stays until it is closed, except the one that loses nothing', () => {
        vi.useFakeTimers();
        for (const event of ALL)
            withNotices((notices) => {
                showSyncEvent(event, notices, 'vi');
                notices.hold(true);
                notices.hold(false);
                expect(notices.list()[0]!.closable, event.type).toBe(
                    event.type !== 'accountChanged',
                );
                vi.advanceTimersByTime(NOTICE_ACTION_MS - 1);
                expect(notices.list(), event.type).toHaveLength(1);
                vi.advanceTimersByTime(3_600_000);
                expect(notices.list(), event.type).toHaveLength(event.type === 'late' ? 0 : 1);
            });
    });

    it('everything saved: closes what is no longer true, keeps what was lost', () => {
        const types = (events: SyncEvent[]) => {
            const before = shown(events).map((n) => n.text);
            const after = shown([...events, { type: 'synced' }]).map((n) => n.text);
            return events.filter((_, i) => after.includes(before[i])).map((e) => e.type);
        };
        expect(types(ALL.filter((e) => e.type !== 'accountChanged'))).toEqual([
            'late',
            'lateEdit',
            'dropped',
            'newerVersion',
            'conflict',
            'conflict',
        ]);
        expect(types([{ type: 'conflict', keys: [keptKeyOf(7)] }])).toEqual(['conflict']);
        // Lỗi quay lại sau đó thì báo lại.
        const again: SyncEvent[] = [{ type: 'signedOut' }, { type: 'synced' }];
        expect(shown([...again, { type: 'signedOut' }])).toHaveLength(1);
    });

    it('another account replaces every other notice, and nothing new joins it', () => {
        withNotices((notices) => {
            notices.push('drawing.cleared', { count: 2 }, { labelKey: 'toast.undo', run() {} });
            for (const event of ALL) showSyncEvent(event, notices, 'vi');
            showSyncEvent({ type: 'synced' }, notices, 'vi');
            expect(notices.list().map((n) => n.text)).toEqual([
                texts({ type: 'accountChanged' })[0],
            ]);
        });
    });

    it('one notice per message: a new name joins the one on screen', () => {
        const late = (...keys: string[]): SyncEvent => ({ type: 'late', keys });
        const names = (list: { text?: string }[]) => list.map((n) => /: (.*?)\./.exec(n.text!)![1]);
        expect(names(shown([late(WS), late(WS), late(LISTS), late(WS)]))).toEqual([
            'Bố cục biểu đồ, Danh mục theo dõi',
        ]);
        expect(shown([late(WS), { type: 'conflict', keys: [WS] }])).toHaveLength(2);
        const changed: SyncEvent = { type: 'accountChanged' };
        expect(shown([changed, changed])).toHaveLength(1);
        // Đã đóng thì lần sau chỉ nói việc mới.
        withNotices((notices) => {
            showSyncEvent(late(WS), notices, 'vi');
            notices.dismiss(notices.list()[0]!.id);
            showSyncEvent(late(LISTS), notices, 'vi');
            expect(names([...notices.list()])).toEqual(['Danh mục theo dõi']);
        });
    });

    it('names three things at most, each once', () => {
        const keys = [LISTS, 'merix-watchlist', FPT, WS, 'merix.shortcuts', 'merix.indicatorSets'];
        expect(shown([{ type: 'storageFull', keys }])[0]!.text).toContain(
            'Danh mục theo dõi, Hình vẽ của FPT, Bố cục biểu đồ và 2 mục khác.',
        );
        expect(shown([{ type: 'storageFull', keys }], 'en')[0]!.text).toContain(
            'Watchlists, Drawings on FPT, Chart layout and 2 more.',
        );
        // Khoá của một phiên bản khác: không hiện khoá.
        expect(shown([{ type: 'conflict', keys: ['merix.unknown'] }])[0]!.text).toContain(
            ': Dữ liệu khác.',
        );
    });

    it('waits until the tab is visible', () => {
        vi.useFakeTimers();
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        withNotices((notices) => {
            showSyncEvent({ type: 'late', keys: [WS] }, notices, 'vi');
            vi.advanceTimersByTime(NOTICE_ACTION_MS);
            expect(notices.list()).toEqual([]);
            hidden.mockReturnValue(false);
            document.dispatchEvent(new Event('visibilitychange'));
            expect(notices.list()).toHaveLength(1);
        });
    });

    it('a problem solved while the tab was hidden is not shown afterwards', () => {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        withNotices((notices) => {
            showSyncEvent({ type: 'signedOut' }, notices, 'vi');
            showSyncEvent({ type: 'synced' }, notices, 'vi');
            hidden.mockReturnValue(false);
            document.dispatchEvent(new Event('visibilitychange'));
            expect(notices.list()).toEqual([]);
        });
    });
});
