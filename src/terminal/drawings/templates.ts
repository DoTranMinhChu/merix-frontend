/**
 * Dựa trên broker_intelligence `frontend/src/drawings/templates.ts` (`750b1eb`); đã sửa: khoá
 * `merix.drawingTemplates`, giá trị bọc `{ version: 1, templates }` (mảng trần của BI hay phiên bản
 * lạ đọc thành rỗng), kho có thể là null (trình duyệt chặn hẳn). Giới hạn của `readTemplate` giữ
 * như BI.
 *
 * A style set an analyst keeps.
 *
 * Stored in the browser beside the workspace, since it is a preference
 * rather than a record.
 */
import { announceWrite } from '../../account/announce';
import type { DrawingStyle } from '@merix/chart';

export const TEMPLATES_KEY = 'merix.drawingTemplates';

export interface DrawingTemplate {
    readonly id: string;
    readonly name: string;
    readonly style: Partial<DrawingStyle>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A number from storage, kept inside what a drawing can take (review M-6). */
function within(value: unknown, low: number, high: number): number | null {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.min(high, Math.max(low, value))
        : null;
}

/** One template off storage, or nothing. Narrowed rather than trusted. */
function readTemplate(value: unknown): DrawingTemplate | null {
    if (!isRecord(value)) return null;
    if (typeof value['id'] !== 'string' || value['id'] === '') return null;
    if (typeof value['name'] !== 'string' || value['name'] === '') return null;
    if (!isRecord(value['style'])) return null;

    const raw = value['style'];
    const lineStyle = raw['lineStyle'];
    const lineWidth = within(raw['lineWidth'], 0.5, 24);
    const opacity = within(raw['opacity'], 0, 1);
    const fontSize = within(raw['fontSize'], 8, 48);
    const backgroundOpacity = within(raw['backgroundOpacity'], 0, 1);

    // Built rather than mutated: `DrawingStyle` is readonly, and a field
    // dropped here is a field the drawing keeps its own value for.
    const style: Partial<DrawingStyle> = {
        ...(typeof raw['color'] === 'string' ? { color: raw['color'] } : {}),
        // Up to a highlighter's widest (24px).
        ...(lineWidth === null ? {} : { lineWidth }),
        ...(lineStyle === 'solid' || lineStyle === 'dashed' || lineStyle === 'dotted'
            ? { lineStyle }
            : {}),
        ...(opacity === null ? {} : { opacity }),
        ...(typeof raw['fill'] === 'boolean' ? { fill: raw['fill'] } : {}),
        ...(fontSize === null ? {} : { fontSize }),
        // A note's lettering and box (K-90).
        ...(typeof raw['bold'] === 'boolean' ? { bold: raw['bold'] } : {}),
        ...(typeof raw['italic'] === 'boolean' ? { italic: raw['italic'] } : {}),
        ...(typeof raw['border'] === 'boolean' ? { border: raw['border'] } : {}),
        ...(typeof raw['background'] === 'string' ? { background: raw['background'] } : {}),
        ...(backgroundOpacity === null ? {} : { backgroundOpacity }),
        ...(typeof raw['showPriceLabels'] === 'boolean'
            ? { showPriceLabels: raw['showPriceLabels'] }
            : {}),
        ...(typeof raw['showStats'] === 'boolean' ? { showStats: raw['showStats'] } : {}),
    };

    return { id: value['id'], name: value['name'], style };
}

export function loadTemplates(storage: Storage | null): readonly DrawingTemplate[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(storage?.getItem(TEMPLATES_KEY) ?? 'null');
    } catch {
        // A private window, site data blocked, or a corrupt value. Not worth an error dialog.
        return [];
    }
    if (!isRecord(parsed) || parsed['version'] !== 1 || !Array.isArray(parsed['templates'])) {
        return [];
    }
    return parsed['templates']
        .map(readTemplate)
        .filter((template): template is DrawingTemplate => template !== null);
}

function write(templates: readonly DrawingTemplate[], storage: Storage | null): void {
    try {
        storage?.setItem(TEMPLATES_KEY, JSON.stringify({ version: 1, templates }));
        if (storage) announceWrite(TEMPLATES_KEY);
    } catch {
        // Same reasoning as the workspace: a convenience, not the record.
    }
}

/** An id from the name, so saving twice under one name replaces rather than piles up. */
export function templateIdFor(name: string): string {
    return `template:${name.trim().toLowerCase()}`;
}

export function saveTemplate(
    name: string,
    style: Partial<DrawingStyle>,
    storage: Storage | null,
): readonly DrawingTemplate[] {
    const trimmed = name.trim();
    if (trimmed === '') return loadTemplates(storage);

    const id = templateIdFor(trimmed);
    const rest = loadTemplates(storage).filter((template) => template.id !== id);
    const next = [...rest, { id, name: trimmed, style }].sort((left, right) =>
        left.name.localeCompare(right.name),
    );

    write(next, storage);
    return next;
}

export function deleteTemplate(id: string, storage: Storage | null): readonly DrawingTemplate[] {
    const next = loadTemplates(storage).filter((template) => template.id !== id);
    write(next, storage);
    return next;
}
