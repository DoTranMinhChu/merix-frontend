/**
 * `watchTextEdits` tách khỏi `NoteEditor.tsx`: ô gắn nó ngay, còn ô sửa chữ nạp chậm (ngân sách tải
 * của `/chart`).
 */
import { TEXT_KINDS, type IDrawings } from '@merix/chart';

/**
 * Gọi `open(id)` khi một hình chữ trống vừa được đặt (engine thêm hình rồi chọn nó), hay khi nhấn
 * đúp lên một hình chữ không khoá; nhấn đúp lên hình khác (kể cả chữ đã khoá) gọi `properties(id)`.
 * Trả hàm gỡ.
 */
export function watchTextEdits(
    d: IDrawings,
    host: HTMLElement,
    open: (id: string) => void,
    properties?: (id: string) => void,
): () => void {
    let known = new Set(d.all().map((x) => x.id));
    let fresh: readonly string[] = [];
    const offChange = d.onChange(() => {
        const all = d.all();
        const added = all
            .filter((x) => !known.has(x.id) && TEXT_KINDS.has(x.kind) && !x.text)
            .map((x) => x.id);
        known = new Set(all.map((x) => x.id));
        const sel = d.selectedId();
        // Engine thêm hình rồi mới chọn nó (hai lần báo): hình mới của lần báo trước cũng tính.
        const placed = sel !== null && (added.includes(sel) || fresh.includes(sel));
        fresh = placed ? [] : added;
        if (placed) open(sel);
    });
    const onDouble = (e: MouseEvent) => {
        const r = host.getBoundingClientRect();
        const id = d.drawingAt({ x: e.clientX - r.left, y: e.clientY - r.top });
        const x = id === null ? undefined : d.get(id);
        if (!x) return;
        if (TEXT_KINDS.has(x.kind) && !x.locked) open(x.id);
        else properties?.(x.id);
    };
    host.addEventListener('dblclick', onDouble);
    return () => {
        offChange();
        host.removeEventListener('dblclick', onDouble);
    };
}
