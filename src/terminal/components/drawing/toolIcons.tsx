/**
 * Dựa trên broker_intelligence `frontend/src/components/icons.tsx` (`750b1eb`); đã sửa: viết lại
 * bằng Solid (thuộc tính SVG viết gạch nối), chỉ giữ hình của 64 công cụ vẽ (nút nhóm dùng hình của
 * công cụ), tách khỏi `icons.tsx` để nạp chậm được về sau.
 *
 * WP-12: one icon per drawing tool, so no two in a flyout look alike.
 */
import type { JSX } from 'solid-js';
import { IconFrame } from '../icons';

export const TOOL_PATHS = {
    trendline: () => (
        <>
            <path d="M3 13L13 3" />
            <circle cx="3" cy="13" r="1.6" />
            <circle cx="13" cy="3" r="1.6" />
        </>
    ),
    ray: () => (
        <>
            <path d="M3 13L14 2" />
            <circle cx="3" cy="13" r="1.6" />
            <path d="M14 6V2h-4" />
        </>
    ),
    extended: () => (
        <>
            <path d="M1 15L15 1" stroke-dasharray="3 2" />
            <circle cx="6" cy="10" r="1.5" />
            <circle cx="10" cy="6" r="1.5" />
        </>
    ),
    arrow: () => (
        <>
            <path d="M2 14L12 4" />
            <path d="M13 3l-4.5.5L12 7.5z" fill="currentColor" stroke="none" />
        </>
    ),
    horizontal: () => (
        <>
            <path d="M1 8h14" />
            <circle cx="8" cy="8" r="1.6" />
        </>
    ),
    horizontalRay: () => (
        <>
            <path d="M5 8h10" />
            <circle cx="4" cy="8" r="1.6" />
        </>
    ),
    vertical: () => (
        <>
            <path d="M8 1v14" />
            <circle cx="8" cy="8" r="1.6" />
        </>
    ),
    parallelChannel: () => <path d="M1 11L11 1M5 15L15 5" />,
    rectangle: () => <rect x="2.5" y="4.5" width="11" height="7" rx="1" />,
    ellipse: () => <ellipse cx="8" cy="8" rx="6" ry="4" />,
    // Round, with the radius it is drawn from: centre to edge.
    circle: () => (
        <>
            <circle cx="8" cy="8" r="6" />
            <path d="M8 8h6" />
        </>
    ),
    fib: () => <path d="M2 3h12M2 6.5h12M2 10h12M2 13.5h12" />,
    fibExtension: () => (
        <>
            <path d="M2 12h12M2 8.5h12M2 5h12" />
            <path d="M4 15L8 2" stroke-dasharray="2 2" />
        </>
    ),
    text: () => <path d="M3 3h10M8 3v10" />,
    callout: () => (
        <>
            <rect x="2.5" y="2.5" width="11" height="8" rx="1.5" />
            <path d="M5.5 10.5L4 14l4-3.5" />
        </>
    ),
    angle: () => (
        <>
            <path d="M3 13L13 3" />
            <path d="M3 13h7" stroke-dasharray="2 2" />
            <path d="M3 10a3 3 0 0 1 3 3" />
        </>
    ),
    freehand: () => <path d="M2 12q2-8 4-4t4-4 4 4" />,
    // A chisel-tipped marker over the broad band it leaves.
    highlighter: () => (
        <>
            <path d="M9 2l4 4-5 5H4V7z" />
            <path d="M1.5 14h13" stroke-width="3" stroke-opacity="0.5" />
        </>
    ),
    stamp: () => <path d="M8 2l1.7 3.6 4 .5-2.9 2.8.7 4-3.5-1.9-3.5 1.9.7-4-2.9-2.8 4-.5z" />,
    infoLine: () => (
        <>
            <path d="M2 13L12 4" />
            <rect x="9.5" y="9.5" width="5" height="4" rx="0.8" />
        </>
    ),
    crossLine: () => (
        <>
            <path d="M8 1v14M1 8h14" />
            <circle cx="8" cy="8" r="1.6" />
        </>
    ),
    regressionTrend: () => (
        <>
            <path d="M1 7L15 2M1 14L15 9" />
            <path d="M1 10.5L15 5.5" stroke-dasharray="2 2" />
        </>
    ),
    disjointChannel: () => <path d="M1 6L15 2M1 10l14 4" />,
    horizontalChannel: () => (
        <>
            <path d="M1 4h14M1 12h14" />
            <path d="M1 8h14" stroke-dasharray="2 2" />
        </>
    ),
    pitchfork: () => <path d="M1 14l5-5M6 9l9-4M4 5l11-3M8 13l7-4" />,
    pitchforkSchiff: () => (
        <>
            <path d="M1 11l5-2M6 9l9-4M4 5l11-3M8 13l7-4" />
            <circle cx="1.5" cy="11" r="1.2" />
        </>
    ),
    pitchforkModifiedSchiff: () => (
        <>
            <path d="M1 12.5l5-3.5" stroke-dasharray="1.5 1.5" />
            <path d="M6 9l9-4M4 5l11-3M8 13l7-4" />
        </>
    ),
    pitchforkInside: () => <path d="M1 14l5-5M6 9l9-4M7 6l8-3M9 12l6-3" />,
    fibChannel: () => <path d="M1 7L9 1M1 11L15 1.5M1 15L15 5.5M6 15l9-5" />,
    fibTimeZone: () => <path d="M2 2v12M4 2v12M7 2v12M12 2v12" />,
    fibSpeedFan: () => (
        <>
            <path d="M2 14L15 2M2 14L15 6M2 14L15 10" />
            <path d="M2 14h13" stroke-dasharray="2 2" />
        </>
    ),
    gannBox: () => (
        <>
            <rect x="2" y="2" width="12" height="12" rx="0.5" />
            <path d="M2 14L14 2M2 8h12" />
        </>
    ),
    gannSquare: () => (
        <>
            <rect x="2" y="2" width="12" height="12" rx="0.5" />
            <path d="M6 2v12M10 2v12M2 6h12M2 10h12" />
        </>
    ),
    gannFan: () => <path d="M2 14L14 2M2 14L15 8M2 14L8 1M2 14L15 12M2 14L4 1" />,
    gannAngles: () => <path d="M8 14L2 2M8 14L14 2M8 14L15 8M8 14L1 8" />,
    harmonicXABCD: () => (
        <>
            <path d="M1 13L5 3l3 7 3-4 4 8" />
            <path d="M1 13l7-3M5 3l6 3" stroke-dasharray="1.5 1.5" />
        </>
    ),
    harmonicABCD: () => (
        <>
            <path d="M2 13l4-9 4 6 4-8" />
            <path d="M2 13l8-3" stroke-dasharray="1.5 1.5" />
        </>
    ),
    // Two triangles meeting at B, their bases dashed: XAB and BCD.
    cypherPattern: () => (
        <>
            <path d="M1 13l3-10 4 6 4-7 3 10" />
            <path d="M1 13l7-4M8 9l7 4" stroke-dasharray="1.5 1.5" />
        </>
    ),
    // A zigzag narrowing between two dashed sides that meet on the right.
    trianglePattern: () => (
        <>
            <path d="M2 3l3 10 4-7 2 5" />
            <path d="M2 3l12 6M5 13l9-4" stroke-dasharray="1.5 1.5" />
        </>
    ),
    harmonicHeadShoulders: () => (
        <>
            <path d="M1 12l2-5 2 4 3-9 3 9 2-4 2 5" />
            <path d="M1 11.5h14" stroke-dasharray="1.5 1.5" />
        </>
    ),
    harmonicThreeDrives: () => <path d="M1 14l3-5 2 2 3-5 2 2 3-6 1 1" />,
    elliottImpulse: () => (
        <>
            <path d="M1 14l3-5 2 2 4-7 2 3 3-5" />
            <circle cx="15" cy="2" r="1" />
        </>
    ),
    elliottCorrection: () => (
        <>
            <path d="M2 3l4 7 3-4 5 8" />
            <circle cx="14" cy="14" r="1" />
        </>
    ),
    elliottTriangle: () => <path d="M1 3l3 10 3-8 3 6 3-4 2 2" />,
    elliottCombination: () => (
        <>
            <path d="M1 3l3 6 3-3 3 6 2-2 3 4" />
            <circle cx="7" cy="6" r="1" />
        </>
    ),
    longPosition: () => (
        <>
            <rect x="2" y="2.5" width="12" height="11" rx="0.8" />
            <path d="M2 9h12M8 7.5V4M6.5 5.5L8 4l1.5 1.5" />
        </>
    ),
    shortPosition: () => (
        <>
            <rect x="2" y="2.5" width="12" height="11" rx="0.8" />
            <path d="M2 7h12M8 8.5V12M6.5 10.5L8 12l1.5-1.5" />
        </>
    ),
    projection: () => (
        <>
            <path d="M2 12l5-8" />
            <path d="M9 13l5-8" stroke-dasharray="2 2" />
            <circle cx="2" cy="12" r="1.2" />
            <circle cx="9" cy="13" r="1.2" />
        </>
    ),
    // Two OHLC bars copied, dashed, beside the pair they were copied from.
    barsPattern: () => (
        <>
            <path d="M3 3v8M1.5 5H3M3 9h1.5M6 5v8M4.5 7H6M6 11h1.5" />
            <path
                d="M10 3v8M8.5 5H10M10 9h1.5M13 5v8M11.5 7H13M13 11h1.5"
                stroke-dasharray="1.5 1"
            />
        </>
    ),
    // A call from a close up to a target, ringed, with the tick it earns.
    forecast: () => (
        <>
            <path d="M2 13l9-7" />
            <circle cx="2" cy="13" r="1.2" />
            <circle cx="12.5" cy="5" r="1.8" />
            <path d="M9 2.5l1.2 1.2 2.3-2.2" />
        </>
    ),
    priceRange: () => <path d="M3 2h10M3 14h10M8 3.5v9M6 5.5l2-2 2 2M6 10.5l2 2 2-2" />,
    dateRange: () => <path d="M2 3v10M14 3v10M3.5 8h9M5.5 6l-2 2 2 2M10.5 6l2 2-2 2" />,
    dateAndPriceRange: () => (
        <>
            <rect x="2" y="2" width="12" height="12" rx="0.5" stroke-dasharray="2 2" />
            <path d="M8 4v8M4 8h8" />
        </>
    ),
    // Rows of a histogram growing from a range's left edge, the busiest one crossed by its POC.
    fixedRangeVolumeProfile: () => (
        <>
            <path d="M2 2v12M14 2v12" />
            <path d="M2 4h4M2 6.5h7M2 11.5h3" />
            <path d="M1 9h14" stroke-dasharray="2 1.5" />
        </>
    ),
    triangle: () => <path d="M8 2.5l6 11H2z" />,
    rotatedRectangle: () => <path d="M2 9l6-6 6 4-6 6z" />,
    path: () => (
        <>
            <path d="M2 13l4-8 4 6 4-8" />
            <circle cx="6" cy="5" r="1.1" />
            <circle cx="10" cy="11" r="1.1" />
        </>
    ),
    arc: () => <path d="M2 12a6 6 0 0 1 12 0" />,
    curve: () => <path d="M2 12Q8 0 14 12" />,
    doubleCurve: () => <path d="M1 8c2-6 5-6 7 0s5 6 7 0" />,
    note: () => (
        <>
            <rect x="3" y="2" width="10" height="7" rx="1" />
            <path d="M5 9v5M5.5 5h5" />
        </>
    ),
    priceNote: () => (
        <>
            <path d="M1 12h14" />
            <rect x="3" y="3" width="9" height="5.5" rx="1" />
        </>
    ),
    signpost: () => <path d="M5 15V2M5 3h7.5L14 5.2l-1.5 2.3H5" />,
    flag: () => <path d="M4 15V2M4 2.5h8.5l-2 3 2 3H4" />,
};

export type ToolIconName = keyof typeof TOOL_PATHS;

export function ToolIcon(props: {
    name: ToolIconName;
    size?: number;
    class?: string;
}): JSX.Element {
    return <IconFrame size={props.size} class={props.class} paths={TOOL_PATHS[props.name]} />;
}
