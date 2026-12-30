// Dựng một `Intl.NumberFormat`/`DateTimeFormat` tốn hàng chục µs, mà trục giá, trục thời gian và
// nhãn đọc lại vẽ mỗi khung hình khi kéo: giữ lại theo locale và tuỳ chọn. Số khoá ít (vài locale,
// số chữ số thập phân 0–20, vài múi giờ) nên không cần giới hạn.
const numbers = new Map<string, NumberWriter>();
const dates = new Map<string, Intl.DateTimeFormat>();

export interface NumberWriter {
    format(value: number): string;
}

/** Hậu tố của bản tiếng Việt, viết liền: `3.8tr`, `420k`. */
const SHORT: Record<string, string> = { K: 'k', M: 'tr', B: 'tỷ', T: ' nghìn tỷ' };

/**
 * Số viết một kiểu ở mọi nơi, như bảng giá: `44.60`, `1,574.46`, dấu trừ U+2212. Tiếng Việt chỉ khác
 * ở hậu tố của số viết gọn. Ngày (`dateFormat`) vẫn theo ngôn ngữ.
 */
export function numberFormat(locale: string, options: Intl.NumberFormatOptions): NumberWriter {
    const key = locale + JSON.stringify(options);
    let format = numbers.get(key);
    if (format === undefined) {
        const vi = locale.toLowerCase().startsWith('vi');
        const plain = new Intl.NumberFormat(vi ? 'en-US' : locale, options);
        format = {
            format(value) {
                const text = plain.format(value).replace('-', '\u2212');
                return vi ? text.replace(/[KMBT]$/, (unit) => SHORT[unit]!) : text;
            },
        };
        numbers.set(key, format);
    }
    return format;
}

export function dateFormat(
    locale: string,
    options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
    const key = locale + JSON.stringify(options);
    let format = dates.get(key);
    if (format === undefined) {
        format = new Intl.DateTimeFormat(locale, options);
        dates.set(key, format);
    }
    return format;
}
