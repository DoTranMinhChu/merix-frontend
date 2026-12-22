// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import type { IndicatorInstance } from '../indicators/instance';
import { DEFAULT_WORKSPACE } from '../workspace/storage';
import { applySetWithUndo, removeWithUndo } from './indicators';
import type { NoticeAction } from './notices';
import { createWorkspaceStore } from './workspace';

const LIST: IndicatorInstance[] = [
    { id: 'sma:a', defId: 'sma' },
    { id: 'rsi:a', defId: 'rsi', params: { length: 9 } },
    { id: 'macd:a', defId: 'macd' },
];

function store() {
    return createRoot(() =>
        createWorkspaceStore({
            initial: {
                ...DEFAULT_WORKSPACE,
                slots: DEFAULT_WORKSPACE.slots.map((slot, i) =>
                    i === 0 ? { ...slot, indicators: LIST } : slot,
                ),
            },
            storage: null,
            locale: 'vi',
        }),
    );
}

const ids = (list: readonly IndicatorInstance[]) => list.map((each) => each.id);

describe('removeWithUndo', () => {
    it('remove offers undo that restores at the same place', () => {
        const { ws, actions } = store();
        const push = vi.fn();
        const list = () => ws.slots[0]!.indicators;
        removeWithUndo(actions, { push }, 0, 'rsi:a', 'RSI 9', list);
        expect(ids(list())).toEqual(['sma:a', 'macd:a']);
        expect(push).toHaveBeenCalledWith(
            'legend.removed',
            { name: 'RSI 9' },
            expect.objectContaining({ labelKey: 'toast.undo' }),
        );
        (push.mock.calls[0]![2] as NoticeAction).run();
        expect(ids(list())).toEqual(['sma:a', 'rsi:a', 'macd:a']);
        // Bản khôi phục giữ cả tham số đã đổi.
        expect(list()[1]!.params).toEqual({ length: 9 });
    });

    it('undo after the list changed still puts it back once', () => {
        const { ws, actions } = store();
        const push = vi.fn();
        const list = () => ws.slots[0]!.indicators;
        removeWithUndo(actions, { push }, 0, 'rsi:a', 'RSI 9', list);
        actions.removeIndicator(0, 'sma:a');
        const undo = push.mock.calls[0]![2] as NoticeAction;
        undo.run();
        expect(ids(list())).toEqual(['macd:a', 'rsi:a']);
        undo.run();
        expect(ids(list())).toEqual(['macd:a', 'rsi:a']);
    });

    it('apply offers undo that restores the exact list', () => {
        const store_ = store();
        const { ws, actions } = store_;
        const push = vi.fn();
        const set: IndicatorInstance[] = [
            { id: 'ema:n', defId: 'ema' },
            { id: 'stochastic:n', defId: 'stochastic' },
        ];
        applySetWithUndo(store_, { push }, 0, set, 'Bộ');
        expect(ids(ws.slots[0]!.indicators)).toEqual(['ema:n', 'stochastic:n']);
        expect(push).toHaveBeenCalledWith(
            'indicators.templateApplied',
            { name: 'Bộ' },
            expect.objectContaining({ labelKey: 'toast.undo' }),
        );
        // Chiều cao khung đổi sau khi áp không tính là sửa.
        actions.setIndicatorHeights(0, { 'stochastic:n': 0.3 });
        expect(ws.slots[0]!.indicators[1]!.height).toBe(0.3);
        (push.mock.calls[0]![2] as NoticeAction).run();
        // `reconcile` sửa mảng của store tại chỗ: hoàn tác vẫn ra đúng danh sách cũ, cả tham số.
        expect(ws.slots[0]!.indicators).toEqual(LIST);
    });

    it('apply undo refuses after an edit or a hidden cell', () => {
        const store_ = store();
        const { ws, actions } = store_;
        const push = vi.fn();
        applySetWithUndo(store_, { push }, 0, [{ id: 'ema:n', defId: 'ema' }], 'Bộ');
        actions.updateIndicator(0, 'ema:n', { params: { length: 30 } });
        (push.mock.calls[0]![2] as NoticeAction).run();
        expect(ids(ws.slots[0]!.indicators)).toEqual(['ema:n']);
        expect(push).toHaveBeenLastCalledWith('indicators.templateUndoStale');

        actions.setLayout('two');
        applySetWithUndo(store_, { push }, 1, [{ id: 'rsi:n', defId: 'rsi' }], 'Bộ');
        actions.setLayout('single');
        (push.mock.calls.at(-1)![2] as NoticeAction).run();
        expect(ids(ws.slots[1]!.indicators)).toEqual(['rsi:n']);
        expect(push).toHaveBeenLastCalledWith('indicators.templateUndoStale');
    });

    it('an unknown id removes nothing and says nothing', () => {
        const { ws, actions } = store();
        const push = vi.fn();
        removeWithUndo(actions, { push }, 0, 'ema:x', 'EMA', () => ws.slots[0]!.indicators);
        expect(push).not.toHaveBeenCalled();
        expect(ids(ws.slots[0]!.indicators)).toEqual(ids(LIST));
    });
});
