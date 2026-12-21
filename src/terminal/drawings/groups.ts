/**
 * Dựa trên broker_intelligence `frontend/src/drawings/groups.ts` (`750b1eb`); đã sửa: kiểu
 * `IconName` thành `ToolIconName` của `toolIcons.tsx`, `TranslationKey` thành `TerminalKey`.
 */
import type { DrawingKind } from '@merix/chart';
import type { ToolIconName as IconName } from '../components/drawing/toolIcons';
import type { TerminalKey as TranslationKey } from '../i18n';

export interface ToolEntry {
    readonly kind: DrawingKind;
    readonly key: TranslationKey;
    readonly icon: IconName;
}

export interface ToolGroup {
    readonly id: string;
    readonly key: TranslationKey;
    readonly tools: readonly ToolEntry[];
}

/**
 * Tools grouped the way a trader reaches for them.
 *
 * A flat list of fourteen buttons is a list to read; a group that remembers
 * the last tool you used from it is a button you reach for without looking.
 * That is the whole difference between this rail and a row of icons.
 *
 * One list for both places a reader picks a tool: the desktop rail
 * (`DrawingToolbar`) and the phone's pencil palette (`DrawingPalette`), so a
 * tool added here is offered in both.
 *
 * TradingView's own grouping (K-86): lines; channels and pitchforks; fib and
 * Gann; patterns; projection and measure; shapes and brushes; text and
 * notes. Each tool has an icon of its own, so no two in a flyout look alike.
 */
