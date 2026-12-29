// Chép từ broker_intelligence `frontend/test/completion.test.ts` (`750b1eb`); đã sửa: tên do công
// thức khai báo lấy từ `KnownNames` (lần kiểm gần nhất của worker) thay vì biên dịch tại chỗ.
import { describe, expect, it } from 'vitest';
import { completionsAt, type KnownNames } from './completion';

const KNOWN: KnownNames = {
    inputs: [{ name: 'length', type: 'int' }],
    imports: [{ name: 'base', path: 'rsi_plus' }],
    functions: [{ name: 'spread', parameters: ['a', 'b'] }],
};

const names = (source: string, known: KnownNames | null = null, caret = source.length) =>
    completionsAt(source, caret, known).items.map((item) => item.name);

describe('completion', () => {
    it('offers functions that start with what was typed', () => {
        expect(names('x = sm')).toContain('sma');
    });

    it('offers the bar series too', () => {
        expect(names('x = clo')).toContain('close');
    });

    it('orders a prefix match ahead of a match in the middle', () => {
        expect(names('x = ema')[0]).toBe('ema');
    });

    it('matches inside a name as well, for a name half-remembered', () => {
        expect(names('x = cross')).toEqual(expect.arrayContaining(['crossover', 'crossunder']));
    });

    it('offers nothing when nothing has been typed, or right after a number', () => {
        expect(names('x = ')).toEqual([]);
        expect(names('x = 12')).toEqual([]);
    });

    it('no completion inside strings and comments', () => {
        for (const source of [
            'plot(close, title = "clo',
            'x = "a\\" clo',
            '// sm',
            '/* first\n sm',
        ]) {
            expect(names(source), source).toEqual([]);
        }
        expect(names('x = "//" + clo')).toContain('close');
        expect(names('/* a */ clo')).toContain('close');
    });

    it('completes the identifier under the caret and reports the range to replace', () => {
        const source = 'x = sma(clo, 20)';
        const caret = source.indexOf('clo') + 3;
        const result = completionsAt(source, caret, null);
        expect(result.items.map((item) => item.name)).toContain('close');
        expect(source.slice(result.from, result.to)).toBe('clo');
    });

    it('completion offers names from the last good check while the file is broken', () => {
        const broken = 'plot(sma(\nx = ';
        expect(names(`${broken}bas`, KNOWN)).toContain('base');
        expect(names(`${broken}len`, KNOWN)).toContain('length');
        expect(names(`${broken}spr`, KNOWN)).toContain('spread');
    });

    it('offers a name assigned on an earlier line, not the one being assigned', () => {
        expect(names('average = ema(close, 20)\nx = aver')).toContain('average');
        expect(names('total = tot')).not.toContain('total');
        expect(names('/*\nghost = 1\n*/\nx = gho')).toEqual([]);
    });

    it('says what each one is', () => {
        const item = (source: string, name: string) =>
            completionsAt(source, source.length, KNOWN).items.find((i) => i.name === name);
        expect(item('x = sma', 'sma')?.detail).toContain('source');
        expect(item('x = sma', 'sma')?.detail).toContain('length');
        expect(item('x = clos', 'close')?.kind).toBe('series');
        expect(item('x = spr', 'spread')).toMatchObject({ detail: '(a, b)', kind: 'function' });
        expect(item('x = bas', 'base')).toMatchObject({ detail: 'rsi_plus', kind: 'import' });
        expect(item('x = leng', 'length')).toMatchObject({ detail: 'int', kind: 'local' });
    });

    it('keeps the list short enough to read', () => {
        expect(names('x = e').length).toBeLessThanOrEqual(12);
    });

    it('scans for assignments one line at a time', () => {
        const source = `${'\n'.repeat(2000)}total = 1\n${'\n'.repeat(2000)}x = tot`;
        const exec = RegExp.prototype.exec;
        let scanned = 0;
        let lines = 0;
        // Đếm công việc: số ký tự mà biểu thức tìm phép gán được phép quét qua.
        RegExp.prototype.exec = function (text: string) {
            if (this.source.includes('([A-Za-z_]')) {
                scanned += text.length;
                lines = Math.max(lines, text.split('\n').length);
            }
            return exec.call(this, text);
        };
        try {
            expect(names(source)).toContain('total');
        } finally {
            RegExp.prototype.exec = exec;
        }
        expect(lines).toBe(1);
        expect(scanned).toBeGreaterThan(0);
        expect(scanned).toBeLessThanOrEqual(source.length);
    });

    it('replaces the whole identifier under the caret', () => {
        const result = completionsAt('x = close + 1', 6, null);
        expect([result.from, result.to]).toEqual([4, 9]);
    });

    it('counts offsets in the original text after decomposed marks and emoji', () => {
        const source = `// ${'Giá trị'.normalize('NFD')} 😀\nx = clo`;
        const result = completionsAt(source, source.length, null);
        expect(source.slice(result.from, result.to)).toBe('clo');
        expect(result.items[0]?.name).toBe('close');
    });

    it('stays quiet in a string that continues on the next line', () => {
        expect(names('x = "a\\\nclo')).toEqual([]);
    });
});
