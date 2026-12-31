// Dựng `Intl.NumberFormat` hay `DateTimeFormat` chậm mà mỗi khung hình đều cần: giữ lại theo locale
// và tuỳ chọn. Số khoá ít nên không giới hạn.
const numbers = new Map<string, NumberWriter>();
const dates = new Map<string, Intl.DateTimeFormat>();

export interface NumberWriter {
    format(value: number): string;
}

/** Hậu tố số viết gọn của tiếng Việt. */
const SHORT: Record<string, string> = { K: 'k', M: 'tr', B: 'tỷ', T: ' nghìn tỷ' };

/**
 * Số viết theo kiểu tiếng Anh ở mọi ngôn ngữ, dấu trừ U+2212; tiếng Việt chỉ khác hậu tố của số
 * viết gọn.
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
