/**
 * Cửa giữa lõi biểu đồ và chỉ báo do người dùng viết. Host thật nạp chậm (nó kéo worker theo) rồi
 * gắn vào đây; trước lúc ấy mọi chỉ báo của người dùng là "đang tải".
 * Trang mã cũng nạp file này: không Solid, không `import()`.
 */
import type { UserDefId, UserHost, UserInfo } from '../formula/protocol';
import { isBuiltinId, type BuiltinId } from './registry';

export type DefId = BuiltinId | UserDefId;

const USER_ID = /^(?:custom:[A-Za-z0-9-]{1,40}|lib:[1-9]\d{0,14})$/;
const LOADING: UserInfo = { state: 'loading', rev: 0, name: null };

export function isUserDefId(v: unknown): v is UserDefId {
    return typeof v === 'string' && USER_ID.test(v);
}

export function isDefId(v: unknown): v is DefId {
    return isBuiltinId(v) || isUserDefId(v);
}

let current: UserHost | null = null;
let offChange: (() => void) | undefined;
let tracker: (() => void) | null = null;
const listeners = new Set<(defId: UserDefId | null) => void>();
const tell = (defId: UserDefId | null) => {
    for (const listener of listeners) listener(defId);
};

/** Không dispose host cũ: ai tạo host thì người ấy dọn. */
export function setUserHost(host: UserHost | null): void {
    offChange?.();
    current = host;
    offChange = host?.onChange(tell);
    tell(null);
}

export function userHost(): UserHost | null {
    return current;
}

export function userInfo(defId: UserDefId): UserInfo {
    tracker?.();
    return current?.info(defId) ?? LOADING;
}

/** `null`: host vừa đổi, mọi chỉ báo của người dùng phải đọc lại. Trả hàm huỷ đăng ký. */
export function onUserInfo(cb: (defId: UserDefId | null) => void): () => void {
    listeners.add(cb);
    return () => void listeners.delete(cb);
}

/** `userInfo` gọi hàm này mỗi lần đọc, để giao diện Solid theo dõi được. */
export function setUserTracker(track: (() => void) | null): void {
    tracker = track;
}
