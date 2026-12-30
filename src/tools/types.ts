/** Kiểu của "Hợp đồng API" lọc mã, kiểm thử và cảnh báo (kế hoạch 6a). JSON camelCase. */
import type { AlertCondition, Axis, Cell, LineGeometry, Report, Trade } from '@merix/analysis';
import type { BarWindow } from '../library/types';
import type { Params } from '../terminal/formula/protocol';

export type FormulaTarget = { versionId: number } | { source: string };

export interface ScanRequest {
    target: FormulaTarget;
    params: Params;
    timeframe: '1D' | '1W' | '1M';
    /** Thoả trong bao nhiêu nến gần nhất, 1–20. */
    within: number;
}

export type ScanFailure = 'HEAVY' | 'CRASHED' | 'FAILED' | 'UNAVAILABLE' | 'TOO_MANY_COLUMNS';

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
    /** Rỗng khi chưa `DONE`. `date`: nến thoả. */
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

export type StopReason = 'REMOVED' | 'FAILED' | 'DELISTED' | 'EXPIRED';

export interface AlertInput {
    symbol: string;
    kind: AlertKind;
    /** `null` khi `FORMULA`. */
    condition: AlertCondition | null;
    /** Đơn vị của biểu đồ. `INDICATOR`: `null` là so với giá đóng cửa. */
    level: number | null;
    priceBasis: string | null;
    geometry: LineGeometry | null;
    target: FormulaTarget | null;
    params: Params;
    plotId: string | null;
    label: string;
    repeat: boolean;
    expiresOn: string | null;
    message: string;
}

/**
 * Bật lại (`ACTIVE`) hay đổi mức, đổi điều kiện thì xét tiếp từ phiên mới nhất. `level` luôn đi kèm
 * `priceBasis` của nến mà người đặt đang nhìn: thiếu là `BASIS_CHANGED` với mã từng được điều chỉnh giá.
 */
export type AlertPatch = { state?: 'ACTIVE' | 'PAUSED' } & Partial<
    Pick<AlertInput, 'condition' | 'level' | 'priceBasis' | 'repeat' | 'expiresOn' | 'message'>
>;

export interface AlertView extends Omit<AlertInput, 'target' | 'geometry' | 'priceBasis'> {
    alertId: string;
    state: 'ACTIVE' | 'FIRED' | 'PAUSED' | 'STOPPED';
    stopReason: StopReason | null;
    checkedSession: string;
    waitingForPrices: boolean;
    indicator: { slug: string; version: string; name: string } | null;
    lastFire: {
        session: string;
        close: number;
        /** Mức hay giá trị của đường ở phiên ấy; của chỉ báo thì luôn là giá trị của nó. */
        level: number | null;
        /** Điều kiện và mức người dùng đặt lúc ấy; lần báo cũ không có `condition`. */
        condition?: AlertCondition | null;
        alertLevel?: number | null;
    } | null;
}

/**
 * Một lần báo. Xoá cảnh báo thì các lần báo của nó cũng mất, nên mã và mô tả tra được trong danh sách
 * cảnh báo.
 */
export interface AlertFire extends NonNullable<AlertView['lastFire']> {
    alertId: string;
}
