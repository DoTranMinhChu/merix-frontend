/**
 * Định dạng số và ngày theo locale (ADR-035).
 *
 * # Vì sao không gọi thẳng `toLocaleString('vi-VN')`
 *
 * Trước ADR-035 có năm chỗ gõ cứng `'vi-VN'`. Mỗi chỗ như vậy là một chỗ mà bản tiếng Anh vẫn
 * hiện dấu phân cách kiểu Việt — và vì nó *chạy được*, không ai phát hiện cho tới khi người dùng
 * báo. Ở đây locale đến từ ngữ cảnh request, nên không có đường nào gõ cứng mà vẫn biên dịch.
 */
import { DEFAULT_LOCALE, type Locale } from './index';

/** BCP-47 tag cho `Intl`. Locale nội bộ là mã hai chữ; `Intl` cần tag đầy đủ. */
const INTL_TAG: Record<Locale, string> = {
    vi: 'vi-VN',
    en: 'en-US',
};

export function intlTag(locale: Locale): string {
    return INTL_TAG[locale] ?? INTL_TAG[DEFAULT_LOCALE];
}

/** Số nguyên có phân cách hàng nghìn. */
export function formatCount(locale: Locale, value: number): string {
    return value.toLocaleString(intlTag(locale));
}

/** Số thập phân, tối đa `digits` chữ số sau dấu phẩy. */
export function formatDecimal(locale: Locale, value: number, digits = 2): string {
    return value.toLocaleString(intlTag(locale), { maximumFractionDigits: digits });
}

/**
 * Số thập phân với **đúng** `digits` chữ số, kể cả khi phần lẻ là 0.
 *
 * Khác [`formatDecimal`] ở chỗ nó không rút gọn: một cột số đo xếp thẳng hàng chỉ thẳng hàng khi
 * mọi ô có cùng số chữ số. `12,3` và `12,30` nằm cạnh nhau trong cùng một cột là một bảng khó
 * đọc, và với một khoảng tin cậy thì nó còn gợi ý sai về độ chính xác.
 *
 * `null`/`undefined`/`NaN` trả về `em dash`: không có số thì nói là không có, không in `0,00`.
 */
export function formatFixed(locale: Locale, value: number | null | undefined, digits = 2): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    return value.toLocaleString(intlTag(locale), {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
}

/**
 * Phần trăm từ một tỷ lệ (`0.0734` → `7,3%`).
 *
 * Nhân 100 ở đây chứ không ở chỗ gọi: nửa số chỗ gọi quên nhân là một lớp lỗi có thật, và nó
 * hiện ra dưới dạng một con số *trông hợp lý* nên không ai nghi ngờ.
 */
export function formatPercent(locale: Locale, ratio: number, digits = 1): string {
    return `${(ratio * 100).toLocaleString(intlTag(locale), {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    })}%`;
}

/**
 * Mốc thời gian ISO → ngày giờ đọc được của locale, theo giờ Việt Nam.
 *
 * Giờ Việt Nam chứ không giờ của máy chủ: trang được dựng ở máy chủ, và giờ thị trường là thứ
 * người đọc dùng để so ("đếm lúc 21:00, sau phiên chiều").
 */
export function formatDateTime(locale: Locale, iso: string | null | undefined): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? iso
        : d.toLocaleString(intlTag(locale), {
              timeZone: 'Asia/Ho_Chi_Minh',
              year: 'numeric',
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
          });
}

/** Ngày dạng ISO (`2026-10-28`) → dạng đọc được của locale. */
export function formatDate(locale: Locale, iso: string | null | undefined): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? iso
        : d.toLocaleDateString(intlTag(locale), {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
          });
}
