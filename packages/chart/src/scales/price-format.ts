/** Số chữ số thập phân tối đa khi in giá. */
const MAX_DECIMALS = 8;

/**
 * Theo độ chính xác, hoặc nhiều hơn khi chính giá có nhiều chữ số hơn, để không làm tròn dữ liệu.
 * Mức do biểu đồ tự tính thì không qua hàm này.
 */
export function priceDecimals(price: number, precision: number): number {
    if (!Number.isFinite(price)) return precision;
    for (let decimals = precision; decimals < MAX_DECIMALS; decimals += 1) {
        const scaled = price * 10 ** decimals;
        // Bù sai số nhị phân: 1312 * 0.1 ra 131.20000000000002 mà vẫn nằm trên lưới 0.1.
        const tolerance = Math.max(1e-7, Math.abs(scaled) * 1e-12);
        if (Math.abs(scaled - Math.round(scaled)) < tolerance) return decimals;
    }
    return MAX_DECIMALS;
}
