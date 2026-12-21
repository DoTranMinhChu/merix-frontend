import { describe, expect, it } from 'vitest';
import {
    applySync,
    DEFAULT_WORKSPACE,
    openSymbol,
    readWorkspace,
    rememberSymbol,
    setLayout,
    visibleSlots,
    writeWorkspace,
    type TerminalWorkspace,
} from './storage';

const ws = (patch: Partial<TerminalWorkspace>): TerminalWorkspace => ({
    ...DEFAULT_WORKSPACE,
    ...patch,
});

describe('readWorkspace', () => {
    it('mặc định khi thiếu, hỏng hoặc phiên bản lạ', () => {
        for (const raw of [null, 'not json', '[]', '{"version":2}', '{']) {
            expect(readWorkspace(raw)).toEqual(DEFAULT_WORKSPACE);
        }
    });

    it('từng trường hỏng về mặc định của chính nó', () => {
        const raw =
            '{"version":1,"layout":"nine","activeSlot":7,"uiScale":2,"slots":[{"symbol":"fpt","timeframe":"5m","seriesType":"heikin","range":"2Y","quick":["ma20","x","ma20"]}]}';
        const r = readWorkspace(raw);
        expect(r.layout).toBe('single');
        expect(r.activeSlot).toBe(0);
        expect(r.uiScale).toBe(1);
        expect(r.slots[0]).toEqual({
            symbol: 'FPT',
            timeframe: '1D',
            seriesType: 'candlestick',
            range: '6M',
            quick: ['ma20'],
        });
        expect(r.slots).toHaveLength(8);
        expect(r.slots[1]!.symbol).toBe('FPT');
    });

    it('mã "<x>" ở ô 2 về mặc định của ô', () => {
        const raw = JSON.stringify({ version: 1, slots: [{}, {}, { symbol: '<x>' }] });
        expect(readWorkspace(raw).slots[2]!.symbol).toBe('HPG');
    });

    it('kẹp bề rộng thanh bên', () => {
        const width = (w: number) =>
            readWorkspace(JSON.stringify({ version: 1, sidebar: { width: w } })).sidebar.width;
        expect(width(9999)).toBe(560);
        expect(width(10)).toBe(260);
    });

    it('công cụ vẽ: thiếu thì mặc định, từng trường hỏng về mặc định riêng', () => {
        expect(readWorkspace('{"version":1}').tools).toEqual({
            cursor: 'cross',
            magnet: false,
            stay: false,
        });
        const raw = JSON.stringify({
            version: 1,
            tools: { cursor: 'laser', magnet: true, stay: 'yes' },
        });
        expect(readWorkspace(raw).tools).toEqual({ cursor: 'cross', magnet: true, stay: false });
        const eraser = JSON.stringify({ version: 1, tools: { cursor: 'eraser', stay: true } });
        expect(readWorkspace(eraser).tools).toEqual({
            cursor: 'eraser',
            magnet: false,
            stay: true,
        });
    });

    it('trang "objects" của thanh bên đọc lại được', () => {
        const sidebar = { collapsed: false, width: 320, page: 'objects' };
        let raw: string | null = null;
        const storage = { setItem: (_k: string, v: string) => void (raw = v) } as Storage;
        writeWorkspace(ws({ sidebar: sidebar as TerminalWorkspace['sidebar'] }), storage);
        expect(readWorkspace(raw).sidebar).toEqual(sidebar);
    });

    it('giữ ô đang chọn khi bố cục đủ chỗ', () => {
        const raw = JSON.stringify({ version: 1, layout: 'eight', activeSlot: 7 });
        expect(readWorkspace(raw).activeSlot).toBe(7);
    });
});

describe('applySync', () => {
    it('đồng bộ mã khi bật, chỉ ô đó khi tắt', () => {
        const on = applySync(ws({ sync: { ...DEFAULT_WORKSPACE.sync, symbol: true } }), 0, {
            symbol: 'SSI',
        });
        expect(on.slots.every((s) => s.symbol === 'SSI')).toBe(true);
        const off = applySync(DEFAULT_WORKSPACE, 0, { symbol: 'SSI' });
        expect(off.slots.map((s) => s.symbol)).toEqual([
            'SSI',
            ...DEFAULT_WORKSPACE.slots.slice(1).map((s) => s.symbol),
        ]);
    });

    it('trục khung giờ độc lập với trục mã', () => {
        const on = applySync(ws({ sync: { ...DEFAULT_WORKSPACE.sync, timeframe: true } }), 0, {
            timeframe: '1W',
        });
        expect(on.slots.every((s) => s.timeframe === '1W')).toBe(true);
        expect(on.slots.map((s) => s.symbol)).toEqual(DEFAULT_WORKSPACE.slots.map((s) => s.symbol));
    });
});

describe('setLayout', () => {
    it('đưa ô chọn và ô phóng to về trong phạm vi, không đổi slots', () => {
        const from = ws({ layout: 'eight', activeSlot: 6, maximizedSlot: 5 });
        const to = setLayout(from, 'quad');
        expect(to.activeSlot).toBe(0);
        expect(to.maximizedSlot).toBeNull();
        expect(to.slots).toBe(from.slots);
    });
});

describe('visibleSlots', () => {
    it('theo chế độ, bố cục và ô phóng to', () => {
        expect(visibleSlots(ws({ layout: 'eight', activeSlot: 3 }), 'phone')).toEqual([3]);
        expect(visibleSlots(ws({ layout: 'quad' }), 'desktop')).toEqual([0, 1, 2, 3]);
        expect(visibleSlots(ws({ layout: 'quad', maximizedSlot: 2 }), 'desktop')).toEqual([2]);
    });
});

describe('rememberSymbol, openSymbol, writeWorkspace', () => {
    it('giữ 8 mã, mới nhất trước, không trùng', () => {
        let w = DEFAULT_WORKSPACE;
        for (let i = 0; i < 9; i++) w = rememberSymbol(w, `S${i}`);
        expect(w.recentSymbols).toHaveLength(8);
        expect(w.recentSymbols[0]).toBe('S8');
        w = rememberSymbol(w, 'S3');
        expect(w.recentSymbols[0]).toBe('S3');
        expect(w.recentSymbols.filter((s) => s === 'S3')).toHaveLength(1);
    });

    it('openSymbol đặt mã vào ô đang chọn và danh sách gần đây', () => {
        const r = openSymbol(DEFAULT_WORKSPACE, 'HPG');
        expect(r.slots[0]!.symbol).toBe('HPG');
        expect(r.recentSymbols[0]).toBe('HPG');
    });

    it('writeWorkspace trả false khi setItem ném lỗi hoặc không có kho', () => {
        const bad = {
            setItem: () => {
                throw new Error('SecurityError');
            },
        } as unknown as Storage;
        expect(writeWorkspace(DEFAULT_WORKSPACE, bad)).toBe(false);
        expect(writeWorkspace(DEFAULT_WORKSPACE, null)).toBe(false);
    });
});
