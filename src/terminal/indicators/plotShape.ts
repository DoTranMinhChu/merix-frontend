import type { PlotShape } from '@merix/chart';
import type { PlotKind } from '@merix/formula';

/**
 * `candles` không có hình tương ứng trong engine nên vẽ thành đường. `none` chỉ hiện ở cửa sổ dữ
 * liệu, không vẽ.
 */
export const SHAPE_FOR: Record<PlotKind, PlotShape | 'line' | 'area' | null> = {
    line: 'line',
    stepLine: 'stepLine',
    histogram: 'histogram',
    columns: 'columns',
    area: 'area',
    dots: 'dots',
    cross: 'cross',
    candles: 'line',
    none: null,
};
