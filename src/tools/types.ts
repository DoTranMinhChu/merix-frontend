/** Kiểu của "Hợp đồng API" lọc mã, kiểm thử và cảnh báo (kế hoạch 6a). JSON camelCase. */
import type { Axis, Cell, Report, Trade } from '@merix/analysis';
import type { Params } from '../terminal/formula/protocol';

export type FormulaTarget = { versionId: number } | { source: string };
/** Công thức làm được gì: `filter()`, `column()`, `buy()`, `sell()`. */
export type Signal = 'FILTER' | 'COLUMN' | 'BUY' | 'SELL';

export interface ScanRequest {
    target: FormulaTarget;
    params: Params;
    timeframe: '1D' | '1W' | '1M';
    /** Thoả trong bao nhiêu nến gần nhất, 1–20. */
    within: number;
}

export type ScanFailure = 'HEAVY' | 'CRASHED' | 'FAILED' | 'UNAVAILABLE';

export interface ScanStatus {
    scanId: string;
    state: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';
    ahead: number;
    done: number;
    total: number;
    reason: ScanFailure | null;
    /** Phiên mới nhất của thị trường. */
    session: string | null;
    /** Số mã đã có phiên đó. */
    current: number;
    columns: { name: string; format: string; decimals: number | null; align: 'left' | 'right' }[];
    /** Chỉ có khi `DONE`. `date`: nến thoả. */
    rows: {
        symbol: string;
        date: string;
        close: number;
        volume: number | null;
        values: (number | null)[];
    }[];
    /** `quiet`: lâu không giao dịch; `adjusting`: đang tính lại giá. */
    skipped: { quiet: number; adjusting: number };
    failed: number;
}

export interface TestRules {
    /** Đồng; `Rules` của `@merix/analysis` tính bằng nghìn đồng. */
    capital: number;
    size: number;
    fee: number;
    tax: number;
    slippage: number;
}

/** Khoảng nến biểu đồ đang có. Máy chủ tự đọc nến; không bao giờ gửi nến lên. */
export interface BarWindow {
    symbol: string;
    timeframe: string;
    from: string;
    to: string;
    priceBasis: string | null;
}

export interface TestRequest {
    window: BarWindow;
    params: Params;
    rules: TestRules;
    from: string;
    /** `null`: một lần kiểm thử, không dò tham số. */
    grid: readonly Axis[] | null;
}

export type TestReply =
    | { kind: 'test'; report: Report; trades: Trade[] }
    /** `split`: phiên đầu của phần kiểm lại. */
    | { kind: 'sweep'; split: string; cells: Cell[] };

export type AlertKind = 'PRICE' | 'DRAWING' | 'INDICATOR' | 'FORMULA';
export type AlertCondition = 'CROSS' | 'CROSS_UP' | 'CROSS_DOWN' | 'ABOVE' | 'BELOW';
export type StopReason = 'REMOVED' | 'FAILED' | 'DELISTED' | 'EXPIRED';

export interface AlertInput {
    symbol: string;
    kind: AlertKind;
    /** `null` khi `FORMULA`. */
    condition: AlertCondition | null;
    /** Đơn vị của biểu đồ. `INDICATOR`: `null` là so với giá đóng cửa. */
    level: number | null;
    priceBasis: string | null;
    geometry: {
        readonly anchors: readonly { readonly time: number; readonly price: number }[];
        readonly flat: boolean;
        readonly log: boolean;
    } | null;
    target: FormulaTarget | null;
    params: Params;
    plotId: string | null;
    label: string;
    repeat: boolean;
    expiresOn: string | null;
    message: string;
}

/** Bật lại (`ACTIVE`) thì xét tiếp từ phiên mới nhất. */
export type AlertPatch = { state?: 'ACTIVE' | 'PAUSED' } & Partial<
    Pick<AlertInput, 'condition' | 'level' | 'repeat' | 'expiresOn' | 'message'>
>;

export interface AlertView extends Omit<AlertInput, 'target' | 'geometry' | 'priceBasis'> {
    alertId: string;
    state: 'ACTIVE' | 'FIRED' | 'PAUSED' | 'STOPPED';
    stopReason: StopReason | null;
    checkedSession: string;
    waitingForPrices: boolean;
    indicator: { slug: string; version: string; name: string } | null;
    lastFire: { session: string; close: number; level: number | null } | null;
}

/**
 * Một lần báo. Hợp đồng chưa ghi kiểu này: đây là `lastFire` kèm mã cảnh báo. Xoá cảnh báo thì các
 * lần báo của nó cũng mất, nên mã và mô tả tra được trong danh sách cảnh báo.
 */
export interface AlertFire extends NonNullable<AlertView['lastFire']> {
    alertId: string;
}
