// Dựng một `Intl.NumberFormat`/`DateTimeFormat` tốn hàng chục µs, mà trục giá, trục thời gian và
// nhãn đọc lại vẽ mỗi khung hình khi kéo: giữ lại theo locale và tuỳ chọn. Số khoá ít (vài locale,
// số chữ số thập phân 0–20, vài múi giờ) nên không cần giới hạn.
const numbers = new Map<string, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();

export function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
    const key = locale + JSON.stringify(options);
    let format = numbers.get(key);
    if (format === undefined) {
        format = new Intl.NumberFormat(locale, options);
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
