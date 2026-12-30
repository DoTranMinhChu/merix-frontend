// @vitest-environment happy-dom
// Ca mẫu kiểu gộp từ broker_intelligence `test/drawing-templates-ui.test.tsx` (`750b1eb`).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { Show } from 'solid-js';
import type { Drawing, DrawingKind } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { CellDrawings, CellDrawingState } from '../../drawings/bind';
import { fakeDrawings } from '../../drawings/fakeDrawings';
import { loadTemplates } from '../../drawings/templates';
import { terminalT } from '../../i18n';
import { createDrawingStore } from '../../state/drawing';
import { createNotices } from '../../state/notices';
import { createWorkspaceStore } from '../../state/workspace';
import { DEFAULT_WORKSPACE } from '../../workspace/storage';
import { DrawingProperties } from './DrawingProperties';

const t = terminalT('vi');
const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));

afterEach(cleanup);

function memoryStorage() {
    const data = new Map<string, string>();
    return {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: () => null,
        length: 0,
    } satisfies Storage;
}

const shape = (id: string, kind: DrawingKind = 'trendline', extra: Partial<Drawing> = {}) =>
    ({
        id,
        kind,
        anchors: [
            { time: 1, price: 10 },
            { time: 2, price: 11 },
        ],
        style: {
            color: '#60A5FA',
            lineWidth: 1.5,
            lineStyle: 'solid',
            opacity: 1,
            fill: false,
            fontSize: 12,
        },
        locked: false,
        visible: true,
        ...extra,
    }) satisfies Drawing;

