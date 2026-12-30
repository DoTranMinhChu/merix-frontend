/**
 * Định dạng số và ngày (ADR-035).
 *
 * Số viết **một kiểu** ở mọi trang và mọi ngôn ngữ, như bảng giá: phẩy chia nghìn, chấm thập phân
 * (`8,188`, `47.05`). Ngày viết `30/12/2026` ở `vi`, `12/30/2026` ở `en`. Trang không tự gọi
 * `toLocaleString`: mỗi chỗ gõ cứng một tag là một chỗ lệch khỏi phần còn lại mà không ai phát
 * hiện, vì nó vẫn *chạy được*.
 */
import type { AssetLevel } from '../api/types';
import { DEFAULT_LOCALE, type Locale } from './index';

/** BCP-47 tag cho ngày giờ. Locale nội bộ là mã hai chữ; `Intl` cần tag đầy đủ. */
const INTL_TAG: Record<Locale, string> = {
    vi: 'vi-VN',
    en: 'en-US',
};

export function intlTag(locale: Locale): string {
    return INTL_TAG[locale] ?? INTL_TAG[DEFAULT_LOCALE];
}

/** Ô không có số, ở mọi trang và cả biểu đồ. Không bao giờ in 0 hay 50% thay cho nó. */
export const NO_VALUE = '\u2013';

/** Dấu trừ thật (U+2212), như bảng giá và biểu đồ. */
const MINUS = '\u2212';

/** Kiểu số chung; các hàm dưới vẫn nhận `locale` cùng chỗ với hàm ngày nhưng số không đổi theo nó. */
const write = (value: number, options?: Intl.NumberFormatOptions): string =>
    value.toLocaleString('en-US', options).replace('-', MINUS);

/** Số nguyên có phân cách hàng nghìn. */
export function formatCount(_locale: Locale, value: number): string {
    return write(value);
}

/** Số thập phân, tối đa `digits` chữ số sau dấu chấm. */
export function formatDecimal(_locale: Locale, value: number, digits = 2): string {
    return write(value, { maximumFractionDigits: digits });
}

/**
 * Số thập phân với **đúng** `digits` chữ số, kể cả khi phần lẻ là 0.
 *
 * Khác [`formatDecimal`] ở chỗ nó không rút gọn: một cột số đo xếp thẳng hàng chỉ thẳng hàng khi
 * mọi ô có cùng số chữ số. `12.3` và `12.30` nằm cạnh nhau trong cùng một cột là một bảng khó
 * đọc, và với một khoảng tin cậy thì nó còn gợi ý sai về độ chính xác.
 *
 * `null`/`undefined`/`NaN` trả về [`NO_VALUE`]: không có số thì nói là không có, không in `0.00`.
 */
export function formatFixed(_locale: Locale, value: number | null | undefined, digits = 2): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return NO_VALUE;
    return write(value, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
}

/**
 * Phần trăm từ một tỷ lệ (`0.0734` → `7.3%`).
 *
 * Nhân 100 ở đây chứ không ở chỗ gọi: nửa số chỗ gọi quên nhân là một lớp lỗi có thật, và nó
 * hiện ra dưới dạng một con số *trông hợp lý* nên không ai nghi ngờ.
 */
export function formatPercent(_locale: Locale, ratio: number, digits = 1): string {
    return `${write(ratio * 100, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    })}%`;
}

/**
 * Mốc ISO → chuỗi ISO theo giờ Việt Nam (UTC+7, không đổi giờ mùa); `null` khi không đọc được.
 *
 * Giờ Việt Nam chứ không giờ của máy chủ: trang được dựng ở máy chủ, và giờ thị trường là thứ
 * người đọc dùng để so ("đếm lúc 21:00, sau phiên chiều").
 */
function vietnamIso(iso: string): string | null {
    const at = Date.parse(iso);
    return Number.isNaN(at) ? null : new Date(at + 7 * 3_600_000).toISOString();
}

/** Mốc thời gian ISO → `02:01 31/12/2026` ở `vi`, `02:01 12/31/2026` ở `en`, giờ Việt Nam. */
export function formatDateTime(locale: Locale, iso: string | null | undefined): string | null {
    if (!iso) return null;
    const vn = vietnamIso(iso);
    return vn === null ? iso : `${vn.slice(11, 16)} ${formatSessionDate(locale, vn)}`;
}

/** Ngày hay mốc thời gian ISO → ngày đủ năm ở Việt Nam, viết như [`formatSessionDate`]. */
export function formatDate(locale: Locale, iso: string | null | undefined): string | null {
    if (!iso) return null;
    const vn = vietnamIso(iso);
    return vn === null ? iso : formatSessionDate(locale, vn);
}

