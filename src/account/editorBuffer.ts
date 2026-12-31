/**
 * Mỗi thẻ có kho `sessionStorage` riêng, đăng xuất ở một thẻ không dọn được thẻ khác, nên `boot.ts`
 * xét lại chủ ở mỗi trang. File này không import gì vì được nạp ngay.
 */

export const EDITOR_BUFFER_KEY = 'merix.editorBuffer';
/** Cảnh báo đang điền dở, có thể mang cả công thức. */
export const ALERT_FORM_KEY = 'merix.alertForm';
/** Lượt lọc mã gần nhất; giá trị tự mang tên chủ. */
export const SCAN_KEY = 'merix.scan';
const OWNER_KEY = `${EDITOR_BUFFER_KEY}.owner`;
/** Như trong `OWNER_KEY`; `null` là khách. */
type Owner = number | string | null;
/** Mảng các bản đang cất, cũ trước. */
const keptKeyOf = (userId: Owner) => `${EDITOR_BUFFER_KEY}.kept.${userId}`;

function keptOf(userId: Owner): string[] {
    try {
        const kept: unknown = JSON.parse(sessionStorage.getItem(keptKeyOf(userId)) ?? '[]');
        return Array.isArray(kept) ? kept.filter((text) => typeof text === 'string') : [];
    } catch {
        return [];
    }
}

function setAside(owner: Owner, text: string): void {
    const kept = [...keptOf(owner).filter((other) => other !== text), text];
    sessionStorage.setItem(keptKeyOf(owner), JSON.stringify(kept));
}

export function takeSetAsideText(userId: number | null): string | null {
    const kept = keptOf(userId);
    const text = kept.pop();
    if (text === undefined) return null;
    if (kept.length) sessionStorage.setItem(keptKeyOf(userId), JSON.stringify(kept));
    else sessionStorage.removeItem(keptKeyOf(userId));
    return text;
}

/** Cất chữ của người khác dưới tên họ, rồi ghi chủ mới. Ném lỗi khi kho đầy hay bị chặn. */
function changeOwner(userId: number | null): void {
    const owner = sessionStorage.getItem(OWNER_KEY);
    if (owner !== null && owner !== String(userId)) {
        const typed = sessionStorage.getItem(EDITOR_BUFFER_KEY);
        // Bỏ ra trước: hết chỗ để cất thì mất, chứ không để người khác thấy.
        sessionStorage.removeItem(EDITOR_BUFFER_KEY);
        sessionStorage.removeItem(ALERT_FORM_KEY);
        sessionStorage.removeItem(SCAN_KEY);
        sessionStorage.removeItem(OWNER_KEY);
        if (typed !== null) setAside(owner, typed);
    }
    if (userId !== null) sessionStorage.setItem(OWNER_KEY, String(userId));
}

/**
 * Gọi trước khi trang đọc kho. Trả lại chữ của chính người này nếu trình soạn đang trống; chữ của
 * khách thuộc về người đăng nhập kế tiếp.
 */
export function claimEditorBuffer(userId: number | null): void {
    try {
        changeOwner(userId);
        if (sessionStorage.getItem(EDITOR_BUFFER_KEY) !== null) return;
        const text = takeSetAsideText(userId) ?? takeSetAsideText(null);
        if (text !== null) sessionStorage.setItem(EDITOR_BUFFER_KEY, text);
    } catch {
        // `sessionStorage` bị chặn hay đầy: trình soạn cũng không ghi được gì vào đó.
    }
}

/** Chủ của chữ gõ trên trang chưa rõ ai mở; `undefined` khi trang biết đó là ai. */
let assumed: number | null | undefined;

/**
 * Khi chưa hỏi được ai mở trang: coi chữ gõ là của chủ dữ liệu trên máy (`owner`), cất chữ của chủ
 * khác, và không trả lại gì.
 */
export function hideOthersText(owner: number | null): void {
    assumed = owner;
    try {
        const author = sessionStorage.getItem(OWNER_KEY);
        if (author !== null && author !== String(owner)) changeOwner(null);
    } catch {}
}

/**
 * `userId` là người mà trang được dựng cho: trang cũ về lại từ bfcache có thể ghi khi thẻ đã sang
 * người khác. `false` khi không ghi được.
 */
export function storeEditorBuffer(userId: number | null, text: string): boolean {
    try {
        const typed = sessionStorage.getItem(EDITOR_BUFFER_KEY);
        // Chữ không có chủ là của khách: trang này đã mở từ trước khi thẻ sang tay khách.
        if (userId !== null && typed !== null && sessionStorage.getItem(OWNER_KEY) === null) {
            setAside(null, typed);
            sessionStorage.removeItem(EDITOR_BUFFER_KEY);
        }
        changeOwner(assumed === undefined ? userId : assumed);
        sessionStorage.setItem(EDITOR_BUFFER_KEY, text);
        return true;
    } catch {
        return false;
    }
}

/** Dấu chủ ở lại: trang đang đóng mà ghi chữ ra lần nữa thì nó vẫn có chủ. */
export function clearEditorBuffer(): void {
    try {
        sessionStorage.removeItem(EDITOR_BUFFER_KEY);
        sessionStorage.removeItem(ALERT_FORM_KEY);
        sessionStorage.removeItem(SCAN_KEY);
        const owner = sessionStorage.getItem(OWNER_KEY);
        if (owner !== null) sessionStorage.removeItem(keptKeyOf(owner));
    } catch {}
}
