import { afterEach, describe, expect, it, vi } from 'vitest';
import * as formula from '@merix/formula';
import { MAX_SOURCE_BYTES } from '../../../src/terminal/formula/protocol';
import { compileSource, type CompileReply } from '../src/compile';

vi.mock('@merix/formula', async (load) => {
    const real = await load<typeof formula>();
    return {
        ...real,
        compile: vi.fn(real.compile),
        tokenize: vi.fn(real.tokenize),
        encodeProgram: vi.fn(real.encodeProgram),
    };
});
afterEach(() => vi.clearAllMocks());

const GOOD = `indicator("Trend", overlay = true)
import rsi_plus@1.2.0 as r
extend base@0.10.3 as b
input n = int(14)
plot(ema(close, n))
`;

function accepted(source: string): Extract<CompileReply, { ok: true }> {
    const reply = compileSource(source);
    if (!reply.ok) throw new Error(JSON.stringify(reply));
    return reply;
}

function refused(source: string): Extract<CompileReply, { ok: false }> {
    const reply = compileSource(source);
    if (reply.ok) throw new Error('compiled');
    return reply;
}

describe('compileSource', () => {
    it('a good formula returns ir, inputs, pinned imports', () => {
        const reply = accepted(GOOD);
        const program = formula.decodeProgram(JSON.parse(JSON.stringify(reply.ir)));
        expect(program).toEqual(formula.compile(GOOD).program!.lowered);
        expect(reply.inputs).toMatchObject([{ name: 'n', defaultValue: 14 }]);
        expect(reply.imports).toEqual([
            { alias: 'r', slug: 'rsi_plus', version: '1.2.0', relation: 'IMPORT' },
            { alias: 'b', slug: 'base', version: '0.10.3', relation: 'EXTEND' },
        ]);
        expect(reply).toMatchObject({
            overlay: true,
            usesForeign: false,
            compilerVersion: formula.COMPILER_VERSION,
        });
        expect(reply.sourceDigest).toMatch(/^[0-9a-f]{64}$/);
        // Token cuối là `eof`, nằm trong dãy; xuống dòng thì không.
        expect(accepted('indicator("A")\nplot(close)').tokenCount).toBe(9);
    });

    it('an indicator that does not say overlay is not one', () => {
        expect(accepted('indicator("A")\nplot(close)').overlay).toBe(false);
    });

    it('comments and spacing do not change the digest', () => {
        const plain = accepted('indicator("A")\nplot(sma(close, 20))');
        const dressed = accepted(
            '// của tôi\r\n\r\nindicator( "A" )\n\n/* dài */ plot(sma(close,20)) // hết\n',
        );
        expect(dressed.sourceDigest).toBe(plain.sourceDigest);
        expect(dressed.tokenCount).toBe(plain.tokenCount);
        const changed = accepted('indicator("A")\nplot(sma(close, 21))');
        expect(changed.sourceDigest).not.toBe(plain.sourceDigest);
        // Cùng chữ, khác loại token: "20" không phải 20.
        const digest = (value: string) =>
            accepted(`indicator("A")\nx = ${value}\nplot(close)`).sourceDigest;
        expect(digest('"20"')).not.toBe(digest('20'));
    });

    it('errors carry code, line and column only', () => {
        const reply = refused('indicator("A")\nplot(secret_name)\nplot(other_secret)');
        expect(reply).toEqual({
            ok: false,
            reason: 'INVALID',
            diagnostics: [
                { code: 'FL2001', line: 2, column: 6 },
                { code: 'FL2001', line: 3, column: 6 },
            ],
        });
    });

    it('foreign is flagged', () => {
        const flagged = (body: string) => accepted(`indicator("A")\n${body}`).usesForeign;
        expect(flagged('plot(foreign("VNINDEX", close))')).toBe(true);
        expect(flagged('plot((foreign)("VNINDEX", close))')).toBe(true);
        expect(flagged('// foreign("VNINDEX", close)\nplot(close)')).toBe(false);
    });

    it('says what the formula declares for scans and tests, in a fixed order', () => {
        const signals = (body: string) => accepted(`indicator("A")\n${body}`).signals;
        expect(signals('plot(close)')).toEqual([]);
        const all = 'sell(close < 1)\nbuy(close > 1)\ncolumn("C", close)\nfilter(close > 0)';
        expect(signals(all)).toEqual(['FILTER', 'COLUMN', 'BUY', 'SELL']);
    });

    it('team.rsi@1.0.0 and a two-part version are invalid', () => {
        for (const path of [
            'team.rsi@1.0.0',
            'rsi@1.0',
            'rsi@1.0.0.0',
            'rsi@1.0.10000',
            'rsi@01.0.0',
        ]) {
            expect(refused(`indicator("A")\nplot(close)\n  import ${path} as r`), path).toEqual({
                ok: false,
                reason: 'INVALID',
                diagnostics: [{ code: 'FL2003', line: 3, column: 3 }],
            });
        }
        // Thiếu hẳn phiên bản thì bộ phân tích đã báo, không báo lần hai.
        expect(refused('indicator("A")\nimport rsi as r').diagnostics).toHaveLength(1);
    });

    it('a formula past the compile caps is too complex, and says where', () => {
        let source = 'indicator("A")\nfn f1(x) = x + 1\n';
        for (let level = 2; level <= 8; level += 1) {
            source += `fn f${level}(x) = ${Array(8)
                .fill(`f${level - 1}(x)`)
                .join(' + ')}\n`;
        }
        expect(refused(`${source}plot(f8(close))`)).toEqual({
            ok: false,
            reason: 'TOO_COMPLEX',
            diagnostics: [{ code: 'FL2004', line: 10, column: 1 }],
        });
    });

    it('source over 65,536 bytes is refused before it is tokenized', () => {
        const head = 'indicator("A")\nplot(close)//';
        // Hai byte mỗi chữ: đếm theo ký tự thì lọt.
        const exact = head + 'đ'.repeat((MAX_SOURCE_BYTES - head.length) / 2);
        expect(Buffer.byteLength(exact)).toBe(MAX_SOURCE_BYTES);
        expect(compileSource(exact).ok).toBe(true);
        vi.clearAllMocks();
        expect(compileSource(`${exact}x`)).toEqual({
            ok: false,
            reason: 'TOO_COMPLEX',
            diagnostics: [],
        });
        expect(formula.compile).not.toHaveBeenCalled();
        expect(formula.tokenize).not.toHaveBeenCalled();
    });

    it('a program over 4 MB of JSON is too complex', () => {
        vi.mocked(formula.encodeProgram).mockReturnValueOnce({ text: 'x'.repeat(4_000_000) });
        expect(refused(GOOD)).toEqual({ ok: false, reason: 'TOO_COMPLEX', diagnostics: [] });
    });
});
