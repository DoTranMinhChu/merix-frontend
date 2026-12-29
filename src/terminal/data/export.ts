/**
 * Dựa trên broker_intelligence `frontend/src/data/export.ts` (`750b1eb`); đã sửa: chỉ nến ngày
 * (ngày theo UTC+7), tiêu đề chữ thường, cột chỉ báo truyền rời, thêm lượt xuất nến đang thấy.
 */
import type { Locale } from '@core/i18n';
import type { CellReadout, ChartCell } from '../chartCell';
import type { TerminalT } from '../i18n';
import { lineNames } from '../indicators/lines';
import type { ChartSlot } from '../workspace/storage';
import { download } from '../watchlist/io';
import { dayOf } from './merixBars';

export interface CsvRow {
    readonly time: number;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume?: number;
}
export interface CsvColumn {
    readonly name: string;
    readonly values: readonly (number | null)[];
}

/** A field, quoted only when it would otherwise break the file. */
const csvField = (value: string): string =>
    /[",\n]/u.test(value) ? `"${value.replace(/"/gu, '""')}"` : value;

/** Missing is written as nothing, never as zero. */
const csvNumber = (value: number | null | undefined): string =>
    value === null || value === undefined || !Number.isFinite(value) ? '' : String(value);

export function barsToCsv(rows: readonly CsvRow[], columns: readonly CsvColumn[]): string {
    // Tên chỉ báo có thể do người lạ đặt: bảng tính coi ô mở đầu bằng các dấu này là công thức.
    const names = columns.map(({ name }) => name.replace(/^[=+\-@]/u, "'$&"));
    const header = ['date', 'open', 'high', 'low', 'close', 'volume', ...names]
        .map(csvField)
        .join(',');
    const lines = rows.map((row, i) =>
        [
            dayOf(row.time),
            ...[row.open, row.high, row.low, row.close, row.volume].map(csvNumber),
            ...columns.map((column) => csvNumber(column.values[i])),
        ].join(','),
    );
    return [header, ...lines].join('\n');
}

/** `SYMBOL_TF_YYYYMMDD.csv`, theo ngày hôm nay ở Việt Nam. */
export function csvFileName(symbol: string, timeframe: string, now: number): string {
    return `${symbol}_${timeframe}_${dayOf(now).replaceAll('-', '')}.csv`;
}

/** Tải xuống CSV các nến đang thấy của ô, cùng cột chỉ báo; `false` khi không có nến nào. */
export function exportVisible(
    cell: ChartCell,
    slot: ChartSlot,
    locale: Locale,
    t: TerminalT,
): boolean {
    const count = cell.chart.barCount();
    if (count === 0) return false;
    // Nến có tâm nằm trong khung, như `visibleTimeRange` của ô.
    const range = cell.chart.timeScale().visibleLogicalRange();
    const from = Math.max(0, Math.ceil(range.from));
    const to = Math.min(count - 1, Math.floor(range.to));
    const readouts: CellReadout[] = [];
    for (let i = from; i <= to; i++) readouts.push(cell.readout(i));
    if (readouts.length === 0) return false;
    // Khối lượng đã là cột riêng.
    const columns = slot.indicators
        .filter((inst) => inst.defId !== 'volume' && !inst.hidden)
        .flatMap((inst) => {
            const readings = readouts.map((r) => r.indicators.find((row) => row.id === inst.id));
            return lineNames(inst, readings[0]?.values ?? [], locale, t).map((name, line) => ({
                name,
                values: readings.map((each) => each?.values[line]?.value ?? null),
            }));
        });
    const csv = barsToCsv(
        readouts.map((r) => r.bar!),
        columns,
    );
    download(csvFileName(slot.symbol, slot.timeframe, Date.now()), csv, 'text/csv;charset=utf-8');
    return true;
}
