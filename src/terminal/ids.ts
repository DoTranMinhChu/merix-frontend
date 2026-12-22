/**
 * UUID v4 cho mã hình, mã nhóm, phiên bản chỉ báo và bộ chỉ báo. Nằm ngoài `drawings/` để trang mã
 * cũng import được (`asset.imports.test.ts`).
 * `crypto.randomUUID` chỉ có trong ngữ cảnh an toàn (https, localhost): trang http thường thì dựng
 * UUID v4 từ `crypto.getRandomValues`, hàm có ở mọi ngữ cảnh.
 */
export function uuid(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    // Bốn bit phiên bản (4) và hai bit biến thể (10) theo RFC 9562.
    b[6] = (b[6]! & 0x0f) | 0x40;
    b[8] = (b[8]! & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
