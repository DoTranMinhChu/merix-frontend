// @vitest-environment happy-dom
import { createEffect, createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Workbench } from '../formula/protocol';
import { fakeUserHost, ready } from '../indicators/fakeUserHost';
import { onUserInfo, setUserHost, userHost, userInfo } from '../indicators/user';
import { createUserIndicators } from './userIndicators';

const made = vi.hoisted(() => ({ fail: false, hosts: [] as { dispose: () => void }[] }));
vi.mock('../formula/userHost', () => ({
    createUserHost: () => {
        if (made.fail) throw new Error('chunk failed');
        const { host } = fakeUserHost({ 'lib:7': ready({ name: 'Mine' }) });
        const next = { ...host, dispose: vi.fn() };
        made.hosts.push(next);
        return next as unknown as Workbench;
    },
}));

beforeEach(() => {
    made.fail = false;
    made.hosts.length = 0;
});
afterEach(() => setUserHost(null));

describe('createUserIndicators', () => {
    it('loads once, retries after a failure', async () => {
        const users = createUserIndicators(null);
        made.fail = true;
        await expect(users.load()).rejects.toThrow('chunk failed');
        // Chú giải nói "chưa tải được" kèm nút thử lại, không "đang tải" mãi.
        expect(userInfo('lib:7')).toMatchObject({ state: 'failed', reason: 'offline' });
        made.fail = false;
        userHost()!.retry('lib:7');
        await vi.waitFor(() => expect(userInfo('lib:7').state).toBe('ready'));
        const [a, b] = await Promise.all([users.load(), users.load()]);
        expect(a).toBe(b);
        expect(made.hosts).toHaveLength(1);
        users.dispose();
    });

    it('a failure does not make the effect that asked for the host ask again', async () => {
        const users = createUserIndicators(null);
        // Như lớp biểu đồ: host vừa đổi là đọc lại ngay.
        const offInfo = onUserInfo(() => void userInfo('lib:7'));
        const [needed, setNeeded] = createSignal(1);
        let asked = 0;
        const stop = createRoot((dispose) => {
            createEffect(() => {
                // Có trần để test hỏng chứ không chạy mãi.
                if (needed() && ++asked <= 20) void users.load().catch(() => {});
            });
            return dispose;
        });
        const settle = async () => {
            for (let i = 0; i < 10; i++) await new Promise((done) => setTimeout(done, 0));
        };
        made.fail = true;
        await settle();
        expect(asked).toBe(1);
        setNeeded(2);
        await settle();
        expect(asked).toBe(2);
        stop();
        offInfo();
        users.dispose();
    });

    it('a view that read an indicator before the host came reads it again', async () => {
        const users = createUserIndicators(null);
        const seen: string[] = [];
        const stop = createRoot((dispose) => {
            createEffect(() => seen.push(userInfo('lib:7').state));
            return dispose;
        });
        await users.load();
        expect(seen[0]).toBe('loading');
        expect(seen.at(-1)).toBe('ready');
        stop();
        users.dispose();
    });

    it('leaves nothing behind when the terminal goes away, loaded or still loading', async () => {
        const first = createUserIndicators(null);
        await first.load();
        first.dispose();
        expect(userHost()).toBeNull();
        await vi.waitFor(() => expect(made.hosts[0]!.dispose).toHaveBeenCalledOnce());

        const second = createUserIndicators(null);
        const loading = second.load();
        second.dispose();
        await loading;
        expect(userHost()).toBeNull();
        expect(made.hosts[1]!.dispose).toHaveBeenCalledOnce();
    });
});