export const TOOL_GROUPS: readonly ToolGroup[] = [
    {
        id: 'lines',
        key: 'toolgroup.lines',
        tools: [
            { kind: 'trendline', key: 'tool.trendline', icon: 'trendline' },
            { kind: 'ray', key: 'tool.ray', icon: 'ray' },
            { kind: 'infoLine', key: 'tool.infoLine', icon: 'infoLine' },
            { kind: 'extended', key: 'tool.extended', icon: 'extended' },
            { kind: 'trendAngle', key: 'tool.trendAngle', icon: 'angle' },
            { kind: 'horizontal', key: 'tool.horizontal', icon: 'horizontal' },
            { kind: 'horizontalRay', key: 'tool.horizontalRay', icon: 'horizontalRay' },
            { kind: 'vertical', key: 'tool.vertical', icon: 'vertical' },
            { kind: 'crossLine', key: 'tool.crossLine', icon: 'crossLine' },
            { kind: 'arrow', key: 'tool.arrow', icon: 'arrow' },
        ],
    },
    {
        id: 'channels',
        key: 'toolgroup.channels',
        tools: [
            { kind: 'parallelChannel', key: 'tool.parallelChannel', icon: 'parallelChannel' },
            { kind: 'regressionTrend', key: 'tool.regressionTrend', icon: 'regressionTrend' },
            { kind: 'disjointChannel', key: 'tool.disjointChannel', icon: 'disjointChannel' },
            { kind: 'horizontalChannel', key: 'tool.horizontalChannel', icon: 'horizontalChannel' },
            { kind: 'pitchfork', key: 'tool.pitchfork', icon: 'pitchfork' },
            { kind: 'pitchforkSchiff', key: 'tool.pitchforkSchiff', icon: 'pitchforkSchiff' },
            {
                kind: 'pitchforkModifiedSchiff',
                key: 'tool.pitchforkModifiedSchiff',
                icon: 'pitchforkModifiedSchiff',
            },
            { kind: 'pitchforkInside', key: 'tool.pitchforkInside', icon: 'pitchforkInside' },
        ],
    },
    {
        id: 'fib',
        key: 'toolgroup.fib',
        tools: [
            { kind: 'fib', key: 'tool.fibonacci', icon: 'fib' },
            { kind: 'fibExtension', key: 'tool.fibExtension', icon: 'fibExtension' },
            { kind: 'fibChannel', key: 'tool.fibChannel', icon: 'fibChannel' },
            { kind: 'fibTimeZone', key: 'tool.fibTimeZone', icon: 'fibTimeZone' },
            { kind: 'fibSpeedFan', key: 'tool.fibSpeedFan', icon: 'fibSpeedFan' },
            { kind: 'gannBox', key: 'tool.gannBox', icon: 'gannBox' },
            { kind: 'gannSquare', key: 'tool.gannSquare', icon: 'gannSquare' },
            { kind: 'gannFan', key: 'tool.gannFan', icon: 'gannFan' },
            { kind: 'gannAngles', key: 'tool.gannAngles', icon: 'gannAngles' },
        ],
    },
    {
        id: 'patterns',
        key: 'toolgroup.patterns',
        tools: [
            { kind: 'harmonicXABCD', key: 'tool.harmonicXABCD', icon: 'harmonicXABCD' },
            { kind: 'cypherPattern', key: 'tool.cypherPattern', icon: 'cypherPattern' },
            { kind: 'harmonicABCD', key: 'tool.harmonicABCD', icon: 'harmonicABCD' },
            { kind: 'trianglePattern', key: 'tool.trianglePattern', icon: 'trianglePattern' },
            {
                kind: 'harmonicHeadShoulders',
                key: 'tool.harmonicHeadShoulders',
                icon: 'harmonicHeadShoulders',
            },
            {
                kind: 'harmonicThreeDrives',
                key: 'tool.harmonicThreeDrives',
                icon: 'harmonicThreeDrives',
            },
            { kind: 'elliottImpulse', key: 'tool.elliottImpulse', icon: 'elliottImpulse' },
            { kind: 'elliottCorrection', key: 'tool.elliottCorrection', icon: 'elliottCorrection' },
            { kind: 'elliottTriangle', key: 'tool.elliottTriangle', icon: 'elliottTriangle' },
            {
                kind: 'elliottCombination',
                key: 'tool.elliottCombination',
                icon: 'elliottCombination',
            },
        ],
    },
    {
        id: 'measure',
        key: 'toolgroup.measure',
        tools: [
            { kind: 'longPosition', key: 'tool.longPosition', icon: 'longPosition' },
            { kind: 'shortPosition', key: 'tool.shortPosition', icon: 'shortPosition' },
            { kind: 'projection', key: 'tool.projection', icon: 'projection' },
            { kind: 'forecast', key: 'tool.forecast', icon: 'forecast' },
            { kind: 'barsPattern', key: 'tool.barsPattern', icon: 'barsPattern' },
            { kind: 'priceRange', key: 'tool.priceRange', icon: 'priceRange' },
            { kind: 'dateRange', key: 'tool.dateRange', icon: 'dateRange' },
            { kind: 'dateAndPriceRange', key: 'tool.dateAndPriceRange', icon: 'dateAndPriceRange' },
            {
                kind: 'fixedRangeVolumeProfile',
                key: 'tool.fixedRangeVolumeProfile',
                icon: 'fixedRangeVolumeProfile',
            },
        ],
    },
    {
        id: 'shapes',
        key: 'toolgroup.shapes',
        tools: [
            { kind: 'rectangle', key: 'tool.rectangle', icon: 'rectangle' },
            { kind: 'ellipse', key: 'tool.ellipse', icon: 'ellipse' },
            { kind: 'circle', key: 'tool.circle', icon: 'circle' },
            { kind: 'triangle', key: 'tool.triangle', icon: 'triangle' },
            { kind: 'rotatedRectangle', key: 'tool.rotatedRectangle', icon: 'rotatedRectangle' },
            { kind: 'path', key: 'tool.path', icon: 'path' },
            { kind: 'freehand', key: 'tool.freehand', icon: 'freehand' },
            { kind: 'highlighter', key: 'tool.highlighter', icon: 'highlighter' },
            { kind: 'arc', key: 'tool.arc', icon: 'arc' },
            { kind: 'curve', key: 'tool.curve', icon: 'curve' },
            { kind: 'doubleCurve', key: 'tool.doubleCurve', icon: 'doubleCurve' },
        ],
    },
    {
        id: 'notes',
        key: 'toolgroup.notes',
        tools: [
            { kind: 'text', key: 'tool.text', icon: 'text' },
            { kind: 'callout', key: 'tool.callout', icon: 'callout' },
            { kind: 'note', key: 'tool.note', icon: 'note' },
            { kind: 'priceNote', key: 'tool.priceNote', icon: 'priceNote' },
            { kind: 'signpost', key: 'tool.signpost', icon: 'signpost' },
            { kind: 'flag', key: 'tool.flag', icon: 'flag' },
            { kind: 'stamp', key: 'tool.stamp', icon: 'stamp' },
        ],
    },
];

/** The group a tool belongs to, and its entry; for naming an armed tool. */
export function toolEntry(kind: DrawingKind): { group: ToolGroup; tool: ToolEntry } | null {
    for (const group of TOOL_GROUPS) {
        const tool = group.tools.find((each) => each.kind === kind);
        if (tool !== undefined) return { group, tool };
    }
    return null;
}
