import {
    DEFAULT_DRAWING_STYLE,
    LINE_STYLES,
    PATTERN_BARS_MAX,
    PROFILE_ROWS,
    PROFILE_VALUE_AREA,
    TEXT_ALONG,
    type Drawing,
    type FibLevel,
    type PatternBar,
    type LineStyle,
    type TextAlong,
} from '../drawings/types.js';
import { anchorCountFor, isDrawingKind, isVariableAnchorKind } from '../drawings/store.js';

/** Mức hỏng thì bỏ riêng nó. */
function readLevels(value: unknown): readonly FibLevel[] | null {
    if (!Array.isArray(value)) return null;

    const levels = value.flatMap((entry): FibLevel[] => {
        if (!isRecord(entry)) return [];
        const ratio = entry['ratio'];
        if (!finite(ratio)) return [];

        const color = entry['color'];
        const label = entry['label'];
        return [
            {
                ratio,
                visible: entry['visible'] !== false,
                ...(typeof color === 'string' ? { color } : {}),
                ...(typeof label === 'string' ? { label } : {}),
            },
        ];
    });

    return levels.length === 0 ? null : levels;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

/** Null khi không dùng được; nơi gọi bỏ riêng hình ấy. */
function readDrawing(value: unknown): Drawing | null {
    if (!isRecord(value)) return null;

    const { id, kind, anchors } = value;
    if (typeof id !== 'string' || typeof kind !== 'string') return null;
    // Mọi loại hình của engine.
    if (!isDrawingKind(kind)) return null;
    if (!Array.isArray(anchors)) return null;
    const needed = anchorCountFor(kind);
    // Loại tự do: số neo trong bảng là tối thiểu.
    if (isVariableAnchorKind(kind) ? anchors.length < needed : anchors.length !== needed)
        return null;

    const readAnchors = anchors.map((anchor) =>
        isRecord(anchor) && finite(anchor['time']) && finite(anchor['price'])
            ? { time: anchor['time'], price: anchor['price'] }
            : null,
    );
    if (readAnchors.some((anchor) => anchor === null)) return null;

    const style = isRecord(value['style']) ? value['style'] : {};
    const text = value['text'];
    const levels = readLevels(value['levels']);
    const pattern = readPattern(value['pattern']);

    return {
        id,
        kind,
        anchors: readAnchors as { time: number; price: number }[],
        style: {
            color:
                typeof style['color'] === 'string' ? style['color'] : DEFAULT_DRAWING_STYLE.color,
            lineWidth: finite(style['lineWidth'])
                ? style['lineWidth']
                : DEFAULT_DRAWING_STYLE.lineWidth,
            // Trường thiếu thì lấy mặc định.
            lineStyle: (LINE_STYLES as readonly string[]).includes(String(style['lineStyle']))
                ? (style['lineStyle'] as LineStyle)
                : DEFAULT_DRAWING_STYLE.lineStyle,
            opacity: finite(style['opacity']) ? Math.min(1, Math.max(0, style['opacity'])) : 1,
            fill: style['fill'] !== false,
            fontSize: finite(style['fontSize'])
                ? style['fontSize']
                : DEFAULT_DRAWING_STYLE.fontSize,
            ...flags(style, [
                'extendLeft',
                'extendRight',
                'showPriceLabels',
                'showStats',
                'allAngles',
                'bold',
                'italic',
                'border',
                'excludeAuction',
            ]),
            ...(finite(style['profileRows'])
                ? {
                      profileRows: Math.round(
                          Math.min(
                              PROFILE_ROWS.max,
                              Math.max(PROFILE_ROWS.min, style['profileRows']),
                          ),
                      ),
                  }
                : {}),
            ...(finite(style['profileValueArea'])
                ? {
                      profileValueArea: Math.round(
                          Math.min(
                              PROFILE_VALUE_AREA.max,
                              Math.max(PROFILE_VALUE_AREA.min, style['profileValueArea']),
                          ),
                      ),
                  }
                : {}),
            ...(typeof style['background'] === 'string' ? { background: style['background'] } : {}),
            ...(finite(style['backgroundOpacity'])
                ? { backgroundOpacity: Math.min(1, Math.max(0, style['backgroundOpacity'])) }
                : {}),
            ...((TEXT_ALONG as readonly unknown[]).includes(style['textAlign'])
                ? { textAlign: style['textAlign'] as TextAlong }
                : {}),
        },
        locked: value['locked'] === true,
        visible: value['visible'] !== false,
        ...(typeof text === 'string' ? { text } : {}),
        ...(levels === null ? {} : { levels }),
        // Phải giữ phạm vi và nhóm, kẻo hình của một mã hiện ở mọi mã.
        ...(strings(value['symbols']) === null ? {} : { symbols: strings(value['symbols'])! }),
        ...(strings(value['timeframes']) === null
            ? {}
            : { timeframes: strings(value['timeframes'])! }),
        ...(typeof value['groupId'] === 'string' ? { groupId: value['groupId'] } : {}),
        ...(typeof value['name'] === 'string' && value['name'] !== ''
            ? { name: value['name'] }
            : {}),
        ...(pattern === null ? {} : { pattern }),
    };
}

/** Null trừ khi mọi nến đủ bốn giá hữu hạn. */
function readPattern(value: unknown): PatternBar[] | null {
    if (!Array.isArray(value) || value.length === 0 || value.length > PATTERN_BARS_MAX) return null;
    const bars = value.map((bar) =>
        isRecord(bar) &&
        finite(bar['open']) &&
        finite(bar['high']) &&
        finite(bar['low']) &&
        finite(bar['close'])
            ? { open: bar['open'], high: bar['high'], low: bar['low'], close: bar['close'] }
            : null,
    );
    return bars.some((bar) => bar === null) ? null : (bars as PatternBar[]);
}

/** Chỉ các công tắc có trong dữ liệu. */
function flags<K extends string>(
    style: Record<string, unknown>,
    names: readonly K[],
): Partial<Record<K, boolean>> {
    const read: Partial<Record<K, boolean>> = {};
    for (const name of names) if (typeof style[name] === 'boolean') read[name] = style[name];
    return read;
}

function strings(value: unknown): string[] | null {
    return Array.isArray(value) &&
        value.length > 0 &&
        value.every((item) => typeof item === 'string')
        ? (value as string[])
        : null;
}

/** Phần tử hỏng bị bỏ từng cái và đếm vào `dropped`, để host biết mà sao lưu chuỗi gốc. */
export function readDrawings(value: unknown): {
    drawings: Drawing[];
    dropped: number;
    notArray: boolean;
} {
    if (!Array.isArray(value)) return { drawings: [], dropped: 0, notArray: true };
    const drawings = value
        .map(readDrawing)
        .filter((drawing): drawing is Drawing => drawing !== null);
    return { drawings, dropped: value.length - drawings.length, notArray: false };
}