/** Một ô với các hình cho sẵn; bảng hiện khi `view.propertiesId` có giá trị, như trong `ChartCell`. */
function setup(initial: readonly Drawing[], state: CellDrawingState = 'ready') {
    const drawings = fakeDrawings(initial);
    let current = state;
    const listeners = new Set<(s: CellDrawingState) => void>();
    const binding: CellDrawings = {
        state: () => current,
        onState(cb) {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
        setSymbol: () => {},
        flush: () => {},
        destroy: () => {},
    };
    const cell = {
        chart: {
            drawings: () => drawings,
            setCrosshairStyle: vi.fn(),
            subscribeMeasure: () => () => {},
        },
    } as unknown as ChartCell;
    const storage = memoryStorage();
    let store!: ReturnType<typeof createDrawingStore>;
    let notices!: ReturnType<typeof createNotices>;
    render(() => {
        const workspace = createWorkspaceStore({
            initial: structuredClone(DEFAULT_WORKSPACE),
            storage: null,
            locale: 'vi',
        });
        notices = createNotices();
        store = createDrawingStore({ workspace, storage: null, notices });
        store.register(0, cell, binding);
        return (
            <Show when={store.view.propertiesId}>
                {(id) => (
                    <DrawingProperties
                        store={store}
                        drawingId={id()}
                        timeframe="1W"
                        variant="panel"
                        onClose={() => store.actions.openProperties(null)}
                        t={t}
                        locale="vi"
                        storage={storage}
                        notices={notices}
                    />
                )}
            </Show>
        );
    });
    const setState = (next: CellDrawingState) => {
        current = next;
        for (const cb of listeners) cb(next);
    };
    return { store, drawings, storage, setState, notices };
}

async function open(s: ReturnType<typeof setup>, id: string) {
    await settle();
    s.store.actions.openProperties(id);
    return screen.getByRole('dialog');
}

const pressed = (el: HTMLElement) => el.getAttribute('aria-pressed');

describe('DrawingProperties', () => {
    it('opens with focus inside and returns it on close', async () => {
        const opener = document.createElement('button');
        document.body.append(opener);
        opener.focus();
        const s = setup([shape('a', 'trendline', { name: 'Hỗ trợ' })]);
        const dialog = await open(s, 'a');
        // Tên truy cập được của hộp thoại là tên hình.
        expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
        expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe(
            'Hỗ trợ',
        );
        expect(dialog.contains(document.activeElement)).toBe(true);

        fireEvent.keyDown(dialog, { key: 'Escape' });
        expect(s.store.view.propertiesId).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
        await settle();
        expect(document.activeElement).toBe(opener);

        // Nút đóng cũng vậy.
        await open(s, 'a');
        fireEvent.click(screen.getByRole('button', { name: t('drawing.close') }));
        expect(s.store.view.propertiesId).toBeNull();
        opener.remove();
    });

    it('colour and opacity update the drawing', async () => {
        const s = setup([shape('a')]);
        const dialog = await open(s, 'a');
        const colour = within(dialog).getByRole('group', { name: t('style.colour') });
        fireEvent.click(within(colour).getByRole('button', { name: t('colour.red') }));
        expect(s.drawings.get('a')!.style.color).toBe('#EF4444');
        await settle();
        expect(pressed(within(colour).getByRole('button', { name: t('colour.red') }))).toBe('true');

        const opacity = within(dialog).getByLabelText<HTMLSelectElement>(t('style.opacity'));
        expect([...opacity.options].map((o) => o.value)).toEqual(['1', '0.75', '0.5', '0.25']);
        const hex = within(dialog).getByLabelText<HTMLInputElement>(t('style.hex'));
        // Như trình duyệt: hàng đợi vi tác vụ chạy hết giữa hai lần thao tác.
        opacity.value = '0.5';
        fireEvent.change(opacity);
        expect(s.drawings.get('a')!.style.opacity).toBe(0.5);
        await settle();

        hex.value = '#12abEF';
        fireEvent.change(hex);
        expect(s.drawings.get('a')!.style.color).toBe('#12ABEF');
        await settle();
        hex.value = 'đỏ';
        fireEvent.change(hex);
        expect(s.drawings.get('a')!.style.color).toBe('#12ABEF');
        expect(hex.getAttribute('aria-invalid')).toBe('true');
        // Câu báo sai nhìn thấy được, gắn vào ô.
        const why = document.getElementById(hex.getAttribute('aria-describedby')!)!;
        expect(why.textContent).toBe(t('style.hexInvalid'));
        expect(dialog.contains(why)).toBe(true);

        // Hoàn tác khi bảng đang mở: bảng đọc lại từ store, ô hex hiện lại màu thật.
        s.store.actions.undo();
        s.store.actions.undo();
        await settle();
        expect(pressed(within(colour).getByRole('button', { name: t('colour.red') }))).toBe('true');
        expect(opacity.value).toBe('1');
        expect(hex.value).toBe('#EF4444');
        expect(hex.getAttribute('aria-invalid')).toBe('false');
        expect(hex.hasAttribute('aria-describedby')).toBe(false);
        expect(document.getElementById(why.id)).toBeNull();
        s.store.actions.redo();
        await settle();
        expect(opacity.value).toBe('0.5');
    });

    it('fill only for fillable kinds', async () => {
        const s = setup([shape('a'), shape('r', 'rectangle')]);
        await open(s, 'a');
        expect(screen.queryByRole('button', { name: t('style.fill') })).toBeNull();
        s.store.actions.openProperties('r');
        const fill = screen.getByRole('button', { name: t('style.fill') });
        expect(pressed(fill)).toBe('false');
        fireEvent.click(fill);
        expect(s.drawings.get('r')!.style.fill).toBe(true);
    });

    it('a highlighter offers marker widths, a line the usual ones', async () => {
        const s = setup([shape('a'), shape('h', 'highlighter')]);
        const widths = () =>
            within(screen.getByRole('group', { name: t('style.width') }))
                .getAllByRole('button')
                .map((b) => b.getAttribute('aria-label'));
        await open(s, 'a');
        expect(widths()).toEqual(['1', '1.5', '2', '3', '4']);
        s.store.actions.openProperties('h');
        expect(widths()).toEqual(['6', '12', '18', '24']);
        fireEvent.click(screen.getByRole('button', { name: '18' }));
        expect(s.drawings.get('h')!.style.lineWidth).toBe(18);
    });

    it('scope switches between all and this timeframe', async () => {
        const s = setup([shape('a')]);
        await open(s, 'a');
        const all = screen.getByRole<HTMLInputElement>('radio', {
            name: t('drawing.allTimeframes'),
        });
        const here = screen.getByRole<HTMLInputElement>('radio', {
            name: t('drawing.thisTimeframe'),
        });
        expect(all.checked).toBe(true);
        fireEvent.click(here);
        expect(s.drawings.get('a')!.timeframes).toEqual(['1W']);
        await settle();
        expect(here.checked).toBe(true);
        fireEvent.click(all);
        expect(s.drawings.get('a')!.timeframes).toEqual([]);

        // Hình chỉ ở khung khác: không lựa chọn nào sáng, "Chỉ khung này" đổi sang khung này.
        s.store.actions.update('a', { timeframes: ['1D'] });
        await settle();
        expect(all.checked).toBe(false);
        expect(here.checked).toBe(false);
        fireEvent.click(here);
        expect(s.drawings.get('a')!.timeframes).toEqual(['1W']);
    });

    it('a short or lower-case hex is stored as the palette writes it', async () => {
        const s = setup([shape('a')]);
        const dialog = await open(s, 'a');
        const hex = within(dialog).getByLabelText<HTMLInputElement>(t('style.hex'));
        hex.value = '#f44';
        fireEvent.change(hex);
        expect(s.drawings.get('a')!.style.color).toBe('#FF4444');
        hex.value = '#ef4444';
        fireEvent.change(hex);
        await settle();
        expect(s.drawings.get('a')!.style.color).toBe('#EF4444');
        expect(hex.value).toBe('#EF4444');
        expect(pressed(within(dialog).getByRole('button', { name: t('colour.red') }))).toBe('true');
    });

    it('volume profile hides exclude-auction', async () => {
        const s = setup([shape('v', 'fixedRangeVolumeProfile')]);
        const dialog = await open(s, 'v');
        expect(dialog.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
        expect(dialog.textContent).not.toMatch(/ATO|ATC|auction|phiên/i);
        const rows = screen.getByLabelText<HTMLInputElement>(t('indicator.input.rows'));
        expect(rows.value).toBe('24');
        rows.value = '500';
        fireEvent.change(rows);
        expect(s.drawings.get('v')!.style.profileRows).toBe(200);
        const area = screen.getByLabelText<HTMLInputElement>(t('indicator.input.valueArea'));
        area.value = '68';
        fireEvent.change(area);
        expect(s.drawings.get('v')!.style.profileValueArea).toBe(68);
    });

    it('line options, text and name go through the store', async () => {
        const s = setup([shape('a'), shape('g', 'gannFan')]);
        await open(s, 'a');
        fireEvent.click(screen.getByRole('checkbox', { name: t('drawing.extendRight') }));
        expect(s.drawings.get('a')!.style.extendRight).toBe(true);
        const text = screen.getByLabelText<HTMLInputElement>(t('drawing.lineText'));
        text.value = 'Đỉnh';
        fireEvent.change(text);
        expect(s.drawings.get('a')!.text).toBe('Đỉnh');
        const along = screen.getByLabelText<HTMLSelectElement>(t('drawing.textAlong'));
        along.value = 'end';
        fireEvent.change(along);
        expect(s.drawings.get('a')!.style.textAlign).toBe('end');
        const name = screen.getByLabelText<HTMLInputElement>(t('objects.renameField'));
        name.value = 'Kháng cự';
        fireEvent.change(name);
        expect(s.drawings.get('a')!.name).toBe('Kháng cự');

        s.store.actions.openProperties('g');
        fireEvent.click(screen.getByRole('checkbox', { name: t('drawing.allAngles') }));
        expect(s.drawings.get('g')!.style.allAngles).toBe(true);
    });

    it('fib levels are edited through the store and can be undone', async () => {
        const s = setup([shape('f', 'fib')]);
        await open(s, 'f');
        const toggle = screen.getByRole('button', { name: t('fib.levels') });
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(toggle);
        fireEvent.click(screen.getByRole('button', { name: t('fib.add') }));
        expect(s.drawings.get('f')!.levels).toHaveLength(8);
        s.store.actions.undo();
        await settle();
        expect(document.querySelectorAll('.fib-level')).toHaveLength(7);

        // Tắt một mức bằng phím: tiêu điểm ở lại nút, Esc vẫn đóng bảng.
        const eye = screen.getByRole('button', { name: `${t('fib.visible')} 0.236` });
        eye.focus();
        fireEvent.click(eye);
        await settle();
        expect(s.drawings.get('f')!.levels!.find((l) => l.ratio === 0.236)!.visible).toBe(false);
        expect(document.activeElement).toBe(eye);
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(s.store.view.propertiesId).toBeNull();
    });

    it('template save then apply on another drawing', async () => {
        const s = setup([
            shape('a', 'trendline', {
                style: { ...shape('a').style, color: '#EF4444', lineWidth: 2, extendLeft: true },
            }),
            shape('b'),
        ]);
        await open(s, 'a');
        fireEvent.click(screen.getByRole('button', { name: t('drawing.templates') }));
        fireEvent.click(screen.getByRole('menuitem', { name: t('drawing.templateSaveAs') }));
        const name = screen.getByLabelText<HTMLInputElement>(t('drawing.templateName'));
        name.value = 'Đỏ 2px';
        fireEvent.submit(name.form!);
        // Tuỳ chọn của đường (kéo dài) không thuộc về kiểu.
        expect(loadTemplates(s.storage)).toEqual([
            {
                id: 'template:đỏ 2px',
                name: 'Đỏ 2px',
                style: {
                    color: '#EF4444',
                    lineWidth: 2,
                    lineStyle: 'solid',
                    opacity: 1,
                    fill: false,
                    fontSize: 12,
                },
            },
        ]);

        // Tên đã có thì không lưu lần hai.
        fireEvent.click(screen.getByRole('button', { name: t('drawing.templates') }));
        fireEvent.click(screen.getByRole('menuitem', { name: t('drawing.templateSaveAs') }));
        const again = screen.getByLabelText<HTMLInputElement>(t('drawing.templateName'));
        again.value = 'đỏ 2PX';
        fireEvent.submit(again.form!);
        expect(screen.getByText(t('names.taken'))).toBeDefined();
        fireEvent.keyDown(again, { key: 'Escape' });
        expect(s.store.view.propertiesId).toBe('a');

        s.store.actions.openProperties('b');
        fireEvent.click(screen.getByRole('button', { name: t('drawing.templates') }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Đỏ 2px' }));
        expect(s.drawings.get('b')!.style).toMatchObject({ color: '#EF4444', lineWidth: 2 });
        expect(s.drawings.get('b')!.style.extendLeft).toBeUndefined();

        // Xoá mẫu: nút ✕ là mục của menu, mũi tên đi tới được.
        fireEvent.click(screen.getByRole('button', { name: t('drawing.templates') }));
        const remove = screen.getByRole('menuitem', {
            name: `${t('drawing.templateDelete')}: Đỏ 2px`,
        });
        const apply = screen.getByRole('menuitem', { name: 'Đỏ 2px' });
        apply.focus();
        fireEvent.keyDown(apply, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(remove);
        fireEvent.click(remove);
        expect(loadTemplates(s.storage)).toEqual([]);
        // Thông báo kèm nút hoàn tác đem mẫu về.
        const notice = s.notices.list().at(-1)!;
        expect(t(notice.key!, notice.params)).toBe('Đã xoá mẫu “Đỏ 2px”');
        expect(notice.action?.labelKey).toBe('toast.undo');
        notice.action!.run();
        expect(loadTemplates(s.storage).map((x) => x.name)).toEqual(['Đỏ 2px']);
        fireEvent.click(screen.getByRole('button', { name: t('drawing.templates') }));
        expect(screen.getByRole('menuitem', { name: 'Đỏ 2px' })).toBeDefined();
    });

    it('a duplicate template name is described on the field', async () => {
        const s = setup([shape('a')]);
        await open(s, 'a');
        for (const attempt of [1, 2]) {
            fireEvent.click(screen.getByRole('button', { name: t('drawing.templates') }));
            fireEvent.click(screen.getByRole('menuitem', { name: t('drawing.templateSaveAs') }));
            const name = screen.getByLabelText<HTMLInputElement>(t('drawing.templateName'));
            name.value = 'Mẫu A';
            fireEvent.submit(name.form!);
            if (attempt === 2) {
                const error = document.getElementById(name.getAttribute('aria-describedby')!);
                expect(error?.textContent).toBe(t('names.taken'));
            }
        }
    });

    it('reset to the kind default', async () => {
        const s = setup([
            shape('h', 'highlighter', {
                style: { ...shape('h').style, color: '#EF4444', lineWidth: 6 },
            }),
            shape('a', 'trendline', {
                style: { ...shape('a').style, color: '#EF4444', lineWidth: 4 },
            }),
        ]);
        await open(s, 'h');
        fireEvent.click(screen.getByRole('button', { name: t('drawing.templates') }));
        fireEvent.click(screen.getByRole('menuitem', { name: t('drawing.templateDefault') }));
        expect(s.drawings.get('h')!.style).toMatchObject({
            color: '#FBBF24',
            lineWidth: 12,
            opacity: 0.5,
        });
        s.store.actions.openProperties('a');
        fireEvent.click(screen.getByRole('button', { name: t('drawing.templates') }));
        fireEvent.click(screen.getByRole('menuitem', { name: t('drawing.templateDefault') }));
        expect(s.drawings.get('a')!.style).toMatchObject({ color: '#60A5FA', lineWidth: 1.5 });
        // Một bước hoàn tác.
        s.store.actions.undo();
        expect(s.drawings.get('a')!.style).toMatchObject({ color: '#EF4444', lineWidth: 4 });
    });

    it('a cell that is not ready shows the drawing but refuses edits', async () => {
        const s = setup([shape('a')]);
        const dialog = await open(s, 'a');
        s.setState('loading');
        await settle();
        const swatch = within(dialog).getByRole('button', { name: t('colour.red') });
        expect((swatch as HTMLButtonElement).disabled).toBe(true);
        expect(
            screen.getByRole<HTMLInputElement>('radio', { name: t('drawing.thisTimeframe') })
                .disabled,
        ).toBe(true);
        // Bấm thẳng (bỏ qua `disabled`) vẫn bị store từ chối.
        swatch.removeAttribute('disabled');
        fireEvent.click(swatch);
        expect(s.drawings.get('a')!.style.color).toBe('#60A5FA');
    });

    it('a locked drawing keeps its style until unlocked', async () => {
        const s = setup([shape('a', 'trendline', { locked: true })]);
        const dialog = await open(s, 'a');
        const swatch = within(dialog).getByRole<HTMLButtonElement>('button', {
            name: t('colour.red'),
        });
        expect(swatch.disabled).toBe(true);
        const lock = screen.getByRole('button', { name: t('drawing.lock') });
        expect(pressed(lock)).toBe('true');
        fireEvent.click(lock);
        expect(s.drawings.get('a')!.locked).toBe(false);
        await settle();
        expect(swatch.disabled).toBe(false);
    });

    it('the sheet variant is the same dialog at the bottom of the screen', async () => {
        const s = setup([shape('a')]);
        await settle();
        render(() => (
            <DrawingProperties
                store={s.store}
                drawingId="a"
                timeframe="1D"
                variant="sheet"
                onClose={() => {}}
                t={t}
                locale="vi"
                storage={null}
            />
        ));
        const dialog = screen.getByRole('dialog');
        expect(dialog.classList.contains('sheet')).toBe(true);
        expect(within(dialog).getByRole('group', { name: t('style.colour') })).toBeDefined();
    });
});
