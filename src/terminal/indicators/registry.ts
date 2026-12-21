// Dựa trên broker_intelligence `frontend/src/indicators/registry.ts` (`750b1eb`); đã sửa: 30 mục của
// MERIX (bỏ 4 mục `legacy` và VWAP; thêm Khối lượng, CMF, Envelope, Aroon, Stochastic RSI), bỏ
// `placement`, `alert`, `intradayOnly` và chỉ báo tự viết, `labelKey` theo catalog terminal.
import type { TerminalKey } from '../i18n/vi';
import {
    AROON,
    ATR,
    BOLLINGER,
    CCI,
    CMF,
    DIRECTIONAL,
    DONCHIAN,
    emaFormula,
    ENVELOPE,
    ICHIMOKU,
    KELTNER,
    MACD,
    MFI,
    MOMENTUM,
    MOVING_AVERAGES,
    OBV,
    PARABOLIC_SAR,
    PIVOTS,
    ROC,
    rsiFormula,
    smaFormula,
    STDEV,
    STOCH_RSI,
    STOCHASTIC,
    SUPERTREND,
    VOLUME_MA,
    VOLUME_PROFILE,
    WILDERS,
    WILLIAMS_R,
} from './catalogue';

export type BuiltinId =
    | 'volume'
    | 'volumeMa'
    | 'obv'
    | 'mfi'
    | 'cmf'
    | 'vpvr'
    | 'sma'
    | 'ema'
    | 'wma'
    | 'wilders'
    | 'envelope'
    | 'ichimoku'
    | 'supertrend'
    | 'sar'
    | 'adx'
    | 'aroon'
    | 'pivots'
    | 'rsi'
    | 'macd'
    | 'stochastic'
    | 'stochRsi'
    | 'roc'
    | 'momentum'
    | 'cci'
    | 'willr'
    | 'bbands'
    | 'atr'
    | 'stdev'
    | 'donchian'
    | 'keltner';

/** Các thẻ của trình duyệt chỉ báo (khoá `indicators.tab.<nhóm>`). */
export type IndicatorCategory = 'trend' | 'momentum' | 'volatility' | 'volume';

export interface IndicatorDef {
    readonly id: BuiltinId;
    /** Luôn là `indicator.<id>`. */
    readonly labelKey: TerminalKey;
    /** Tên tắt trên chú giải ("SMA"), không dịch. */
    readonly short: string;
    readonly category: IndicatorCategory;
    /** Màu ô mẫu ở dòng trình duyệt; màu từng đường do công thức chọn. */
    readonly color: string;
    /** `null`: Khối lượng, engine tự vẽ bằng `addVolumePane`. */
    readonly source: string | null;
    /** Input có giá trị hiện sau tên tắt: `['length']` cho "SMA 20". */
    readonly argsInShort?: readonly string[];
    /** Thêm vào khi chưa chọn khung thì vào khung khối lượng (Vol MA). */
    readonly onVolume?: true;
    /** Engine vẽ hồ sơ khối lượng; công thức chỉ khai báo input (VPVR). */
    readonly volumeProfile?: true;
}

type Entry = Omit<IndicatorDef, 'labelKey'>;

