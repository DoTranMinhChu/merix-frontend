import { createSignal, onCleanup, type Signal } from 'solid-js';
import { signedInUserId } from '../../../account/boot';
import { SCAN_KEY } from '../../../account/editorBuffer';

let owner: number | null = null;
const kept = new Map<string, unknown>();

function setOwner(): void {
    if (owner !== signedInUserId()) kept.clear();
    owner = signedInUserId();
}

/**
 * Như `createSignal`, nhưng bảng gỡ rồi mở lại thì còn giá trị cũ: trên điện thoại, mở một mã là đóng
 * bảng. Chỉ nhớ trong trang, và người khác đăng nhập thì quên hết.
 */
export function createKept<T>(key: string, initial: T): Signal<T> {
    setOwner();
    const signal = createSignal<T>(kept.has(key) ? (kept.get(key) as T) : initial);
    onCleanup(() => kept.set(key, signal[0]()));
    return signal;
}

/** Giá trị đang có của từng khoá còn lại sau khi rời trang. */
const live = new Map<string, () => unknown>();

/** Đổi hình dạng của một giá trị để lại thì tăng số này: thẻ đang mở không đọc bản cũ. */
const VERSION = 1;
/** Bản để lại chỉ đọc được ở đúng bản ứng dụng và ngôn ngữ này: tên điều kiện là chữ đã dịch. */
const stamp = () => `${VERSION} ${document.documentElement.lang}`;

/** Kho của thẻ, đọc một lần mỗi trang. Hỏng hay của người khác thì như chưa có gì. */
function readBack(): void {
    if (live.size > 0) return;
    addEventListener('pagehide', leave);
    try {
        const stored = JSON.parse(sessionStorage.getItem(SCAN_KEY) ?? 'null');
        if (stored?.stamp !== stamp() || stored.owner !== signedInUserId()) return;
        setOwner();
        for (const [key, value] of Object.entries(stored.values)) kept.set(key, value);
    } catch {
        /* Kho bị chặn. */
    }
}
function leave(): void {
    try {
        // Bỏ bản cũ trước: bản mới không vừa kho thì thà không có gì còn hơn kết quả của lượt trước.
        sessionStorage.removeItem(SCAN_KEY);
        const values = Object.fromEntries([...live].map(([key, now]) => [key, now()]));
        sessionStorage.setItem(
            SCAN_KEY,
            JSON.stringify({ stamp: stamp(), owner: signedInUserId(), values }),
        );
    } catch {
        /* Kho bị chặn hay đầy: quay lại thì bảng trống. */
    }
}

/**
 * Như `createKept`, và còn khi rời trang rồi quay lại trong cùng thẻ: mở một mã từ kết quả là rời trang.
 * Giá trị phải là dữ liệu JSON. Đăng xuất hay đổi người thì `editorBuffer.ts` xoá.
 */
export function createLasting<T>(key: string, initial: T): Signal<T> {
    readBack();
    const signal = createKept(key, initial);
    live.set(key, signal[0]);
    return signal;
}
