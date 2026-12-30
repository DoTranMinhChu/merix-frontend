import { describe, expect, it } from 'vitest';
import { DIACRITIC } from '../../core/i18n/hardcoded';
import { editorEn, editorT, editorVi, type EditorKey } from './editor';

const keys = Object.keys(editorVi) as EditorKey[];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/**
 * Mọi mã ở bảng "Lỗi khi đăng" của kế hoạch 3a, năm mã của mức chia sẻ, ba mã khi chỉ báo không còn hay bản gửi sai, và các
 * lỗi phía trình duyệt.
 */
const PUBLISH_ERRORS = `SLUG_INVALID SLUG_RESERVED VERSION_INVALID TEXT_INVALID SOURCE_TOO_LARGE
    RATE_LIMITED COMPILER_UNAVAILABLE SOURCE_INVALID SOURCE_TOO_COMPLEX FOREIGN_UNSUPPORTED
    SOURCE_ALREADY_PUBLISHED IMPORT_NOT_FOUND IMPORT_REMOVED IMPORT_TOO_LARGE SOURCE_NOT_OPEN
    TOO_MANY_INDICATORS TOO_MANY_VERSIONS SLUG_TAKEN FORK_NEEDS_NEW_INDICATOR VERSION_NOT_NEWER
    INDICATOR_NOT_FOUND INDICATOR_REMOVED BAD_REQUEST
    VISIBILITY_INVALID FORK_MUST_STAY_OPEN EXTEND_PROTECTED PROTECTED_ARGUMENT PROTECTED_CALLS
    UNAUTHORIZED ACCOUNT_MISMATCH NETWORK OUTCOME_UNKNOWN UNKNOWN`.split(/\s+/);

describe('catalog editor', () => {
    it('same keys', () => {
        expect(Object.keys(editorEn).sort()).toEqual(Object.keys(editorVi).sort());
    });

    it('english has no Vietnamese marks', () => {
        expect(keys.filter((k) => DIACRITIC.test(editorEn[k]))).toEqual([]);
    });

    it('same placeholders', () => {
        for (const k of keys) {
            expect(placeholders(editorEn[k]), k).toEqual(placeholders(editorVi[k]));
        }
    });

    it('has every publish error', () => {
        for (const code of PUBLISH_ERRORS) {
            expect(editorVi, code).toHaveProperty([`publish.error.${code}`]);
        }
    });

    it('fills params and keeps the missing ones visible', () => {
        expect(editorT('vi')('publish.done', { slug: 'rsi_plus', version: '1.0.0' })).toBe(
            'Đã đăng rsi_plus 1.0.0.',
        );
        expect(editorT('en')('library.by', { author: 'an' })).toBe('by @an');
        expect(editorT('en')('library.by')).toBe('by @{author}');
    });
});
