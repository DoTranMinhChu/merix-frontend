import { describe, expect, it } from 'vitest';
import { clientForwardedFor, loopbackAsLocalhost, parseTrusted } from '../../../forwarded.mjs';

describe('[::1] thành localhost', () => {
    it('đổi Host và Origin cùng nguồn', () => {
        const headers = { host: '[::1]:4410', origin: 'http://[::1]:4410' };
        loopbackAsLocalhost(headers);
        expect(headers).toEqual({ host: 'localhost:4410', origin: 'http://localhost:4410' });
    });

    it('Origin lạ và Host khác giữ nguyên', () => {
        const foreign = { host: '[::1]:4410', origin: 'http://[::1]:9999' };
        loopbackAsLocalhost(foreign);
        expect(foreign).toEqual({ host: 'localhost:4410', origin: 'http://[::1]:9999' });
        const other = { host: 'merix.example', origin: 'http://[::1]:4410' };
        loopbackAsLocalhost(other);
        expect(other).toEqual({ host: 'merix.example', origin: 'http://[::1]:4410' });
    });
});

const trusted = parseTrusted(' 10.0.0.1, ::ffff:10.0.0.2 ,');

describe('X-Forwarded-For sau proxy tin cậy', () => {
    it('mặc định không tin ai', () => {
        expect(parseTrusted(undefined).size).toBe(0);
        expect(clientForwardedFor('6.6.6.6', '10.0.0.1', parseTrusted(''))).toBeNull();
    });

    it('header giả từ peer không tin cậy bị bỏ', () => {
        expect(clientForwardedFor('6.6.6.6', '198.51.100.9', trusted)).toBeNull();
    });

    it('lấy mục ngoài cùng bên phải không phải proxy tin cậy', () => {
        expect(clientForwardedFor('6.6.6.6, 203.0.113.7, 10.0.0.2', '10.0.0.1', trusted)).toBe(
            '203.0.113.7',
        );
        expect(clientForwardedFor('203.0.113.7', '::ffff:10.0.0.1', trusted)).toBe('203.0.113.7');
    });

    it.each([undefined, '', '10.0.0.2', '6.6.6.6, rac'])('%j thì dùng địa chỉ socket', (header) => {
        expect(clientForwardedFor(header, '10.0.0.1', trusted)).toBeNull();
    });
});
