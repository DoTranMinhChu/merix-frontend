import { isRecord } from '@core/storage';
import type { DrawingStyle } from '@merix/chart';
import { saveDoc } from '../workspace/saveDoc';

export const TEMPLATES_KEY = 'merix.drawingTemplates';

export interface DrawingTemplate {
    readonly id: string;
    readonly name: string;
    readonly style: Partial<DrawingStyle>;
}

/** Số từ kho, kẹp trong miền mà hình nhận được. */
function within(value: unknown, low: number, high: number): number | null {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.min(high, Math.max(low, value))
        : null;
}

/** Kiểm từng trường, không tin kho. */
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

    // Trường nào bị bỏ ở đây thì hình giữ giá trị của chính nó.
    const style: Partial<DrawingStyle> = {
        ...(typeof raw['color'] === 'string' ? { color: raw['color'] } : {}),
        // Tới nét rộng nhất của bút dạ.
        ...(lineWidth === null ? {} : { lineWidth }),
        ...(lineStyle === 'solid' || lineStyle === 'dashed' || lineStyle === 'dotted'
            ? { lineStyle }
            : {}),
        ...(opacity === null ? {} : { opacity }),
        ...(typeof raw['fill'] === 'boolean' ? { fill: raw['fill'] } : {}),
        ...(fontSize === null ? {} : { fontSize }),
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
        // Kho bị chặn hay giá trị hỏng.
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
    saveDoc(
        storage,
        TEMPLATES_KEY,
        { version: 1, templates },
        (old) => Array.isArray(old.templates) && old.templates.every((x) => readTemplate(x)),
    );
}

/** Id lấy từ tên: lưu hai lần cùng tên là thay, không phải thêm. */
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
