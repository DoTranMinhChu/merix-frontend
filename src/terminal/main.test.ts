// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
// Biên dịch phần nặng của `main.ts` lúc nạp file, ngoài hạn 5 giây của ca: máy bận thì riêng nó đã hơn thế.
import 'solid-js/web';
import '@core/i18n';
import './workspace/storage';

const order = vi.hoisted(() => [] as string[]);
const account = vi.hoisted(() => ({ arrived: () => {} }));
vi.mock('../account/boot', () => ({
    waitForAccount: (ms: number) => {
        order.push(`wait ${ms}`);
        return new Promise<void>((resolve) => (account.arrived = resolve));
    },
}));
vi.mock('./i18n', () => ({
    loadTerminalCatalog: async () => {
        order.push('catalog');
        throw new Error('chunk failed');
    },
}));
vi.mock('./components/Terminal', () => ({
    Terminal: () => {
        order.push('terminal');
        return null;
    },
}));

it('waits for the account from the very start, next to the catalog, then mounts', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    document.body.innerHTML = '<div id="terminal-root" data-symbol="FPT" data-locale="en"></div>';
    await import('./main');
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Cả khi catalog hỏng: chưa đọc kho trước khi tài khoản tới (hay hết giờ chờ).
    expect(order).toEqual(['wait 800', 'catalog']);
    account.arrived();
    await vi.waitFor(() => expect(order).toEqual(['wait 800', 'catalog', 'terminal']));
});
