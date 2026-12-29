/**
 * Chữ đang gõ trong trình soạn mà chưa lưu: của ai, và cất đi khi người khác mở trang. Mỗi thẻ có kho
 * `sessionStorage` riêng nên đăng xuất ở một thẻ không dọn được thẻ khác: `boot.ts` xét lại ở mỗi trang.
 * Dùng ở mã nạp ngay, nên file này không import gì.
 */

export const EDITOR_BUFFER_KEY = 'merix.editorBuffer';
const OWNER_KEY = `${EDITOR_BUFFER_KEY}.owner`;
/** Mảng các bản đang cất, cũ trước. */
const keptKeyOf = (userId: number | string) => `${EDITOR_BUFFER_KEY}.kept.${userId}`;

function keptOf(userId: number | string): string[] {
    try {
        const kept: unknown = JSON.parse(sessionStorage.getItem(keptKeyOf(userId)) ?? '[]');
        return Array.isArray(kept) ? kept.filter((text) => typeof text === 'string') : [];
    } catch {
        return [];
    }
}

/** Lấy ra bản cất sau cùng của người này; `null` khi không còn bản nào. */
export function takeSetAsideText(userId: number): string | null {
    const kept = keptOf(userId);
    const text = kept.pop();
    if (text === undefined) return null;
    if (kept.length) sessionStorage.setItem(keptKeyOf(userId), JSON.stringify(kept));
    else sessionStorage.removeItem(keptKeyOf(userId));
    return text;
}

/** Cất chữ của người khác dưới tên họ, rồi ghi chủ mới; `null` là khách. Ném lỗi khi kho đầy hay bị chặn. */
function changeOwner(userId: number | null): void {
    const owner = sessionStorage.getItem(OWNER_KEY);
    if (owner !== null && owner !== String(userId)) {
        const typed = sessionStorage.getItem(EDITOR_BUFFER_KEY);
        // Bỏ ra trước: hết chỗ để cất thì thà mất còn hơn để người khác thấy.
        sessionStorage.removeItem(EDITOR_BUFFER_KEY);
        sessionStorage.removeItem(OWNER_KEY);
        if (typed !== null) {
            const kept = [...keptOf(owner).filter((text) => text !== typed), typed];
            sessionStorage.setItem(keptKeyOf(owner), JSON.stringify(kept));
        }
    }
    if (userId !== null) sessionStorage.setItem(OWNER_KEY, String(userId));
}

/**
 * Gọi trước khi trang đọc kho. Chữ của chính người này được trả lại nếu trình soạn đang trống. Chữ
 * khách gõ thuộc về người đăng nhập kế tiếp.
 */
export function claimEditorBuffer(userId: number | null): void {
    try {
        changeOwner(userId);
        if (userId === null || sessionStorage.getItem(EDITOR_BUFFER_KEY) !== null) return;
        const mine = takeSetAsideText(userId);
        if (mine !== null) sessionStorage.setItem(EDITOR_BUFFER_KEY, mine);
    } catch {
        // `sessionStorage` bị chặn hay đầy: trình soạn cũng không ghi được gì vào đó.
    }
}

/**
 * Trình soạn ghi chữ qua đây, kèm người mà trang được dựng cho (`signedInUserId`): trang cũ về lại từ bộ
 * nhớ của trình duyệt có thể ghi khi thẻ đã sang người khác. `false` khi không ghi được.
 */
export function storeEditorBuffer(userId: number | null, text: string): boolean {
    try {
        changeOwner(userId);
        sessionStorage.setItem(EDITOR_BUFFER_KEY, text);
        return true;
    } catch {
        return false;
    }
}

/** Đã đăng xuất sạch. Dấu chủ ở lại: trang đang đóng mà ghi chữ ra lần nữa thì nó vẫn có chủ. */
export function clearEditorBuffer(): void {
    try {
        sessionStorage.removeItem(EDITOR_BUFFER_KEY);
    } catch {
        // Như trên.
    }
}
