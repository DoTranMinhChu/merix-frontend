/**
 * Lọc câu trả lời của lọc mã, kiểm thử và cảnh báo trước khi gửi cho trình duyệt: lớp chặn thứ hai
 * cho công thức ẩn, phòng khi backend trả thừa mã nguồn, dãy tín hiệu hay lệnh của từng tổ hợp.
 */
import type { Cell, Report, Trade } from '@merix/analysis';
import type { AlertFire, AlertView, ScanStatus, TestReply } from '../../tools/types';
import { pick, type ShapeOf } from './pick';

const SCAN = {
    scanId: null,
    state: null,
    ahead: null,
    done: null,
    total: null,
    reason: null,
    session: null,
    current: null,
    columns: {
        name: null,
        format: null,
        decimals: null,
        align: null,
    } satisfies ShapeOf<ScanStatus['columns'][number]>,
    rows: {
        symbol: null,
        date: null,
        close: null,
        volume: null,
        values: null,
    } satisfies ShapeOf<ScanStatus['rows'][number]>,
    skipped: { quiet: null, adjusting: null } satisfies ShapeOf<ScanStatus['skipped']>,
    failed: null,
} satisfies ShapeOf<ScanStatus>;

const REPORT = {
    trades: null,
    openProfit: null,
    totalReturn: null,
    holdReturn: null,
    winRate: null,
    profitFactor: null,
    maxDrawdown: null,
    cagr: null,
    sharpe: null,
    missed: { locked: null, noTrading: null, tooSmall: null } satisfies ShapeOf<Report['missed']>,
    filledOpens: null,
} satisfies ShapeOf<Report>;

const TEST = {
    test: {
        kind: null,
        report: REPORT,
        trades: {
            entryTime: null,
            entryPrice: null,
            exitTime: null,
            exitPrice: null,
            quantity: null,
            profit: null,
            open: null,
        } satisfies ShapeOf<Trade>,
    } satisfies ShapeOf<Extract<TestReply, { kind: 'test' }>>,
    sweep: {
        kind: null,
        split: null,
        cells: {
            params: 'params',
            train: REPORT,
            check: REPORT,
            failure: null,
        } satisfies ShapeOf<Cell>,
    } satisfies ShapeOf<Extract<TestReply, { kind: 'sweep' }>>,
};

const FIRE = {
    session: null,
    close: null,
    level: null,
    condition: null,
    alertLevel: null,
} satisfies ShapeOf<NonNullable<AlertView['lastFire']>>;

const ALERT = {
    alertId: null,
    symbol: null,
    kind: null,
    condition: null,
    level: null,
    params: 'params',
    plotId: null,
    label: null,
    repeat: null,
    expiresOn: null,
    message: null,
    state: null,
    stopReason: null,
    checkedSession: null,
    waitingForPrices: null,
    indicator: { slug: null, version: null, name: null } satisfies ShapeOf<
        NonNullable<AlertView['indicator']>
    >,
    lastFire: FIRE,
} satisfies ShapeOf<AlertView>;

/** Chưa xong thì không có dòng nào, dù backend có gửi. */
export function pickScan(data: unknown): unknown {
    const scan = pick(data, SCAN) as Partial<ScanStatus> | null;
    return scan && scan.state !== 'DONE' ? { ...scan, rows: [] } : scan;
}

/** `null` khi không phải một lần kiểm thử hay một lượt dò. */
export function pickTest(data: unknown): unknown {
    const kind = (data as { kind?: unknown } | null)?.kind;
    return kind === 'test' || kind === 'sweep' ? pick(data, TEST[kind]) : null;
}

/** Một cảnh báo, hay cả danh sách. */
export const pickAlerts = (data: unknown): unknown => pick(data, ALERT);
export const pickFires = (data: unknown): unknown =>
    pick(data, { alertId: null, ...FIRE } satisfies ShapeOf<AlertFire>);
