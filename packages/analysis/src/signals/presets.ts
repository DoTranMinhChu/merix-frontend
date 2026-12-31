export type PresetId = 'rsiBelow' | 'rsiAbove' | 'aboveSma' | 'belowSma' | 'volumeSpike';

/**
 * `volumeSpike`: trung bình 20 phiên tính cả phiên đang xét, nên tỉ số không thể tới 20; trần 10
 * giữ số chọn được có thể xảy ra.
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

export interface PresetFrame {
    readonly timeframe: '1D' | '1W' | '1M';
    /** Số nến gần nhất được xét. */
    readonly within: number;
}

/** Số nến ít nhất ở mỗi khung khi máy chủ tính trên 1.500 phiên. */
const BARS = { '1D': 1_500, '1W': 300, '1M': 70 } as const;

const isAverage = (id: PresetId) => id === 'aboveSma' || id === 'belowSma';

/** Đường trung bình dài hơn số nến thì không mã nào có giá trị. */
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

/** Số ngoài giới hạn thì báo `RangeError`, không kéo về giới hạn. */
export function presetSource(id: PresetId, value: number, frame: PresetFrame): string {
    const preset = PRESETS.find((item) => item.id === id);
    if (preset === undefined) throw new RangeError(`unknown preset: ${id}`);
    const { min } = preset;
    const max = presetMax(id, frame);
    // `Number.isFinite` chặn cả `null` và chuỗi từ một ô nhập bị xoá.
    if (!Number.isFinite(value) || value < min || value > max)
        throw new RangeError(`${id} must be between ${min} and ${max}`);
    if (isAverage(id) && !Number.isInteger(value))
        throw new RangeError(`${id} must be a whole number of bars`);
    return `indicator("Screener")\n${BODIES[id](value)}`;
}
