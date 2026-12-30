// @vitest-environment happy-dom
// Ca kiểm chép từ broker_intelligence `test/fib-levels-ui.test.tsx` (`750b1eb`), viết lại bằng
// `@solidjs/testing-library`; nhãn tiếng Anh như bản BI.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import type { Drawing, FibLevel } from '@merix/chart';
import { terminalT } from '../../i18n';
import { en } from '../../i18n/en';
import { FibLevels } from './FibLevels';

const FIB: Drawing = {
    id: 'fib-1',
    kind: 'fib',
    anchors: [
        { time: 1, price: 100 },
        { time: 2, price: 200 },
    ],
    style: {
        color: '#60A5FA',
        lineWidth: 1.5,
        lineStyle: 'solid',
        opacity: 1,
        fill: true,
        fontSize: 12,
    },
    locked: false,
    visible: true,
};

describe('the fib level editor', () => {
    /** What the panel asked the store to write, in order. */
    let written: (readonly FibLevel[] | null)[];

    beforeEach(() => {
        written = [];
        const [drawing, setDrawing] = createSignal(FIB);
        render(() => (
            <FibLevels
                drawing={drawing()}
                locale="en"
                t={terminalT('en')}
                disabled={false}
                onLevels={(levels) => {
                    written.push(levels);
                    const next = { ...drawing() };
                    if (levels === null) delete (next as { levels?: unknown }).levels;
                    else next.levels = [...levels];
                    setDrawing(next);
                }}
            />
        ));
    });
    afterEach(cleanup);

    const rows = () => [...document.querySelectorAll('.fib-level')];
    const ratios = () =>
        rows().map((row) => row.querySelector<HTMLInputElement>('.fib-ratio')!.value);
    const byLabel = (label: string) => screen.getByLabelText(label);

    it('opens on the levels the drawing is actually using', () => {
        expect(ratios()).toEqual(['0', '0.236', '0.382', '0.5', '0.618', '0.786', '1']);
        // Giá của mức theo hai neo, hai chữ số lẻ.
        expect(rows()[4]!.querySelector('.fib-price')!.textContent).toBe('161.80');
    });

    it('adds a level', () => {
        fireEvent.click(byLabel(en['fib.add']));
        expect(written.at(-1)).toHaveLength(8);
        expect(rows()).toHaveLength(8);
    });

    it('removes the level that was asked about', () => {
        fireEvent.click(byLabel(`${en['fib.remove']} 0.5`));
        expect(written.at(-1)?.map((level) => level.ratio)).not.toContain(0.5);
        expect(written.at(-1)).toHaveLength(6);
    });

    it('changes a ratio', () => {
        const field = rows()[4]!.querySelector<HTMLInputElement>('.fib-ratio')!;
        field.value = '0.705';
        fireEvent.change(field);
        expect(written.at(-1)?.map((level) => level.ratio)).toContain(0.705);
        // Không phải số: không ghi, và nói vì sao.
        field.value = '';
        fireEvent.change(field);
        expect(written).toHaveLength(1);
        expect(screen.getByRole('alert').id).toBe(field.getAttribute('aria-describedby'));
    });

    it('0,618 typed key by key is a ratio, not 618', () => {
        const field = rows()[3]!.querySelector<HTMLInputElement>('.fib-ratio')!;
        field.value = '';
        for (const key of '0,65') fireEvent.input(field, { target: { value: field.value + key } });
        fireEvent.change(field);
        expect(ratios()).toEqual(['0', '0.236', '0.382', '0.618', '0.65', '0.786', '1']);
        // Mức trên 1 và mức âm đều dùng được.
        const last = rows()[6]!.querySelector<HTMLInputElement>('.fib-ratio')!;
        last.value = '-0,272';
        fireEvent.change(last);
        expect(ratios()[0]).toBe('-0.272');
    });

    it('an arrow key moves the level and focus goes with it', () => {
        const field = rows()[1]!.querySelector<HTMLInputElement>('.fib-ratio')!;
        field.focus();
        fireEvent.keyDown(field, { key: 'ArrowUp' });
        expect(ratios()[1]).toBe('0.237');
        // Từ chữ đang gõ, chưa rời ô; dấu nào cũng là dấu thập phân.
        field.value = '1,618';
        fireEvent.keyDown(field, { key: 'ArrowUp' });
        expect(ratios()).toEqual(['0', '0.382', '0.5', '0.618', '0.786', '1', '1.619']);
        expect(document.activeElement).toBe(rows()[6]!.querySelector('.fib-ratio'));
    });

    it('a ratio another level has is refused, and that level keeps its label and colour', () => {
        const input = (row: number, name: string) =>
            rows()[row]!.querySelector<HTMLInputElement>(`.${name}`)!;
        fireEvent.change(input(3, 'fib-label'), { target: { value: 'Half' } });
        fireEvent.click(rows()[3]!.querySelectorAll('.swatch')[2]!);
        const before = written.length;

        const last = input(6, 'fib-ratio');
        last.focus();
        fireEvent.change(last, { target: { value: '0,5' } });
        expect(screen.getByRole('alert').textContent).toBe(en['fib.taken']);
        expect(screen.getByRole('alert').id).toBe(last.getAttribute('aria-describedby'));
        expect(document.activeElement).toBe(last);
        // Gõ lại đúng tỉ lệ cũ: hết lỗi, không ghi gì.
        fireEvent.change(last, { target: { value: '1' } });
        expect(screen.queryByRole('alert')).toBeNull();
        expect(written).toHaveLength(before);

        // Mũi tên: dừng ở tỉ lệ đã có, bấm nữa thì qua.
        const below = input(2, 'fib-ratio');
        below.focus();
        fireEvent.change(below, { target: { value: '0.499' } });
        fireEvent.keyDown(below, { key: 'ArrowUp' });
        expect(screen.getByRole('alert').textContent).toBe(en['fib.taken']);
        expect(written).toHaveLength(before + 1);
        fireEvent.keyDown(below, { key: 'ArrowUp' });
        expect(screen.queryByRole('alert')).toBeNull();
        expect(ratios()).toEqual(['0', '0.236', '0.5', '0.501', '0.618', '0.786', '1']);
        expect(document.activeElement).toBe(input(3, 'fib-ratio'));
        expect(written.at(-1)?.find((level) => level.ratio === 0.5)).toEqual({
            ratio: 0.5,
            visible: true,
            label: 'Half',
            color: '#EF4444',
        });
    });

    it('a ratio that moves the level keeps focus on that level', () => {
        const field = rows()[4]!.querySelector<HTMLInputElement>('.fib-ratio')!;
        field.focus();
        field.value = '0.1';
        fireEvent.change(field);
        expect(ratios()).toEqual(['0', '0.1', '0.236', '0.382', '0.5', '0.786', '1']);
        expect(document.activeElement).toBe(rows()[1]!.querySelector('.fib-ratio'));
        // Tab sang ô nhãn rồi mới đổi (`change` khi rời ô): tiêu điểm sang ô nhãn của hàng mới.
        const again = rows()[1]!.querySelector<HTMLInputElement>('.fib-ratio')!;
        again.value = '0.9';
        rows()[1]!.querySelector<HTMLInputElement>('.fib-label')!.focus();
        fireEvent.change(again);
        expect(document.activeElement).toBe(rows()[5]!.querySelector('.fib-label'));
    });

    it('switches a level off without losing it', () => {
        const toggle = byLabel(`${en['fib.visible']} 0.236`);
        expect(toggle.getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(toggle);
        const level = written.at(-1)?.find((candidate) => candidate.ratio === 0.236);
        expect(level?.visible).toBe(false);
        expect(byLabel(`${en['fib.visible']} 0.236`).getAttribute('aria-pressed')).toBe('false');
    });

    it('recolours one level', () => {
        const swatches = rows()[4]!.querySelectorAll<HTMLButtonElement>('.swatch');
        fireEvent.click(swatches[2]!);
        const level = written.at(-1)?.find((candidate) => candidate.ratio === 0.618);
        expect(level?.color).toBe('#EF4444');
    });

    it('labels one level', () => {
        const field = rows()[4]!.querySelector<HTMLInputElement>('.fib-label')!;
        field.value = 'Golden';
        fireEvent.change(field);
        const level = written.at(-1)?.find((candidate) => candidate.ratio === 0.618);
        expect(level?.label).toBe('Golden');
    });

    it('hands the whole set back to the defaults', () => {
        fireEvent.click(byLabel(en['fib.add']));
        fireEvent.click(byLabel(en['fib.reset']));
        expect(written.at(-1)).toBeNull();
        expect(rows()).toHaveLength(7);
    });

    it('keeps focus on the control that was used', () => {
        const toggle = byLabel(`${en['fib.visible']} 0.236`);
        toggle.focus();
        fireEvent.click(toggle);
        expect(document.activeElement).toBe(toggle);
        expect(toggle.getAttribute('aria-pressed')).toBe('false');

        const ratio = byLabel(`${en['fib.ratio']} 0.618`) as HTMLInputElement;
        ratio.focus();
        ratio.value = '0.65';
        fireEvent.change(ratio);
        expect(written.at(-1)?.map((level) => level.ratio)).toContain(0.65);
        expect(document.activeElement).toBe(ratio);
        expect(ratio.value).toBe('0.65');
    });

    it('refuses to leave a fib with no levels at all', () => {
        for (const ratio of ['0', '0.236', '0.382', '0.5', '0.618', '0.786']) {
            fireEvent.click(byLabel(`${en['fib.remove']} ${ratio}`));
        }
        expect(rows()).toHaveLength(1);
        expect(screen.queryByLabelText(`${en['fib.remove']} 1`)).toBeNull();
    });
});

it.each(['vi', 'en'] as const)('1.618 and 1,618 are the same ratio in %s', (locale) => {
    const seen: number[][] = [];
    for (const text of ['1.618', '1,618']) {
        render(() => (
            <FibLevels
                drawing={FIB}
                locale={locale}
                t={terminalT(locale)}
                disabled={false}
                onLevels={(levels) => seen.push(levels!.map((level) => level.ratio))}
            />
        ));
        const field = document.querySelectorAll<HTMLInputElement>('.fib-ratio')[6]!;
        field.value = text;
        fireEvent.keyDown(field, { key: 'ArrowUp' });
        expect(seen.at(-1)).toContain(1.619);
        field.value = text;
        fireEvent.change(field);
        expect(seen.at(-1)).toContain(1.618);
        cleanup();
    }
});

describe('a locked fib', () => {
    afterEach(cleanup);

    it('shows its levels but every control is off', () => {
        render(() => (
            <FibLevels
                drawing={FIB}
                locale="vi"
                t={terminalT('vi')}
                disabled
                onLevels={() => {
                    throw new Error('no write');
                }}
            />
        ));
        // Nhãn theo số của tiếng Việt.
        expect(screen.getByLabelText('Bỏ mức 0,5')).toBeDefined();
        const controls = [...document.querySelectorAll<HTMLButtonElement>('button, input')];
        expect(controls.length).toBeGreaterThan(10);
        expect(controls.every((c) => c.disabled)).toBe(true);
    });
});
