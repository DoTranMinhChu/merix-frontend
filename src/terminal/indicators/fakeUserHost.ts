/**
 * Host công thức giả cho test: trạng thái của từng chỉ báo đặt bằng tay, và mỗi lần `run` chờ tới
 * khi test trả lời. Chỉ test import file này.
 */
import type { Bar } from '@merix/chart';
import type {
    BarsRef,
    Failure,
    FailureReason,
    Params,
    Ran,
    SafeOutput,
    UserDefId,
    UserHost,
    UserInfo,
} from '../formula/protocol';

export interface FakeRun {
    readonly defId: UserDefId;
    readonly params: Params;
    readonly bars: readonly Bar[];
    readonly slot: string | undefined;
    readonly ref: BarsRef | null | undefined;
    /** Trả lời, rồi chờ người gọi `run` nhận xong. */
    answer(reply: Ran | Failure): Promise<void>;
    reject(): Promise<void>;
}

export const ran = (output: SafeOutput): Ran => ({ ok: true, output, elapsedMs: 1 });
export const failed = (reason: FailureReason): Failure => ({
    ok: false,
    reason,
    diagnostics: [],
});

export const output = (parts: Partial<SafeOutput> = {}): SafeOutput => ({
    plots: [],
    levels: [],
    fills: [],
    shapes: [],
    filter: null,
    buy: null,
    sell: null,
    columns: [],
    truncated: false,
    ...parts,
});

const STYLE = {
    color: null,
    width: null,
    opacity: null,
    lineStyle: null,
    baseline: null,
    offset: null,
    trackPrice: false,
};

export const plot = (
    title: string,
    values: readonly (number | null)[],
    color: string | null = '#112233',
): SafeOutput['plots'][number] => ({
    plotId: title,
    title,
    kind: 'line',
    pane: 'main',
    values,
    style: { ...STYLE, color },
    colors: null,
});

export const level = (value: number, color = '#445566'): SafeOutput['levels'][number] => ({
    level: value,
    title: 'Overbought',
    pane: 'main',
    style: { ...STYLE, color },
});

type Ready = Extract<UserInfo, { state: 'ready' }>;

export const ready = (patch: Partial<Ready> = {}): Ready => ({
    state: 'ready',
    rev: 1,
    name: 'My line',
    overlay: true,
    inputs: [],
    sample: output({ plots: [plot('Line', [1])] }),
    signals: [],
    origin: null,
    newer: null,
    server: false,
    hidden: false,
    ...patch,
});

export function fakeUserHost(infos: Record<string, UserInfo> = {}) {
    const runs: FakeRun[] = [];
    const listeners = new Set<(defId: UserDefId) => void>();
    const settled = () => new Promise<void>((done) => setTimeout(done, 0));
    const host: UserHost = {
        info: (defId) => infos[defId] ?? { state: 'loading', rev: 0, name: null },
        run: (defId, params, bars, slot, ref) =>
            new Promise((resolve, reject) => {
                runs.push({
                    defId,
                    params,
                    bars,
                    slot,
                    ref,
                    answer: (reply) => (resolve(reply), settled()),
                    reject: () => (reject(new Error('worker')), settled()),
                });
            }),
        retry: () => {},
        onChange: (cb) => {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
        dispose: () => {},
    };
    return {
        host,
        runs,
        listeners,
        /** Đổi trạng thái của `defId` rồi báo, như khi bản nháp được lưu lại. */
        change(defId: UserDefId, info: UserInfo) {
            infos[defId] = info;
            for (const listener of listeners) listener(defId);
        },
    };
}
