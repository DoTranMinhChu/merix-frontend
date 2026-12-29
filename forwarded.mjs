// Địa chỉ trình duyệt sau reverse proxy tin cậy, cho `server.mjs`. Tách file để test được.
import { isIP } from 'node:net';

const plain = (address) =>
    address
        .trim()
        .toLowerCase()
        .replace(/^::ffff:(?=\d+\.)/, '');

/**
 * @param {string | undefined} list `TRUSTED_PROXIES`: các địa chỉ, cách nhau bằng dấu phẩy.
 * @returns {Set<string>}
 */
export function parseTrusted(list) {
    return new Set((list ?? '').split(',').map(plain).filter(Boolean));
}

/**
 * Giá trị `X-Forwarded-For` được giữ lại; `null` là bỏ header và dùng địa chỉ socket.
 * Chỉ peer tin cậy mới được nói hộ; lấy mục ngoài cùng bên phải không phải proxy tin cậy, vì
 * phần bên trái do client tự viết.
 *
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
