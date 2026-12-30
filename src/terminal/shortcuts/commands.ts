/**
 * Dựa trên broker_intelligence `frontend/src/shortcuts/commands.ts` (`750b1eb`); đã sửa: nhóm thay
 * cho `meta`/`keys`, phím hiện ở `detail`, bỏ chủ đề, ngôn ngữ, chỉ báo tự viết và thư viện, mã do
 * máy chủ tìm, chỉ liệt kê việc đã nối.
 *
 * The command palette's list: every action the terminal already names somewhere, found by typing.
 * Built from the registries the menus are built from, so a tool or shortcut added there is in the
 * palette without a line here.
 */
import { DAILY_TIMEFRAMES, type DailyTimeframe } from '@merix/market';
import type { DrawingKind } from '@merix/chart';
import { useTranslations, type Locale } from '@core/i18n';
import { SERIES_TYPES } from '../assetChart';
import { TOOL_GROUPS } from '../drawings/groups';
import { foldVi } from '../i18n/fold';
import { terminalT, type TerminalKey } from '../i18n';
import '../i18n/vi-panels';
import { BUILTINS, type BuiltinId } from '../indicators/registry';
import {
    CHART_DATA_TYPES,
    LAYOUTS,
    SIDEBAR_PAGES,
    type ChartDataType,
    type LayoutId,
    type SeriesType,
    type SidebarPage,
} from '../workspace/storage';
import type { ChartTemplate } from '../workspace/templates';
import { keysFor, type ShortcutOverrides } from './overrides';
import { SHORTCUTS, type ShortcutId } from './registry';

export interface Command {
    readonly id: string;
    readonly label: string;
    /** Hiện cạnh tên: phím hiện tại, tên đầy đủ của chỉ báo hay công ty. */
    readonly detail?: string;
    readonly group: 'command' | 'symbol' | 'drawing' | 'indicator' | 'panel' | 'settings';
    /** Tìm được nhưng không hiện: tên ở mọi ngôn ngữ, tên loại, mã khung. */
    readonly keywords: string;
    /** Tên của chính lệnh ở vi và en (không có tên loại): giữ chỗ trước mã vừa gõ. */
    readonly names?: readonly string[];
    run(): void;
}

export interface CommandContext {
    readonly locale: Locale;
    /** Bảng việc theo phím tắt của `bindKeyboard`. */
    readonly actions: Partial<Record<ShortcutId, () => void>>;
    readonly overrides: ShortcutOverrides;
    readonly templates: readonly ChartTemplate[];
    onTool(kind: DrawingKind): void;
    onIndicator(defId: BuiltinId): void;
    onPage(page: SidebarPage): void;
    onTimeframe(timeframe: DailyTimeframe): void;
    onSeriesType(type: SeriesType): void;
    onLayout(layout: LayoutId): void;
    onTemplate(template: ChartTemplate): void;
    onScreenshot?(): void;
    onShare?(): void;
    onReplay?(): void;
    onChartType?(type: ChartDataType): void;
    /** Mở ô tìm mã ở chế độ so sánh cho ô đang chọn. */
    onCompare?(): void;
    onChartSettings?(): void;
    /** Mở trình soạn công thức. */
    onFormulaEditor?(): void;
    /** Mở bảng lọc mã, bảng kiểm thử (cảnh báo là một trang của thanh bên). */
    onScan?(): void;
    onTester?(): void;
}

const RECENTS_KEY = 'merix.commandRecents';
const MAX_RECENTS = 8;

/** Kho hỏng, lạ phiên bản hay bị chặn thì như chưa dùng gì. */
export function loadCommandRecents(storage: Storage | null): string[] {
    try {
        const doc = JSON.parse(storage?.getItem(RECENTS_KEY) ?? 'null') as {
            version?: unknown;
            ids?: unknown;
        } | null;
        if (doc?.version !== 1 || !Array.isArray(doc.ids)) return [];
        return doc.ids.filter((id): id is string => typeof id === 'string').slice(0, MAX_RECENTS);
    } catch {
        return [];
    }
}

export function rememberCommand(id: string, storage: Storage | null): void {
    const ids = [id, ...loadCommandRecents(storage).filter((each) => each !== id)];
    try {
        storage?.setItem(
            RECENTS_KEY,
            JSON.stringify({ version: 1, ids: ids.slice(0, MAX_RECENTS) }),
        );
    } catch {
        /* Không nhớ được thì thôi. */
    }
}

