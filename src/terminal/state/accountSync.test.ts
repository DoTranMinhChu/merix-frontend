// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import type { SyncEvent } from '../../account/sync';
import type { Locale } from '@core/i18n';
import { terminalT } from '../i18n';
import { showSyncEvent } from './accountSync';
import { createNotices, NOTICE_ACTION_MS } from './notices';

const LISTS = 'merix.watchlists';
const FPT = 'merix.drawings.FPT';
const WS = 'merix.workspace';

function shown(events: SyncEvent[], locale: Locale = 'vi') {
    return createRoot((dispose) => {
        const notices = createNotices();
        for (const event of events) showSyncEvent(event, notices, locale);
        const list = notices.list().map((n) => ({
            text: terminalT(locale)(n.key, n.params),
            action: n.action,
        }));
        dispose();
        return list;
    });
}
const texts = (event: SyncEvent) =>
    (['vi', 'en'] as const).map((locale) => shown([event], locale)[0]?.text);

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
            { type: 'conflict', keys: [LISTS, FPT] },
            'Bản trên máy khác mới hơn và đã thay thay đổi vừa làm ở đây: Danh mục theo dõi, Hình vẽ của FPT.',
            'A newer copy from another device replaced the change made here: Watchlists, Drawings on FPT.',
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
            { type: 'rejected', key: LISTS, code: 'TOO_MANY_LISTS' },
            'Tài khoản chỉ lưu được 20 danh mục theo dõi. Danh mục mới chỉ có trên máy này; hãy xoá bớt một danh mục.',
            'Your account can hold 20 watchlists. The new one is only on this device; delete a watchlist you no longer need.',
        ],
    ])('%o', (event, inVietnamese, inEnglish) => {
        expect(texts(event)).toEqual([inVietnamese, inEnglish]);
    });

    it('every event a user can act on has its own text, and never shows a storage key', () => {
        const events: SyncEvent[] = [
            { type: 'late', keys: [WS] },
            { type: 'lateEdit', keys: [WS] },
            { type: 'dropped', keys: [WS] },
            { type: 'accountChanged' },
            { type: 'newerVersion', keys: [WS] },
            { type: 'conflict', keys: [WS] },
            { type: 'signedOut' },
            { type: 'storageFull', keys: [WS] },
            { type: 'storageFull', keys: [] },
            { type: 'backupFailed', keys: [WS] },
            { type: 'tooLarge', key: WS },
            { type: 'rejected', key: LISTS, code: 'TOO_MANY_LISTS' },
            { type: 'rejected', key: WS, code: 'STORAGE_FULL' },
            { type: 'rejected', key: WS, code: 'BAD_REQUEST' },
        ];
        for (const locale of ['vi', 'en'] as const) {
            const all = shown(events, locale).map((n) => n.text);
            expect(new Set(all).size).toBe(events.length);
            for (const text of all) expect(text).not.toMatch(/merix\.|[{}]|undefined/);
        }
    });

    it('says nothing when all is well or a retry is on its way', () => {
        expect(shown([{ type: 'synced' }, { type: 'offline' }])).toEqual([]);
    });

    it('offers a reload exactly where a reload helps', () => {
        const reload = vi.spyOn(location, 'reload').mockImplementation(() => {});
        const list = shown([
            { type: 'late', keys: [WS] },
            { type: 'lateEdit', keys: [WS] },
            { type: 'dropped', keys: [WS] },
            { type: 'accountChanged' },
            { type: 'newerVersion', keys: [WS] },
        ]);
        expect(list.map((n) => n.action?.labelKey)).toEqual(
            Array(5).fill('accountSync.reloadButton'),
        );
        list[0]!.action!.run();
        expect(reload).toHaveBeenCalledOnce();
        const rest = shown([
            { type: 'conflict', keys: [WS] },
            { type: 'signedOut' },
            { type: 'storageFull', keys: [] },
            { type: 'backupFailed', keys: [WS] },
            { type: 'tooLarge', key: WS },
            { type: 'rejected', key: WS, code: 'X' },
        ]);
        expect(rest.map((n) => n.action)).toEqual(Array(6).fill(undefined));
    });

    it('a repeated message is not stacked, a different one is shown', () => {
        const dropped: SyncEvent = { type: 'dropped', keys: [WS] };
        expect(shown([dropped, dropped, { type: 'dropped', keys: [LISTS] }])).toHaveLength(2);
        const conflict: SyncEvent = { type: 'conflict', keys: [WS] };
        expect(shown([conflict, conflict])).toHaveLength(1);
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

    it('waits until the tab is visible, then shows for its full time', () => {
        vi.useFakeTimers();
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        createRoot((dispose) => {
            const notices = createNotices();
            showSyncEvent({ type: 'late', keys: [WS] }, notices, 'vi');
            vi.advanceTimersByTime(60_000);
            expect(notices.list()).toEqual([]);
            hidden.mockReturnValue(false);
            document.dispatchEvent(new Event('visibilitychange'));
            expect(notices.list()).toHaveLength(1);
            vi.advanceTimersByTime(NOTICE_ACTION_MS);
            expect(notices.list()).toEqual([]);
            dispose();
        });
    });

    it('the message about another account stays until the page is reloaded', () => {
        vi.useFakeTimers();
        createRoot((dispose) => {
            const notices = createNotices();
            showSyncEvent({ type: 'accountChanged' }, notices, 'vi');
            notices.hold(true);
            notices.hold(false);
            vi.advanceTimersByTime(3_600_000);
            expect(notices.list()).toHaveLength(1);
            dispose();
        });
    });
});
