import type { EpochMs } from '../types.js';

/** Theo thời điểm và giá, không bao giờ theo px. */
export interface DrawingAnchor {
    readonly time: EpochMs;
    readonly price: number;
}

/** Mỗi biến thể của đường là một loại riêng, không phải cờ của `trendline`. */
export type DrawingKind =
    | 'horizontal'
    | 'horizontalRay'
    | 'vertical'
    | 'trendline'
    | 'ray'
    | 'extended'
    | 'arrow'
    | 'parallelChannel'
    /** Hai đường có độ dốc riêng. */
    | 'disjointChannel'
    | 'horizontalChannel'
    /** Một thời điểm và một mức giá dời cùng nhau. */
    | 'crossLine'
    | 'infoLine'
    | 'path'
    /** Lấy mẫu từ một lần kéo. */
    | 'freehand'
    /** Như `freehand`, nét rộng và trong suốt. */
    | 'highlighter'
    | 'trendAngle'
    | 'rectangle'
    | 'ellipse'
    /** Tâm và một điểm trên mép: luôn tròn trên màn hình. */
    | 'circle'
    | 'fib'
    | 'fibExtension'
    | 'fibChannel'
    /** Đường dọc ở các bội Fibonacci của khoảng gốc. */
    | 'fibTimeZone'
    /** Cung và quạt từ neo đầu, theo tỉ lệ Fibonacci của khoảng cách tới neo sau. */
    | 'fibSpeedFan'
    /** Đường giữa và hai đường song song, từ ba neo. */
    | 'pitchfork'
    /** Đường giữa bắt đầu ở trung điểm hai neo đầu. */
    | 'pitchforkSchiff'
    /** Như `pitchforkSchiff`, nhưng đường giữa nhắm thẳng neo thứ ba. */
    | 'pitchforkModifiedSchiff'
    /** Đường giữa bắt đầu ở neo thứ ba và nhắm trung điểm hai neo đầu. */
    | 'pitchforkInside'
    | 'triangle'
    /** Hai neo cho cạnh và góc, neo thứ ba cho bề rộng vuông góc. */
    | 'rotatedRectangle'
    /** Dây cung phồng lên một phần cố định của chính nó. */
    | 'arc'
    /** Bậc hai: hai đầu và một điểm điều khiển. */
    | 'curve'
    /** Bậc ba: hai đầu và hai điểm điều khiển. */
    | 'doubleCurve'
    /** Đoạn giữa hai neo đầu, lặp lại từ neo thứ ba. */
    | 'projection'
    | 'regressionTrend'
    /** Khối lượng theo giá giữa hai neo. */
    | 'fixedRangeVolumeProfile'
    /** Các tia từ neo đầu, theo tỉ lệ với đường 1x1 tới neo sau. */
    | 'gannFan'
    /** Lưới chia tám và hai đường chéo. */
    | 'gannBox'
    /** Lưới ô vuông. */
    | 'gannSquare'
    /** Một neo; các tia theo góc Gann, đối xứng trên dưới. */
    | 'gannAngles'
    /** 6 neo: 0 tới 5. */
    | 'elliottImpulse'
    /** 4 neo: 0, A, B, C. */
    | 'elliottCorrection'
    /** 5 neo: A tới E. */
    | 'elliottTriangle'
    /** 4 neo: 0, W, X, Y. */
    | 'elliottCombination'
    /** 4 neo: A, B, C, D. */
    | 'harmonicABCD'
    /** 4 neo; hai cạnh kéo tới chỗ gặp nhau. */
    | 'trianglePattern'
    /** 5 neo: X, A, B, C, D. */
    | 'harmonicXABCD'
    /** XABCD vẽ thành hai tam giác, kèm tỉ lệ AB/XA, XC/XA và CD/XC. */
    | 'cypherPattern'
    /** 6 neo: 0, 1, A, 2, B, 3. */
    | 'harmonicThreeDrives'
    /** 7 neo, thêm đường cổ giữa hai đáy. */
    | 'harmonicHeadShoulders'
    /** Nến chép lúc tạo, co giãn theo hai góc. */
    | 'barsPattern'
    /** Từ giá đóng của một nến tới một mức giá ở nến sau. */
    | 'forecast'
    | 'priceRange'
    | 'dateRange'
    | 'dateAndPriceRange'
    | 'longPosition'
    | 'shortPosition'
    | 'text'
    | 'callout'
    | 'note'
    | 'priceNote'
    | 'signpost'
    | 'flag'
    /** Một ký hiệu ghim ở nến. */
    | 'stamp';

