import { answer, createEngine } from './engine';
import type { FromWorker, ToWorker } from './host';

/**
 * Các đường ra mạng và tới dữ liệu của trang, bỏ đi trước khi nhận việc đầu tiên.
 *
 * Công thức vốn không với tới được chúng: bộ thông dịch không có `eval` hay đối tượng của trình
 * duyệt. Đây là lớp thứ hai, cho ngày bộ thông dịch có lỗi. `import()` là cú pháp nên không bỏ được;
 * CSP mà `server.mjs` gửi kèm file này chặn nó (CSP của trang không áp vào worker). CSP đó cũng chặn
 * `import` tĩnh, nên worker phải luôn được gói thành một file.
 */
const OUTSIDE = [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'WebSocketStream',
    'WebTransport',
    'EventSource',
    'FontFace',
    'fonts',
    'importScripts',
    'Worker',
    'BroadcastChannel',
    'Notification',
    'indexedDB',
    'caches',
    'navigator',
    'webkitRequestFileSystem',
    'webkitRequestFileSystemSync',
    'webkitResolveLocalFileSystemURL',
    'webkitResolveLocalFileSystemSyncURL',
];
for (let scope: object | null = self; scope !== null; scope = Object.getPrototypeOf(scope))
    for (const name of OUTSIDE) Reflect.deleteProperty(scope, name);

const page = self as unknown as {
    postMessage(message: FromWorker): void;
    onmessage: (event: MessageEvent<ToWorker>) => void;
};
const engine = createEngine();
page.onmessage = ({ data: { id, request } }) => {
    const reply = answer(engine, request);
    page.postMessage({ id, reply, held: engine.held() });
};
page.postMessage('ready');
