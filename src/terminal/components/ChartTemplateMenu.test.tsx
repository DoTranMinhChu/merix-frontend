// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createWorkspaceStore } from '../state/workspace';
import { DEFAULT_WORKSPACE } from '../workspace/storage';
import { loadChartTemplates, saveChartTemplate } from '../workspace/templates';
import { ChartTemplateMenu } from './ChartTemplateMenu';

afterEach(cleanup);

function setup() {
    const data = new Map<string, string>();
    const storage = {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
    } as Storage;
    const push = vi.fn(() => 1);
    let store!: ReturnType<typeof createWorkspaceStore>;
    render(() => {
        store = createWorkspaceStore({
            initial: DEFAULT_WORKSPACE,
            storage: null,
            locale: 'vi',
        });
        return (
            <ChartTemplateMenu
                ws={store.ws}
                actions={store.actions}
                locale="vi"
                storage={storage}
                notices={{ push }}
            />
        );
    });
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Mẫu biểu đồ' }));
    return { storage, push, open, ws: () => store.ws, actions: () => store.actions };
}

const item = (name: string) => screen.getByRole('menuitem', { name });

describe('ChartTemplateMenu', () => {
    it('saves the active chart under a name', () => {
        const { storage, open } = setup();
        open();
        expect(screen.getByText('Chưa có mẫu nào')).toBeTruthy();
        fireEvent.click(item('Lưu mẫu biểu đồ…'));
        const input = screen.getByRole('textbox', { name: 'Tên mẫu' });
        fireEvent.submit(input.closest('form')!);
        expect(screen.getByRole('alert').textContent).toBe('Nhập tên');
        fireEvent.input(input, { target: { value: 'Ngắn hạn' } });
        fireEvent.submit(input.closest('form')!);
        expect(loadChartTemplates(storage).map((t) => t.name)).toEqual(['Ngắn hạn']);
        expect(screen.queryByRole('textbox')).toBeNull();
    });

    const saveAs = (open: () => void, name: string) => {
        open();
        fireEvent.click(item('Lưu mẫu biểu đồ…'));
        const input = screen.getByRole('textbox', { name: 'Tên mẫu' });
        fireEvent.input(input, { target: { value: name } });
        fireEvent.submit(input.closest('form')!);
    };

    it('says a template was saved, and offers to undo a replaced one', () => {
        const { storage, open, push } = setup();
        saveChartTemplate('Swing', { ...DEFAULT_WORKSPACE.slots[0]!, chartType: 'renko' }, storage);
        const [old] = loadChartTemplates(storage);
        saveAs(open, 'Ngắn hạn');
        expect(push).toHaveBeenLastCalledWith('template.saved', { name: 'Ngắn hạn' });
        // Cùng tên khác hoa thường: thay mẫu cũ, có hoàn tác.
        saveAs(open, 'swing');
        const [key, params, action] = push.mock.lastCall as unknown as [
            string,
            object,
            { labelKey: string; run(): void },
        ];
        expect([key, params, action.labelKey]).toEqual([
            'template.replaced',
            { name: 'swing' },
            'toast.undo',
        ]);
        expect(loadChartTemplates(storage)[0]).toMatchObject({
            name: 'swing',
            chartType: 'regular',
        });
        action.run();
        expect(loadChartTemplates(storage)).toEqual([
            old,
            expect.objectContaining({ name: 'Ngắn hạn' }),
        ]);
    });

    it('takes a template name of up to 60 characters', () => {
        const { storage, open } = setup();
        saveAs(open, 'x'.repeat(50));
        expect(loadChartTemplates(storage).map((t) => t.name)).toEqual(['x'.repeat(50)]);
        saveAs(open, 'y'.repeat(61));
        expect(screen.getByRole('alert').textContent).toBe('Tối đa 60 ký tự');
    });

    it('applies a template to the active chart', () => {
        const { storage, open, push, ws } = setup();
        saveChartTemplate(
            'Tuần',
            { ...DEFAULT_WORKSPACE.slots[0]!, timeframe: '1W', indicators: [] },
            storage,
        );
        open();
        fireEvent.click(item('Tuần'));
        expect(ws().slots[0]).toMatchObject({ timeframe: '1W', symbol: 'VNINDEX', indicators: [] });
        expect(ws().slots[1]!.timeframe).toBe('1D');
        expect(push).toHaveBeenCalledWith(
            'template.applied',
            { name: 'Tuần' },
            expect.objectContaining({ labelKey: 'toast.undo' }),
        );
    });

    const lastUndo = (push: ReturnType<typeof setup>['push']) =>
        (push.mock.calls.at(-1) as unknown as [string, object, { run(): void }])[2];

    it('undoes an apply, synced timeframes included, unless the chart changed since', () => {
        const { storage, open, push, ws, actions } = setup();
        saveChartTemplate(
            'Tuần',
            { ...DEFAULT_WORKSPACE.slots[0]!, timeframe: '1W', indicators: [] },
            storage,
        );
        actions().setLayout('two');
        actions().setSync('timeframe', true);
        open();
        fireEvent.click(item('Tuần'));
        expect(ws().slots[1]!.timeframe).toBe('1W');
        actions().setSlot(0, { range: 'ALL' });
        lastUndo(push).run();
        expect(ws().slots[0]).toMatchObject({ timeframe: '1D', range: 'ALL' });
        expect(ws().slots[0]!.indicators).toHaveLength(
            DEFAULT_WORKSPACE.slots[0]!.indicators.length,
        );
        expect(ws().slots[1]!.timeframe).toBe('1D');

        open();
        fireEvent.click(item('Tuần'));
        const undo = lastUndo(push);
        actions().setSlot(0, { seriesType: 'line' });
        undo.run();
        expect(ws().slots[0]).toMatchObject({ timeframe: '1W', seriesType: 'line' });
        expect(push).toHaveBeenLastCalledWith('template.undoStale');
    });

    it('deletes with undo', () => {
        const { storage, open, push } = setup();
        saveChartTemplate('A', DEFAULT_WORKSPACE.slots[0]!, storage);
        open();
        fireEvent.click(item('Xoá mẫu A'));
        expect(loadChartTemplates(storage)).toEqual([]);
        const [key, params, action] = push.mock.calls[0] as unknown as [
            string,
            object,
            { labelKey: string; run(): void },
        ];
        expect([key, params, action.labelKey]).toEqual([
            'template.deleted',
            { name: 'A' },
            'toast.undo',
        ]);
        action.run();
        expect(loadChartTemplates(storage).map((t) => t.name)).toEqual(['A']);
    });
});