export function buildCommands(context: CommandContext): readonly Command[] {
    const { locale, actions, overrides } = context;
    const tt = terminalT(locale);
    const t = useTranslations(locale);
    const [vi, en] = [useTranslations('vi'), useTranslations('en')];
    const languages = [terminalT('vi'), terminalT('en')];
    const named = (key: TerminalKey) => languages.map((each) => each(key));
    const every = (...keys: TerminalKey[]) => keys.flatMap(named).join(' ');
    const commands: Command[] = [];
    const add = (
        group: Command['group'],
        id: string,
        label: string,
        keywords: string,
        run: () => void,
        detail?: string,
        names?: readonly string[],
    ) =>
        commands.push({
            id,
            label,
            group,
            keywords,
            run,
            ...(detail ? { detail } : {}),
            ...(names ? { names } : {}),
        });

    const keysOf = (id: string) => keysFor(id, overrides);

    // Phím của công cụ vẽ hiện ở dòng công cụ, không lặp.
    const toolShortcuts = new Set(
        TOOL_GROUPS.flatMap((group) => group.tools.map((tool) => `tool.${tool.kind}`)),
    );
    for (const shortcut of SHORTCUTS) {
        const run = actions[shortcut.id];
        if (!run || shortcut.id === 'commandPalette' || toolShortcuts.has(shortcut.id)) continue;
        const key = shortcut.id === 'percentScale' ? 'palette.percentScale' : shortcut.labelKey;
        add(
            'command',
            `shortcut:${shortcut.id}`,
            tt(key),
            every(key, shortcut.labelKey),
            run,
            keysOf(shortcut.id),
            named(key),
        );
    }
    const optional = (id: string, key: TerminalKey, run: (() => void) | undefined) => {
        if (run) add('command', id, tt(key), every(key), run, undefined, named(key));
    };
    optional('screenshot', 'toolbar.screenshot', context.onScreenshot);
    optional('share', 'toolbar.shareLink', context.onShare);
    optional('chartSettings', 'settings.chartTitle', context.onChartSettings);
    optional('formulaEditor', 'toolbar.formulaEditor', context.onFormulaEditor);
    optional('scan', 'panel.tab.scan', context.onScan);
    optional('tester', 'panel.tab.tester', context.onTester);
    const { onCompare } = context;
    if (onCompare)
        add(
            'command',
            'compare',
            tt('compare.title'),
            every('compare.title', 'compare.add'),
            onCompare,
            undefined,
            // Tiêu đề tiếng Anh là "Comparisons": tên trên nút ("Compare another symbol") cũng là tên.
            [...named('compare.title'), ...named('compare.add')],
        );
    // Đã nối bằng phím thì dòng phím tắt ở trên đã có.
    if (!actions.replay) optional('replay', 'shortcuts.replay', context.onReplay);

    for (const page of SIDEBAR_PAGES)
        add(
            'panel',
            `page:${page}`,
            tt(`widget.${page}`),
            every(`widget.${page}`),
            () => context.onPage(page),
            undefined,
            named(`widget.${page}`),
        );

    for (const tf of DAILY_TIMEFRAMES)
        add(
            'settings',
            `timeframe:${tf}`,
            t(`chart.tfName.${tf}`),
            `${tf} ${vi(`chart.tfName.${tf}`)} ${en(`chart.tfName.${tf}`)}`,
            () => context.onTimeframe(tf),
            undefined,
            [vi(`chart.tfName.${tf}`), en(`chart.tfName.${tf}`)],
        );
    for (const type of SERIES_TYPES)
        add(
            'settings',
            `series:${type}`,
            t(`chart.type.${type}`),
            [vi, en]
                .map((each) => `${each('chart.types')} ${each(`chart.type.${type}`)}`)
                .join(' '),
            () => context.onSeriesType(type),
            undefined,
            [vi(`chart.type.${type}`), en(`chart.type.${type}`)],
        );
    const { onChartType } = context;
    if (onChartType)
        for (const type of CHART_DATA_TYPES)
            add(
                'settings',
                `dataType:${type}`,
                tt(`dataType.${type}`),
                every(`dataType.${type}`, 'toolbar.dataType'),
                () => onChartType(type),
                undefined,
                named(`dataType.${type}`),
            );
    for (const layout of LAYOUTS)
        add(
            'settings',
            `layout:${layout}`,
            tt(`layout.${layout}`),
            every(`layout.${layout}`, 'toolbar.layout'),
            () => context.onLayout(layout),
            undefined,
            named(`layout.${layout}`),
        );
    for (const template of context.templates)
        add(
            'settings',
            `template:${template.id}`,
            template.name,
            every('template.menu'),
            () => context.onTemplate(template),
            tt('template.menu'),
        );

    for (const def of BUILTINS)
        add(
            'indicator',
            `indicator:${def.id}`,
            def.short || tt(def.labelKey),
            every(def.labelKey, 'palette.indicator'),
            () => context.onIndicator(def.id),
            def.short ? tt(def.labelKey) : undefined,
            named(def.labelKey),
        );

    for (const group of TOOL_GROUPS)
        for (const tool of group.tools) {
            const shortcut = `tool.${tool.kind}`;
            add(
                'drawing',
                `tool:${tool.kind}`,
                tt(tool.key),
                every(tool.key, group.key, 'palette.drawing'),
                () => context.onTool(tool.kind),
                keysOf(shortcut),
                named(tool.key),
            );
        }

    return commands;
}

