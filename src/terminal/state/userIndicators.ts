/** Một host cho cả trang. Nạp chậm vì host kéo theo worker và client thư viện. */
import { createSignal, untrack } from 'solid-js';
import type { Failure, UserHost, Workbench } from '../formula/protocol';
import { onUserInfo, setUserHost, setUserTracker, userHost } from '../indicators/user';

const OFFLINE: Failure = { ok: false, reason: 'offline', diagnostics: [] };

/** `load` hỏng thì lần gọi sau tải lại. */
export function createUserIndicators(storage: Storage | null): {
    load(): Promise<Workbench>;
    dispose(): void;
} {
    // Mỗi lần host báo, mọi chỗ của giao diện đã đọc `userInfo` tính lại; đặt trước khi có host để
    // chỗ đọc sớm cũng được tính lại lúc host tới.
    const [told, setTold] = createSignal(0);
    setUserTracker(told);
    const offInfo = onUserInfo(() => setTold((n) => n + 1));
    let loading: Promise<Workbench> | null = null;
    let gone = false;

    /** Mã của host không tải được: chỉ báo hiện "chưa tải được" kèm nút thử lại. */
    const unreachable: UserHost = {
        info: () => ({ state: 'failed', reason: 'offline', rev: 0, name: null }),
        run: () => Promise.resolve(OFFLINE),
        retry: () => void load().catch(() => {}),
        onChange: () => () => {},
        dispose() {},
    };

    /**
     * `untrack` vì gọi được từ một effect: effect theo dõi lần đọc `userInfo` trong lượt này thì
     * mỗi lần tải hỏng lại tự tải tiếp, không dừng.
     */
    const load = () => untrack(begin);
    function begin(): Promise<Workbench> {
        if (loading) return loading;
        if (userHost()) setUserHost(null);
        loading = import('../formula/userHost').then(({ createUserHost }) => {
            const host = createUserHost({ storage });
            // Trang đã đi trong lúc tải: `dispose` dưới đây dọn host.
            if (!gone) setUserHost(host);
            return host;
        });
        loading.catch((error: unknown) => {
            console.error(error);
            loading = null;
            if (!gone) setUserHost(unreachable);
        });
        return loading;
    }

    return {
        load,
        dispose() {
            gone = true;
            offInfo();
            setUserTracker(null);
            setUserHost(null);
            void loading?.then(
                (host) => host.dispose(),
                () => {},
            );
        },
    };
}
