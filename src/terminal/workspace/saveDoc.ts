import { announceWrite, SYNC_META_KEY } from '../../account/announce';
import { keepLocal } from '../../account/backup';
import { isRecord, parseJson } from '../../account/meta';

/** `newer`: kho đang giữ tài liệu của phiên bản ứng dụng mới hơn, nên không ghi đè. */
export type SaveOutcome = 'saved' | 'newer' | 'failed';

/**
 * Ghi `doc` đè lên giá trị đang có ở `key`. Giá trị cũ được đọc lại ngay trước khi ghi, vì tab khác có
 * thể vừa thay nó. `readable`: bộ đọc lấy được trọn giá trị cũ; không thì chuỗi gốc vào bản sao
 * trước, và chưa sao được thì không ghi.
 */
export function saveDoc(
    storage: Storage | null,
    key: string,
    doc: { readonly version: number; readonly [field: string]: unknown },
    readable: (old: Record<string, unknown>) => boolean,
): SaveOutcome {
    try {
        if (storage === null) return 'failed';
        const raw = storage.getItem(key);
        if (raw !== null) {
            const old = parseJson(raw);
            if (isRecord(old) && typeof old.version === 'number' && old.version > doc.version)
                return 'newer';
            if (!isRecord(old) || !readable(old)) {
                // Đang đăng nhập thì bản sao là của tài khoản ấy, không hiện cho người khác.
                const meta = parseJson(storage.getItem(SYNC_META_KEY));
                const owner =
                    isRecord(meta) && typeof meta.userId === 'number' ? meta.userId : undefined;
                if (keepLocal(storage, [[key, raw]], Date.now(), owner).size > 0) return 'failed';
            }
        }
        storage.setItem(key, JSON.stringify(doc));
        announceWrite(key);
        return 'saved';
    } catch {
        return 'failed';
    }
}
