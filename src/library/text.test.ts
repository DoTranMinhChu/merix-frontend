/** Cùng bộ ca với `validate.rs` và `text.rs` của backend. */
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
        '',
        'Nguyễn Văn An',
        // Dấu tổ hợp rời (NFD) và chữ viết từ phải sang trái vẫn là chữ thường.
        'Nguye\u0302\u0303n',
        'Đặng Thị Phượng Uyển',
        'Đa\u0323\u0306ng Thi\u0323 Phu\u031Bo\u031B\u0323ng Uye\u0302\u0309n',
        'محمد',
        'An 👍',
        '🇻🇳 An 1\uFE0F\u20E3 ☀\uFE0F ©\uFE0F',
        '👩\u200D💻',
        '👩🏽\u200D⚕\uFE0F',
        '❤\uFE0F\u200D🔥',
        '👨\u200D👩\u200D👧',
        'Đường trung bình 👩\u200D💻',
    ])('accepts %j', (text) => {
        expect(hasHidden(text, false)).toBe(false);
        expect(hasHidden(text, true)).toBe(false);
    });

    const range = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const single = [
        0x00, 0x07, 0x0d, 0x1b, 0x7f, 0x85, 0xad, 0x061c, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f,
        0x2028, 0x2060, 0x3164, 0xfeff, 0xe0041, 0x034f, 0x070f, 0x17b4, 0x17b5, 0x180b, 0x180f,
        0xfe00, 0xfe0d, 0xfe0e, 0xfe0f, 0xfff9, 0xfffb, 0x1343f, 0x1bca0, 0x1d173, 0xe0100, 0xe01ef,
        // Đầu và cuối mỗi khoảng còn lại của bảng.
        0x115f, 0x1160, 0x2800, 0xffa0, 0xfff0, 0x13430, 0x1bca3, 0x1d17a, 0x206f, 0xe0000, 0xe0fff,
    ];
    it.each(
        [...range(0x202a, 0x202e), ...range(0x2066, 0x2069), ...single].map((code) => [
            `U+${code.toString(16).toUpperCase()}`,
            String.fromCodePoint(code),
        ]),
    )('finds %s', (_name, ch) => {
        expect(hasHidden(`An${ch}nh`, false)).toBe(true);
        expect(hasHidden(`An${ch}nh`, true)).toBe(true);
    });

    it.each([
        '\u200D',
        ' \u200D \u200D ',
        '\uFE0F',
        'An\uFE0F',
        'An 1\uFE0F',
        '👍\uFE0F\uFE0F',
        '👍\uFE0E',
        'An\u200D',
        '👩\u200D',
        '\u200D👩',
        '👩\u200D\u200D💻',
    ])('finds a joiner or a variation selector out of place: %j', (text) => {
        expect(hasHidden(text, false)).toBe(true);
        expect(hasHidden(text, true)).toBe(true);
    });

    it('keeps the characters right next to the table', () => {
        for (const code of [0x115e, 0x1161, 0x180a, 0x200a, 0x2010, 0x2027, 0x202f, 0x205f, 0x2070])
            expect(hasHidden(String.fromCodePoint(code), false), code.toString(16)).toBe(false);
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