export const LINE_STYLES = ['solid', 'dashed', 'dotted'] as const;
export type LineStyle = (typeof LINE_STYLES)[number];

export interface DrawingStyle {
    readonly color: string;
    readonly lineWidth: number;
    readonly lineStyle: LineStyle;
    /** 0..1, qua alpha của canvas nên nét và nền mờ như nhau. */
    readonly opacity: number;
    readonly fill: boolean;
    readonly fontSize: number;
    /** Cho `LINE_OPTION_KINDS`. Vắng là tắt. Trái, phải theo màn hình, không theo thứ tự neo. */
    readonly extendLeft?: boolean;
    readonly extendRight?: boolean;
    readonly showPriceLabels?: boolean;
    /** Chênh giá, phần trăm và số nến giữa hai neo. */
    readonly showStats?: boolean;
    /** Vị trí của `Drawing.text` dọc đường. Mặc định: giữa. */
    readonly textAlign?: TextAlong;
    /** False: chỉ `GANN_DEFAULT_RATIOS`. */
    readonly allAngles?: boolean;
    /** Cho `TEXT_KINDS`. Vắng là tắt. */
    readonly bold?: boolean;
    readonly italic?: boolean;
    /** Vắng hay rỗng: không có nền. */
    readonly background?: string;
    /** 0..1, nhân với `opacity`. Mặc định 1. */
    readonly backgroundOpacity?: number;
    readonly border?: boolean;
    /** Số hàng tối đa, trong `PROFILE_ROWS`. */
    readonly profileRows?: number;
    /** Phần trăm, trong `PROFILE_VALUE_AREA`. */
    readonly profileValueArea?: number;
    /** Bỏ nến đấu giá mở và đóng cửa. */
    readonly excludeAuction?: boolean;
}

/** Kiểu ban đầu của loại hình khác mặc định chung. */
export const KIND_STYLES: Partial<Record<DrawingKind, Partial<DrawingStyle>>> = {
    highlighter: { color: '#FBBF24', lineWidth: 12, opacity: 0.5 },
};

/**
 * Vẽ bằng một lần kéo. Chỉ hai đầu có tay nắm: mỗi điểm mẫu một tay nắm thì bấm đâu cũng thành sửa
 * hình.
 */
export const STROKE_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
    'freehand',
    'highlighter',
]);

/** Chỉ số các neo có tay nắm. */
export function handleIndices(drawing: Pick<Drawing, 'kind' | 'anchors'>): number[] {
    const last = drawing.anchors.length - 1;
    if (STROKE_KINDS.has(drawing.kind)) return last > 0 ? [0, last] : [0];
    return drawing.anchors.map((_anchor, index) => index);
}

/** Số hàng. */
export const PROFILE_ROWS = { min: 10, max: 200, default: 24 } as const;

/** Phần trăm. */
export const PROFILE_VALUE_AREA = { min: 10, max: 100, default: 70 } as const;

/** Nội dung là chữ, nên có cỡ chữ và màu ban đầu riêng. */
export const TEXT_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
    'text',
    'callout',
    'note',
    'priceNote',
    'signpost',
]);

export const TEXT_ALONG = ['start', 'middle', 'end'] as const;
export type TextAlong = (typeof TEXT_ALONG)[number];

/** Nhận các tuỳ chọn của đường: kéo dài, nhãn giá, số đo, chữ. */
export const LINE_OPTION_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
    'trendline',
    'infoLine',
    'trendAngle',
]);