// Thứ tự là thứ tự hiện trong trình duyệt: theo nhóm, nhóm khối lượng trước.
const ENTRIES = [
    { id: 'volume', short: '', category: 'volume', color: '#16c784', source: null },
    {
        id: 'volumeMa',
        short: 'Vol MA',
        category: 'volume',
        color: '#F59E0B',
        source: VOLUME_MA,
        argsInShort: ['length'],
        onVolume: true,
    },
    { id: 'obv', short: 'OBV', category: 'volume', color: '#38BDF8', source: OBV },
    {
        id: 'mfi',
        short: 'MFI',
        category: 'volume',
        color: '#A78BFA',
        source: MFI,
        argsInShort: ['length'],
    },
    {
        id: 'cmf',
        short: 'CMF',
        category: 'volume',
        color: '#2DD4BF',
        source: CMF,
        argsInShort: ['length'],
    },
    {
        id: 'vpvr',
        short: 'VPVR',
        category: 'volume',
        color: '#3B82F6',
        source: VOLUME_PROFILE,
        argsInShort: ['rows'],
        volumeProfile: true,
    },
    {
        id: 'sma',
        short: 'SMA',
        category: 'trend',
        color: '#60A5FA',
        source: smaFormula(20, '#60A5FA'),
        argsInShort: ['length'],
    },
    {
        id: 'ema',
        short: 'EMA',
        category: 'trend',
        color: '#FBBF24',
        source: emaFormula(20, '#FBBF24'),
        argsInShort: ['length'],
    },
    {
        id: 'wma',
        short: 'WMA',
        category: 'trend',
        color: '#38BDF8',
        source: MOVING_AVERAGES,
        argsInShort: ['length'],
    },
    {
        id: 'wilders',
        short: 'Wilders',
        category: 'trend',
        color: '#F97316',
        source: WILDERS,
        argsInShort: ['length'],
    },
    {
        id: 'envelope',
        short: 'Env',
        category: 'trend',
        color: '#60A5FA',
        source: ENVELOPE,
        argsInShort: ['length', 'percent'],
    },
    {
        id: 'ichimoku',
        short: 'Ichimoku',
        category: 'trend',
        color: '#2962FF',
        source: ICHIMOKU,
        argsInShort: ['conversion', 'base', 'spanLength', 'displacement'],
    },
    {
        id: 'supertrend',
        short: 'SuperTrend',
        category: 'trend',
        color: '#22C55E',
        source: SUPERTREND,
        argsInShort: ['length', 'factor'],
    },
    {
        id: 'sar',
        short: 'SAR',
        category: 'trend',
        color: '#F472B6',
        source: PARABOLIC_SAR,
        argsInShort: ['start', 'increment', 'maximum'],
    },
    {
        id: 'adx',
        short: 'ADX',
        category: 'trend',
        color: '#FBBF24',
        source: DIRECTIONAL,
        argsInShort: ['length'],
    },
    {
        id: 'aroon',
        short: 'Aroon',
        category: 'trend',
        color: '#22C55E',
        source: AROON,
        argsInShort: ['length'],
    },
    { id: 'pivots', short: 'Pivots', category: 'trend', color: '#FBBF24', source: PIVOTS },
    {
        id: 'rsi',
        short: 'RSI',
        category: 'momentum',
        // Màu RSI 14 của trang mã từ 1a, để trang mã không đổi màu khi chuyển sang danh mục này.
        color: '#22C7E5',
        source: rsiFormula(14, '#22C7E5'),
        argsInShort: ['length'],
    },
    {
        id: 'macd',
        short: 'MACD',
        category: 'momentum',
        color: '#60A5FA',
        source: MACD,
        argsInShort: ['fast', 'slow', 'smoothing'],
    },
    {
        id: 'stochastic',
        short: 'Stoch',
        category: 'momentum',
        color: '#60A5FA',
        source: STOCHASTIC,
        argsInShort: ['k', 'd', 'smoothing'],
    },
    {
        id: 'stochRsi',
        short: 'Stoch RSI',
        category: 'momentum',
        color: '#60A5FA',
        source: STOCH_RSI,
        argsInShort: ['rsiLength', 'stochLength', 'k', 'd'],
    },
    {
        id: 'roc',
        short: 'ROC',
        category: 'momentum',
        color: '#22C55E',
        source: ROC,
        argsInShort: ['length'],
    },
    {
        id: 'momentum',
        short: 'Momentum',
        category: 'momentum',
        color: '#A78BFA',
        source: MOMENTUM,
        argsInShort: ['length'],
    },
    {
        id: 'cci',
        short: 'CCI',
        category: 'momentum',
        color: '#2DD4BF',
        source: CCI,
        argsInShort: ['length'],
    },
    {
        id: 'willr',
        short: '%R',
        category: 'momentum',
        color: '#60A5FA',
        source: WILLIAMS_R,
        argsInShort: ['length'],
    },
    {
        id: 'bbands',
        short: 'BB',
        category: 'volatility',
        color: '#60A5FA',
        source: BOLLINGER,
        argsInShort: ['length', 'deviations'],
    },
    {
        id: 'atr',
        short: 'ATR',
        category: 'volatility',
        color: '#FBBF24',
        source: ATR,
        argsInShort: ['length'],
    },
    {
        id: 'stdev',
        short: 'StDev',
        category: 'volatility',
        color: '#2DD4BF',
        source: STDEV,
        argsInShort: ['length'],
    },
    {
        id: 'donchian',
        short: 'DC',
        category: 'volatility',
        color: '#60A5FA',
        source: DONCHIAN,
        argsInShort: ['length'],
    },
    {
        id: 'keltner',
        short: 'KC',
        category: 'volatility',
        color: '#60A5FA',
        source: KELTNER,
        argsInShort: ['length', 'multiplier'],
    },
] as const satisfies readonly Entry[];

/** 30 chỉ báo dựng sẵn. `labelKey` suy từ id, nên id thiếu khoá catalog là lỗi kiểu. */
export const BUILTINS: readonly IndicatorDef[] = ENTRIES.map((entry) => ({
    ...entry,
    labelKey: `indicator.${entry.id}` satisfies TerminalKey,
}));

export function builtinById(id: string): IndicatorDef | undefined {
    return BUILTINS.find((def) => def.id === id);
}

export function isBuiltinId(v: unknown): v is BuiltinId {
    return typeof v === 'string' && builtinById(v) !== undefined;
}
