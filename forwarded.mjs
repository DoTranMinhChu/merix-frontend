// Tách khỏi `server.mjs` để test được.
import { isIP } from 'node:net';

const plain = (address) =>
    address
        .trim()
        .toLowerCase()
        .replace(/^::ffff:(?=\d+\.)/, '');

/**
 * `security.allowedDomains` của Astro không khai được `[::1]` (nó tách tên máy theo dấu `:`): đổi
 * `Host` thành `localhost`, và `Origin` chỉ khi đúng cùng nguồn.
 * @param {{ host?: string, origin?: string }} headers
 */
export function loopbackAsLocalhost(headers) {
    const host = headers.host;
    if (!host || !/^\[::1\](:\d+)?$/.test(host)) return;
    headers.host = host.replace('[::1]', 'localhost');
    if (headers.origin === `http://${host}`) headers.origin = `http://${headers.host}`;
}

/**
 * @param {string | undefined} list `TRUSTED_PROXIES`: các địa chỉ, cách nhau bằng dấu phẩy.
 * @returns {Set<string>}
 */
export function parseTrusted(list) {
    return new Set((list ?? '').split(',').map(plain).filter(Boolean));
}

/**
 * `null`: bỏ header, dùng địa chỉ socket. Lấy mục ngoài cùng bên phải không phải proxy tin cậy, vì
 * phần bên trái do client tự viết.
 * @param {string | undefined} header
 * @param {string | undefined} peer
 * @param {Set<string>} trusted
 * @returns {string | null}
 */
export function clientForwardedFor(header, peer, trusted) {
    if (!header || !peer || !trusted.has(plain(peer))) return null;
    const client = header
        .split(',')
        .map(plain)
        .reverse()
        .find((address) => !trusted.has(address));
    return client && isIP(client) ? client : null;
}
