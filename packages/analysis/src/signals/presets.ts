export type PresetId = 'rsiBelow' | 'rsiAbove' | 'aboveSma' | 'belowSma' | 'volumeSpike';

/**
 * Các mẫu lọc sẵn: một công thức cố định với một con số người dùng chọn. Chu kỳ của đường trung
 * bình (`aboveSma`, `belowSma`) phải là số nguyên.
 *
 * Khối lượng trung bình tính cả phiên đang xét, nên một phiên không thể gấp 20 lần trung bình 20
 * phiên: trần 10 để số nào chọn được cũng có thể xảy ra.
 */
export const PRESETS: readonly {
    readonly id: PresetId;
    readonly defaultValue: number;
    readonly min: number;
    readonly max: number;
}[] = [
    { id: 'rsiBelow', defaultValue: 30, min: 1, max: 99 },
    { id: 'rsiAbove', defaultValue: 70, min: 1, max: 99 },
    { id: 'aboveSma', defaultValue: 20, min: 2, max: 200 },
    { id: 'belowSma', defaultValue: 20, min: 2, max: 200 },
    { id: 'volumeSpike', defaultValue: 2, min: 1, max: 10 },
];

/** Các nến mà một lượt lọc xét. */
export interface PresetFrame {
    readonly timeframe: '1D' | '1W' | '1M';
    /** Xét trong ngần này nến gần nhất. */
    readonly within: number;
}

/** Máy chủ tính mỗi mã trên 1.500 phiên gần nhất: ít nhất ngần này nến ở mỗi khung. */
const BARS = { '1D': 1_500, '1W': 300, '1M': 70 } as const;

const isAverage = (id: PresetId) => id === 'aboveSma' || id === 'belowSma';

/**
 * Số lớn nhất dùng được ở các nến ấy. Đường trung bình dài hơn thì không mã nào có giá trị, và bảng sẽ
 * nói là không mã nào thoả.
 */
export function presetMax(id: PresetId, { timeframe, within }: PresetFrame): number {
    const { max } = PRESETS.find((item) => item.id === id)!;
    return isAverage(id) ? Math.min(max, BARS[timeframe] - within + 1) : max;
}

const BODIES: Readonly<Record<PresetId, (value: number) => string>> = {
    rsiBelow: (value) => `filter(rsi(close, 14) < ${value})\ncolumn("RSI", rsi(close, 14))\n`,
    rsiAbove: (value) => `filter(rsi(close, 14) > ${value})\ncolumn("RSI", rsi(close, 14))\n`,
    aboveSma: (value) => `filter(close > sma(close, ${value}))\ncolumn("Close", close)\n`,
    belowSma: (value) => `filter(close < sma(close, ${value}))\ncolumn("Close", close)\n`,
    volumeSpike: (value) =>
        `filter(volume > sma(volume, 20) * ${value})\ncolumn("Volume", volume)\n`,
};

/**
 * Công thức của một mẫu với con số đã chọn. Số ngoài giới hạn thì báo `RangeError`, không tự kéo về:
 * người dùng sẽ đọc kết quả của một con số họ không chọn.
 */
export function presetSource(id: PresetId, value: number, frame: PresetFrame): string {
    const preset = PRESETS.find((item) => item.id === id);
    if (preset === undefined) throw new RangeError(`unknown preset: ${id}`);
    const { min } = preset;
    const max = presetMax(id, frame);
    // `Number.isFinite` chặn cả `null` và chuỗi, là thứ một ô nhập bị xoá có thể gửi tới.
    if (!Number.isFinite(value) || value < min || value > max)
        throw new RangeError(`${id} must be between ${min} and ${max}`);
    if (isAverage(id) && !Number.isInteger(value))
        throw new RangeError(`${id} must be a whole number of bars`);
    return `indicator("Screener")\n${BODIES[id](value)}`;
}
