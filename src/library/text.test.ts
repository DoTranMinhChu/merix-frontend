/** Cùng bộ ca với `validate.rs` của backend. */
import { describe, expect, it } from 'vitest';
import { hasHidden, nextVersion, slugError } from './text';

describe('slugError', () => {
    it.each(['rsi_plus', 'abc', `a${'b'.repeat(39)}`])('accepts %s', (slug) => {
        expect(slugError(slug)).toBeNull();
    });

    it.each(['RSI', 'ab', '1abc', '_abc', 'rsi-plus', 'đường', `a${'b'.repeat(40)}`, ''])(
        'SLUG_INVALID: "%s"',
        (slug) => expect(slugError(slug)).toBe('SLUG_INVALID'),
    );

    it.each(['input', 'indicator', 'not', 'true', 'false', 'new', 'library', 'merix_rsi', 'merix'])(
        'SLUG_RESERVED: %s',
        (slug) => expect(slugError(slug)).toBe('SLUG_RESERVED'),
    );
});

describe('hasHidden', () => {
    it.each([
        '\u0007',
        '\u0000',
        '\u007f',
        '\u0085',
        '\u200b',
        '\u200f',
        '\u202a',
        '\u202e',
        '\u2060',
        '\u2069',
        '\ufeff',
        '\r',
    ])('finds %j', (ch) => {
        expect(hasHidden(`a${ch}b`, false)).toBe(true);
        expect(hasHidden(`a${ch}b`, true)).toBe(true);
    });

    it('allows newline and tab only where asked, and turns CRLF into LF first', () => {
        for (const text of ['a\nb', 'a\tb', 'a\r\nb']) {
            expect(hasHidden(text, true)).toBe(false);
            expect(hasHidden(text, false)).toBe(true);
        }
    });

    it('accepts Vietnamese text and emoji', () => {
        expect(hasHidden('Đường Bollinger ẩm 📈', false)).toBe(false);
    });
});

describe('nextVersion', () => {
    it('raises the patch number, carrying past 9999', () => {
        expect(nextVersion('1.2.3')).toBe('1.2.4');
        expect(nextVersion('1.9.9')).toBe('1.9.10');
        expect(nextVersion('1.2.9999')).toBe('1.3.0');
        expect(nextVersion('1.9999.9999')).toBe('2.0.0');
    });
});