/**
 * Dòng mã: kết quả máy chủ cho chữ đang gõ (khớp sẵn, nên chữ đó nằm trong `keywords`). Chưa gõ gì
 * thì chỉ hiện mã vừa chọn từ đây, để bảng mở ra là lệnh.
 */
export function symbolCommands(
    query: string,
    hits: readonly { symbol: string; name: string }[],
    recents: readonly string[],
    locale: Locale,
    onSymbol: (symbol: string) => void,
): readonly Command[] {
    const typed = query.trim();
    const found =
        typed === ''
            ? recents
                  .filter((id) => id.startsWith('symbol:'))
                  .map((id) => ({ symbol: id.slice('symbol:'.length), name: '' }))
            : hits;
    const meta = terminalT(locale)('palette.symbol');
    return found.map(({ symbol, name }) => ({
        id: `symbol:${symbol}`,
        label: symbol,
        group: 'symbol',
        keywords: `${typed} ${meta}`,
        ...(name ? { detail: name } : {}),
        run: () => onSymbol(symbol),
    }));
}

/** Tên (ở vi hay en) đúng, bắt đầu, hay có một từ bắt đầu bằng chữ đã gõ. */
export function startsName(command: Command, query: string): boolean {
    const needle = foldVi(query.trim()).replace(/\s+/gu, ' ');
    return [command.label, ...(command.names ?? [])].some((name) => {
        const folded = foldVi(name);
        // Cả tên từ đầu (kể cả dấu câu), hay từ đầu một từ bên trong.
        return (
            ` ${folded}`.includes(` ${needle}`) ||
            folded.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(needle))
        );
    });
}

/** Lower is better; null is no match. */
function score(command: Command, needle: string): number | null {
    const label = foldVi(command.label);
    if (label === needle) return 0;
    if (label.startsWith(needle)) return 1;
    if (label.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(needle))) return 2;
    if (label.includes(needle)) return 3;
    const rest = foldVi(`${command.detail ?? ''} ${command.keywords}`);
    if (rest.includes(needle)) return 4;
    const words = needle.split(/\s+/u);
    if (words.length > 1 && words.every((word) => label.includes(word) || rest.includes(word)))
        return 5;
    // No scattered-letter matching: "line" found Watchlist and Language.
    return null;
}

/**
 * The rows for a query, best first: the whole name, its start, a word's start, anywhere in it, then
 * the detail and keywords, and last every word somewhere. Folded both sides. Recent picks win a tie;
 * nothing typed, they lead.
 */
export function rankCommands(
    commands: readonly Command[],
    query: string,
    recents: readonly string[],
): readonly Command[] {
    const needle = foldVi(query.trim()).replace(/\s+/gu, ' ');
    const recency = (command: Command): number => {
        const at = recents.indexOf(command.id);
        return at === -1 ? recents.length : at;
    };
    // Array.prototype.sort is stable: equal rows keep the registry's order.
    if (needle === '') return [...commands].sort((a, b) => recency(a) - recency(b));
    // Đúng mã đã gõ (máy chủ trả về) đứng trên mọi lệnh, kể cả lệnh trùng tên vừa dùng.
    const ticker = `symbol:${needle.toUpperCase()}`;
    const other = (command: Command) => Number(command.id !== ticker);
    return commands
        .map((command) => ({ command, rank: score(command, needle) }))
        .filter((each): each is { command: Command; rank: number } => each.rank !== null)
        .sort(
            (a, b) =>
                other(a.command) - other(b.command) ||
                a.rank - b.rank ||
                recency(a.command) - recency(b.command),
        )
        .map((each) => each.command);
}
