import { describe, expect, it } from 'vitest';
import { linkify } from './linkify';

const links = (body: string) =>
    linkify(body).flatMap((segment) => ('href' in segment ? [segment.href] : []));

const PLAIN = [
    'javascript:alert(1)',
    'data:text/html,<b>x</b>',
    '//x.vn',
    'www.x.vn',
    'x.vn/a',
    'http://1.2.3.4',
    'http://1.2.3.4/a',
    'http://0x7f.0x1/',
    'http://2130706433',
    'http://[::1]/',
    'http://localhost/',
    'https://a@b.vn',
    'https://vietcombank.vn:x@evil.vn',
    'https://x.vn:8443',
    'https://x.vn:443/a',
    'https://xn--vitcombank-3cb.vn',
    'https://a.xn--p1ai',
    'https://A.XN--P1AI.vn/',
    // Chữ о Kirin.
    'https://vietc\u043embank.vn',
    // Dấu gạch chéo giả sau tên miền thật.
    'https://vietcombank.vn\u2044dang-nhap.evil.vn',
    'https://evil.vn\\.vietcombank.vn',
    'https://x_y.vn',
    'https://x..vn',
    'https://-x.vn',
    'https:/x.vn',
    'https://',
    'xhttps://x.vn',
    // Ký tự đảo chiều và ký tự rộng bằng 0 nằm trong địa chỉ.
    'https://x.vn/\u202egpj.exe',
    'https://x.vn/a\u200bb',
    'https://x.vn/a\u3164b',
    // Đảo chiều từ trước địa chỉ: đọc thành vietcombank.vn mà mở evil.vn.
    '\u202ehttps://evil.vn/nv.knabmocteiv//:sptth',
    '\u2067 https://x.vn',
    'https://x.vn \u202c',
];

describe('linkify', () => {
    it('only a typed http address becomes a link', () => {
        expect(links('xem https://x.vn/a?b=1#c và http://sub.y-z.com.')).toEqual([
            'https://x.vn/a?b=1#c',
            'http://sub.y-z.com',
        ]);
        expect(links('HTTPS://X.vn')).toEqual(['HTTPS://X.vn']);
        expect(links('https://x.vn?a=1 https://x.vn#a')).toHaveLength(2);
        expect(links('https://x.vn/@ten/bài-viết')).toEqual(['https://x.vn/@ten/bài-viết']);
    });

    it.each(PLAIN)('stays text: %s', (body) => {
        expect(linkify(body)).toEqual([{ text: body }]);
        expect(links(`a ${body} b`)).toEqual([]);
    });

    it('a joined emoji beside an address does not stop the link', () => {
        expect(links('👩\u200d💻 https://x.vn')).toEqual(['https://x.vn']);
    });

    it('the visible text is the whole address', () => {
        const url = `https://x.vn/${'a'.repeat(1900)}`;
        expect(linkify(`${url} !`)).toEqual([{ text: url, href: url }, { text: ' !' }]);
    });

    it.each([
        ['https://x.vn.', 'https://x.vn'],
        ['(https://x.vn/a)', 'https://x.vn/a'],
        ['“https://x.vn/a”,', 'https://x.vn/a'],
        ['https://x.vn/a?!', 'https://x.vn/a'],
        ['https://x.vn/a…', 'https://x.vn/a'],
        ['<https://x.vn/a>', 'https://x.vn/a'],
        // Ngoặc mở nằm trong địa chỉ thì ngoặc đóng thuộc về nó.
        ['https://x.vn/a_(b)', 'https://x.vn/a_(b)'],
        ['(https://x.vn/a_(b)).', 'https://x.vn/a_(b)'],
        ['https://x.vn/a/', 'https://x.vn/a/'],
    ])('trailing punctuation stays outside: %s', (body, href) => {
        expect(links(body)).toEqual([href]);
    });

    it('joining the segments gives back the text', () => {
        const bodies = [
            '',
            'không có gì',
            'a\n\nhttps://x.vn/a, https://y.vn).\n<script>',
            ...PLAIN,
            PLAIN.join(' '),
            PLAIN.join(' https://x.vn '),
            '👩\u200d💻 https://x.vn',
        ];
        for (const body of bodies)
            expect(
                linkify(body)
                    .map((s) => s.text)
                    .join(''),
            ).toBe(body);
    });

    it('a long hostile body is read in one pass', () => {
        const started = performance.now();
        linkify('https://' + '('.repeat(50_000) + ')'.repeat(50_000));
        linkify('https://x.vn/' + ')'.repeat(100_000));
        linkify('https://a.'.repeat(20_000));
        expect(performance.now() - started).toBeLessThan(1000);
    });
});
