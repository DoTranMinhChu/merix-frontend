import { DIAGNOSTIC_CODES } from '@merix/formula';
import { describe, expect, it } from 'vitest';
import { DIACRITIC } from '../../core/i18n/hardcoded';
import { editorEn, editorT, editorVi, type EditorKey } from '../i18n/editor';
import { diagnosticText } from './diagnostics';

const vi = editorT('vi');
const en = editorT('en');

describe('diagnostics', () => {
    it('every diagnostic code has both languages', () => {
        for (const code of Object.values(DIAGNOSTIC_CODES)) {
            const key = `diag.${code}` as EditorKey;
            expect(editorVi[key], code).toBeTruthy();
            expect(editorEn[key], code).toBeTruthy();
            expect(diagnosticText({ code }, vi), code).toMatch(DIACRITIC);
        }
    });

    it('diagnosticText keeps the name but not English phrases', () => {
        const version = diagnosticText({ code: 'FL2003', name: 'a version, such as @1.0.0' }, vi);
        expect(version).toBe(`${editorVi['diag.FL2003']}.`);
        expect(diagnosticText({ code: 'FL2001', name: 'clsoe' }, vi)).toBe(
            `${editorVi['diag.FL2001']}: clsoe.`,
        );
        expect(diagnosticText({ code: 'FL2002', name: 'end of line' }, en)).toBe(
            `${editorEn['diag.FL2002']}.`,
        );
    });

    it('never inserts the name of type and argument-count errors', () => {
        // Cả khi `name` trông như định danh: ở các mã này nó là câu tiếng Anh hoặc tên kiểu.
        for (const code of ['FL2004', 'FL3001', 'FL3002', 'FL3004', 'FL3005', 'FL3006']) {
            expect(diagnosticText({ code, name: 'series' }, vi), code).not.toContain('series');
        }
    });

    it('still says something for a code it does not know', () => {
        expect(diagnosticText({ code: 'FL9999' }, vi)).toContain('FL9999');
    });
});
