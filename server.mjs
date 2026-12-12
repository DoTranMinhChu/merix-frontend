// Điểm vào production: bỏ `X-Forwarded-For` do client gửi TRƯỚC khi adapter Astro đọc nó.
// Adapter lấy `clientAddress` từ giá trị đầu của header này, nên client có thể tự chọn danh tính
// rate limit. Sau khi xoá, `clientAddress` là địa chỉ TCP thật của kết nối.
// shortcut: không hỗ trợ reverse proxy đứng trước SSR; khi có proxy tin cậy, chỉ giữ header từ proxy đó.
import http from 'node:http';

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, ...rest) {
    if (event === 'request') delete req.headers['x-forwarded-for'];
    return emit.call(this, event, req, ...rest);
};

await import('./dist/server/entry.mjs');
