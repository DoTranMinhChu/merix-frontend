/**
 * Mười một điều kiện có sẵn của trang Lọc mã. Mỗi điều kiện chọn mã từ bảng giá tính sẵn và nói con số
 * nào quyết định; số viết thế nào và biểu đồ bật chỉ báo gì cũng ở đây. Chỉ máy chủ dùng.
 */
import type { BoardItem } from '@core/api/marketBoard';
import type { PageKey } from '@core/i18n/page';
import { netFlow, signClass } from '@modules/workspace/board/boardTable';

const NONE = '–';

/** `1.23` là `+1.2%`. */
function percent(points: number | null): string {
    if (points === null) return NONE;
    const tenths = Math.round(points * 10);
    const text = `${(Math.abs(tenths) / 10).toFixed(1)}%`;
    return tenths > 0 ? `+${text}` : tenths < 0 ? `\u2212${text}` : text;
}

/** Con số quyết định của một điều kiện. */
interface Figure {
    readonly head: PageKey;
    /** `volume`: trang tự viết, kèm dấu bùng nổ và chữ rút gọn cho điện thoại. */
    write(item: BoardItem): { text: string; tone?: string } | 'volume';
}
const rsi: Figure = {
    head: 'screen.head.rsi',
    // Một chữ số lẻ: 29.88 làm tròn thành 30 thì trái với "dưới 30".
    write: ({ rsi14 }) => ({ text: rsi14 === null ? NONE : rsi14.toFixed(1) }),
};
const average = (head: PageKey): Figure => ({
    head,
    write: ({ sma20GapPct }) => ({ text: percent(sma20GapPct) }),
});
const month: Figure = {
    head: 'board.head.month',
    write: ({ monthPct }) => ({ text: percent(monthPct), tone: signClass(monthPct) }),
};
const volume: Figure = { head: 'board.head.volume', write: () => 'volume' };
const foreign: Figure = {
    head: 'screen.head.net',
    write: ({ foreignNetVnd }) => netFlow(foreignNetVnd),
};

/** Từ mức này khối ngoại mua hay bán ròng là đáng kể: 5 tỷ đồng. */
const LARGE_NET = 5e9;

export interface Condition {
    readonly id: string;
    readonly name: PageKey;
    test(item: BoardItem): boolean;
    readonly figure: Figure;
    /** Chỉ báo dựng sẵn bật tạm trên biểu đồ, cách nhau một dấu cách. */
    readonly indicators?: 'rsi' | 'sma' | 'volume volumeMa';
}

/** Từng nhóm, theo thứ tự trên trang. */
export const GROUPS: readonly { readonly name: PageKey; readonly items: readonly Condition[] }[] = [
    {
        name: 'screen.group.momentum',
        items: [
            {
                id: 'rsi30',
                name: 'screen.rsi30',
                test: ({ rsi14 }) => rsi14 !== null && rsi14 < 30,
                figure: rsi,
                indicators: 'rsi',
            },
            {
                id: 'rsi70',
                name: 'screen.rsi70',
                test: ({ rsi14 }) => rsi14 !== null && rsi14 > 70,
                figure: rsi,
                indicators: 'rsi',
            },
        ],
    },
    {
        name: 'screen.group.trend',
        items: [
            {
                id: 'vuot',
                name: 'screen.vuot',
                test: ({ sma20Cross }) => sma20Cross === 'UP',
                figure: average('screen.head.above'),
                indicators: 'sma',
            },
            {
                id: 'roi',
                name: 'screen.roi',
                test: ({ sma20Cross }) => sma20Cross === 'DOWN',
                figure: average('screen.head.below'),
                indicators: 'sma',
            },
            {
                id: 'dinh',
                name: 'screen.dinh',
                test: ({ atYearHigh }) => atYearHigh,
                figure: month,
            },
            {
                id: 'day',
                name: 'screen.day',
                test: ({ atYearLow }) => atYearLow,
                figure: month,
            },
        ],
    },
    {
        name: 'screen.group.flow',
        items: [
            {
                id: 'kl',
                name: 'screen.kl',
                test: ({ volumeRatio }) => (volumeRatio ?? 0) >= 2,
                figure: volume,
                indicators: 'volume volumeMa',
            },
            {
                id: 'mua',
                name: 'screen.mua',
                test: ({ foreignNetVnd }) => (foreignNetVnd ?? 0) >= LARGE_NET,
                figure: foreign,
            },
            {
                id: 'ban',
                name: 'screen.ban',
                test: ({ foreignNetVnd }) => (foreignNetVnd ?? 0) <= -LARGE_NET,
                figure: foreign,
            },
        ],
    },
    {
        name: 'screen.group.limits',
        items: [
            {
                id: 'tran',
                name: 'screen.tran',
                test: ({ tone }) => tone === 'CEILING',
                figure: volume,
            },
            {
                id: 'san',
                name: 'screen.san',
                test: ({ tone }) => tone === 'FLOOR',
                figure: volume,
            },
        ],
    },
];
export const CONDITIONS = GROUPS.flatMap(({ items }) => items);
/** Điều kiện của trang khi địa chỉ không nói gì. */
export const DEFAULT_CONDITION = 'kl';
/** Mục "Điều kiện của tôi". */
export const MINE = 'mine';

/** Các mã thoả, giữ thứ tự của bảng giá (giá trị giao dịch giảm dần). */
export const matches = (condition: Condition, items: readonly BoardItem[]): BoardItem[] =>
    items.filter((item) => condition.test(item));

export const conditionOf = (asked: string | null): string =>
    asked === MINE || CONDITIONS.some(({ id }) => id === asked) ? asked! : DEFAULT_CONDITION;