/**
 * `ratio` là phần của khoảng cách hai neo. Vắng màu hay nhãn thì dùng màu của hình và nhãn tự sinh.
 * `visible` false giữ mức lại để bật về được.
 */
export interface FibLevel {
    readonly ratio: number;
    readonly visible: boolean;
    readonly color?: string;
    readonly label?: string;
}

/**
 * Số nến tối đa chép được, cũng là số tối đa khi đọc bản lưu. shortcut: 500 đủ cho một lần kéo
 * thường; tăng hằng này nếu người dùng chép nhiều hơn.
 */
export const PATTERN_BARS_MAX = 500;

/** Chỉ có giá; vị trí theo hai góc của hình. */
export interface PatternBar {
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
}

export interface Drawing {
    readonly id: string;
    readonly kind: DrawingKind;
    readonly anchors: readonly DrawingAnchor[];
    readonly style: DrawingStyle;
    /** Không dời, không sửa được; vẫn ẩn và mở khoá được. */
    readonly locked: boolean;
    readonly visible: boolean;
    /** Chỉ các loại hình có chữ dùng. */
    readonly text?: string;
    /** Vắng: theo mức mặc định hiện hành. */
    readonly levels?: readonly FibLevel[];
    /** Id chung của các hình cùng nhóm. */
    readonly groupId?: string;
    /** Vắng hay rỗng: mọi khung thời gian. */
    readonly timeframes?: readonly string[];
    /** Vắng hay rỗng: mọi mã. */
    readonly symbols?: readonly string[];
    /** Vắng: tên của loại hình. */
    readonly name?: string;
    /** Bản chép, không phải miền để đọc lại: dời hình thì vẫn là các nến này. */
    readonly pattern?: readonly PatternBar[];
}

export interface DrawingContext {
    readonly symbol: string;
    readonly timeframe: string;
}

export const DEFAULT_DRAWING_STYLE: DrawingStyle = {
    color: '#60A5FA',
    lineWidth: 1.5,
    lineStyle: 'solid',
    opacity: 1,
    fill: true,
    fontSize: 12,
};

/** Khoảng hở lớn theo nét, kẻo nét dày trông như liền. */
export function dashPattern(style: LineStyle, lineWidth: number): number[] {
    const scale = Math.max(1, lineWidth);
    if (style === 'dashed') return [6 * scale, 4 * scale];
    if (style === 'dotted') return [1 * scale, 3 * scale];
    return [];
}

export const FIB_LEVELS: readonly number[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/** Độ dốc so với đường 1x1: 2 là dốc gấp đôi. */
export const GANN_RATIOS: readonly number[] = [8, 4, 3, 2, 1, 1 / 2, 1 / 3, 1 / 4, 1 / 8];

/** Dùng khi `style.allAngles` tắt. */
export const GANN_DEFAULT_RATIOS: readonly number[] = [2, 1, 1 / 2];

export function gannRatios(drawing: { readonly style: DrawingStyle }): readonly number[] {
    return drawing.style.allAngles === true ? GANN_RATIOS : GANN_DEFAULT_RATIOS;
}

/** Chia tám, cả hai chiều. */
export const GANN_BOX_LEVELS: readonly number[] = [
    0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1,
];

/** Số ô trên cạnh ngắn hơn. */
export const GANN_SQUARE_DIVISIONS = 4;

/** Phần của độ dài dây cung. Số tự chọn, không có chuẩn chung. */
export const ARC_SAGITTA_RATIO = 0.25;

export const FIB_EXTENSION_LEVELS: readonly number[] = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];

/** Số vùng vẽ sau khoảng gốc. */
export const FIB_TIME_ZONE_COUNT = 10;

/** Bắt đầu từ 1: vùng 0 trùng neo thứ hai. */
export function fibonacciSequence(count: number): readonly number[] {
    const values: number[] = [1, 2];
    while (values.length < count) {
        values.push(values[values.length - 1]! + values[values.length - 2]!);
    }
    return values.slice(0, count);
}