// ── Định dạng bảng giá: chỉ hậu tố khối lượng đổi theo locale.

function boardScaled(value: number, level: AssetLevel): number {
    return level === 'STOCK' ? value / 1000 : value;
}

function boardFixed(value: number, level: AssetLevel): string {
    const scaled = boardScaled(value, level);
    // Cổ phiếu: không phân cách nghìn (47.05); chỉ số thì có (1,643.33).
    return write(scaled, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        useGrouping: level !== 'STOCK',
    });
}

export function formatBoardPrice(value: number | null, level: AssetLevel): string {
    if (value === null || !Number.isFinite(value)) return NO_VALUE;
    return boardFixed(value, level);
}

/** Có dấu: `+0.70`, `−0.70` (U+2212), `0.00`. */
export function formatBoardChange(value: number | null, level: AssetLevel): string {
    if (value === null || !Number.isFinite(value)) return NO_VALUE;
    const s = boardFixed(Math.abs(value), level);
    if (Number(s.replace(/,/g, '')) === 0) return s;
    return (value > 0 ? '+' : MINUS) + s;
}

export function formatBoardPct(ratio: number | null): string {
    if (ratio === null || !Number.isFinite(ratio)) return NO_VALUE;
    const s = Math.abs(ratio * 100).toFixed(2);
    if (Number(s) === 0) return '0.00%';
    return `${ratio > 0 ? '+' : MINUS}${s}%`;
}

export function formatBoardVolume(locale: Locale, v: number | null): string {
    if (v === null || !Number.isFinite(v)) return NO_VALUE;
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}${locale === 'vi' ? 'tr' : 'M'}`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(1)}${locale === 'vi' ? 'k' : 'K'}`;
    return String(Math.round(v));
}

/**
 * Ngày phiên ngắn cho trục và bảng lịch sử: `18/12` ở `vi`, `12/18` ở `en`. Ghép tay từ chuỗi
 * ISO chứ không qua `Intl`: ICU của Node in `vi-VN` thành `18-12`, trình duyệt in `18/12`.
 */
export function formatBoardDate(locale: Locale, iso: string): string {
    const m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return iso;
    return locale === 'en' ? `${m[1]}/${m[2]}` : `${m[2]}/${m[1]}`;
}

/** Ngày đủ năm từ chuỗi ISO, không đổi múi giờ: `30/12/2026` ở `vi`, `12/30/2026` ở `en`. */
export function formatSessionDate(locale: Locale, iso: string): string {
    const day = formatBoardDate(locale, iso);
    return day === iso ? iso : `${day}/${iso.slice(0, 4)}`;
}

/** Tên gọn cho hàng hẹp: bỏ phần pháp lý mà công ty nào cũng có; tên đủ để ở `title`. */
export function shortCompanyName(name: string): string {
    return name
        .replace(/^(Tổng )?Công ty (Cổ phần|CP|TNHH) (Tập đoàn )?/i, '')
        .replace(/^Ngân hàng (Thương mại Cổ phần|TMCP) /i, 'Ngân hàng ')
        .replace(/^Tập đoàn /i, '')
        .replace(/^[-–\s]+(Tổng Công ty )?/i, '')
        .replace(/ [-–] (Công ty (Cổ phần|CP)|CTCP)$/i, '');
}

/** Tên ngành quá dài cho cột hẹp; tên đủ để ở `title`. Tên khác giữ nguyên. */
const SHORT_SECTOR: Record<string, string> = {
    'Thực phẩm và đồ uống': 'Thực phẩm',
    'Tài nguyên Cơ bản': 'Tài nguyên cơ bản',
    'Hàng & Dịch vụ Công nghiệp': 'Công nghiệp',
    'Xây dựng và Vật liệu': 'Xây dựng',
    'Công nghệ Thông tin': 'Công nghệ',
    'Du lịch và Giải trí': 'Du lịch',
    'Điện, nước & xăng dầu khí đốt': 'Điện, nước',
    'Hàng cá nhân & Gia dụng': 'Hàng gia dụng',
    'Ô tô và phụ tùng': 'Ô tô',
};
export const shortSectorName = (name: string): string => SHORT_SECTOR[name] ?? name;

/** Xác suất làm tròn nguyên; không có thì [`NO_VALUE`], không bao giờ 50%. */
export function formatProbabilityInt(p: number | null): string {
    if (p === null || !Number.isFinite(p)) return NO_VALUE;
    // Chỉ 0 và 1 đúng nghĩa mới được đọc là chắc chắn; một dự báo 0.995 không phải "100%".
    const n = Math.round(p * 100);
    return `${p > 0 && p < 1 ? Math.min(99, Math.max(1, n)) : n}%`;
}
