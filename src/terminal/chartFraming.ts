/**
 * Khung nhìn của một ô: đặt theo mốc, tới ngày, giữ khung người dùng khi nạp lại, và quyết định lần
 * đổi khung nào là của người dùng để phát cho ô liên kết.
 */
import type { IChart, NavigationResult } from '@merix/chart';
import type { ChartSlot } from './workspace/storage';

export type TimeRange = { from: number; to: number };

/** Khung người dùng đang xem (chỉ số nến logic) và số nến lúc ấy, để nạp lại giữ nguyên. */
export interface Keep {
    count: number;
    from: number;
    to: number;
}

/** Các lần đổi khung trong lúc lượt đặt khung thứ hai chờ engine tải trang (theo thời gian nến). */
interface Flight {
    moves: number;
    before: TimeRange | null;
    last: TimeRange | null;
}

interface FramingState {
    /** Nến đang được nạp hay vẽ lại: khung đổi là việc của ô, không phát. */
    quiet: boolean;
    /** Người dùng đã chọn khung trong lúc `quiet`: phát một lần khi nạp xong. */
    dragged: boolean;
    /** Số lượt đặt khung đang chờ engine tải trang cũ hơn. */
    framing: number;
    /** Số lượt "tới ngày" đang chạy: engine dời khung nhiều lần, chỉ khung cuối được phát. */
    going: number;
    /** Số lần bấm mốc: mốc bấm trong lúc "tới ngày" thắng khoảng của nó. */
    presets: number;
    flight: Flight | null;
}

export interface FramingHost {
    barIndexAt(time: number): number;
    isReplaying(): boolean;
    /** Đổi mỗi khi một lượt nạp mới bắt đầu. */
    loadId(): number;
}

export function createFraming(chart: IChart, host: FramingHost) {
    const state: FramingState = {
        quiet: false,
        dragged: false,
        framing: 0,
        going: 0,
        presets: 0,
        flight: null,
    };
    const listeners = new Set<(range: TimeRange) => void>();

    /** Phát mỗi khung hình khi kéo: đọc hai nến mép, không chép cả mảng. */
    function timeRange(): TimeRange | null {
        const count = chart.barCount();
        if (count === 0) return null;
        const { from, to } = chart.timeScale().visibleLogicalRange();
        const at = (i: number) => chart.barAt(Math.min(Math.max(i, 0), count - 1))!.time;
        // Nến có tâm nằm trong khung: mép trái làm tròn lên, mép phải làm tròn xuống.
        return { from: at(Math.ceil(from)), to: at(Math.floor(to)) };
    }
    const publish = () => {
        const range = timeRange();
        if (range) for (const cb of listeners) cb(range);
    };
    /** Đặt khung theo thời gian nến; mốc trước nến đầu thì lấy nến đầu. */
    const showTimeRange = ({ from, to }: TimeRange) => {
        if (chart.barCount() === 0) return;
        const at = (time: number) => Math.max(0, host.barIndexAt(time));
        chart.timeScale().setVisibleLogicalRange({ from: at(from) - 0.5, to: at(to) + 0.5 });
    };
    /** Trong lúc chạy `run`, `userView` là null: nạp lại giữa chừng đặt lại mốc, không giữ khung dở. */
    async function whileFraming<T>(run: () => Promise<T>): Promise<T> {
        state.framing++;
        try {
            return await run();
        } finally {
            state.framing--;
        }
    }
    const frame = async (preset: ChartSlot['range']): Promise<void> => {
        await whileFraming(() => chart.applyRangePreset(preset));
    };
    /**
     * Lệnh đi tới chỗ khác trong lúc nạp thắng lần kéo trước đó, và thay lượt đặt khung theo mốc: khung
     * lúc nạp xong là của người dùng.
     */
    const dropFlight = () => {
        if (!state.flight) return;
        state.flight.before = null;
        state.flight = null;
        state.dragged = true;
    };
    const offView = chart.timeScale().onChange((cause) => {
        // Nối trang cũ chỉ đánh số lại nến, đổi cỡ ô chỉ đổi bề rộng: không phải chọn khoảng khác.
        if (cause !== 'view') return;
        const { flight } = state;
        if (flight) {
            // Đổi lề phải cũng báo 'view' mà không đổi khoảng: không phải lần kéo.
            const now = timeRange();
            if (now?.from === flight.last?.from && now?.to === flight.last?.to) return;
            flight.before = flight.last;
            flight.last = now;
            flight.moves++;
        } else if (!state.quiet && state.going === 0) publish();
    });

    return {
        timeRange,
        showTimeRange,
        frame,
        /**
         * Đặt khung theo mốc trong khi engine tải thêm trang tới khi phủ mốc. Trong lúc chờ, người dùng
         * có thể kéo: engine chỉ đặt khung ở cuối lượt, nên lần đổi khung cuối là của engine và lần ngay
         * trước nó là chỗ người dùng kéo tới. Trả khung ấy lại.
         *
         * shortcut: người dùng kéo trúng đúng khung của mốc thì không nhận ra lần kéo; nâng cấp khi
         * engine phân biệt khung do lệnh đặt với khung do người dùng kéo.
         */
        async framePaging(preset: ChartSlot['range']): Promise<void> {
            const load = host.loadId();
            const watch: Flight = { moves: 0, before: null, last: timeRange() };
            state.flight = watch;
            try {
                await frame(preset);
            } finally {
                if (state.flight === watch) state.flight = null;
            }
            if (load !== host.loadId() || watch.moves < 2 || watch.before === null) return;
            showTimeRange(watch.before);
            state.dragged = true;
        },
        /** Gọi ngay lúc mốc được bấm, trước khi `frame` tới lượt. */
        presetChosen: () => void state.presets++,
        loadStarted() {
            state.quiet = true;
            state.dragged = false;
        },
        /** Chỉ gọi cho lượt nạp mới nhất. */
        loadEnded() {
            state.quiet = false;
            if (state.dragged) publish();
        },
        /** Dừng phần khung của lượt nạp đang chạy; `false` khi không có lượt nào. */
        abandonLoad(): boolean {
            if (!state.quiet) return false;
            state.flight = null;
            state.quiet = false;
            return true;
        },
        /** Đổi nến hay khung mà không phát gì. */
        silently(run: () => void): void {
            const was = state.quiet;
            state.quiet = true;
            try {
                run();
            } finally {
                state.quiet = was;
            }
        },
        /** null khi khung đang có không phải do người dùng chọn: nạp lại lúc ấy đặt lại mốc. */
        userView(): Keep | null {
            if (state.quiet || state.framing > 0 || chart.barCount() === 0) return null;
            const { from, to } = chart.timeScale().visibleLogicalRange();
            return { count: chart.barCount(), from, to };
        },
        async goTo(
            time: number,
            range: TimeRange | undefined,
            loading: Promise<void>,
        ): Promise<NavigationResult> {
            const { presets } = state;
            await loading;
            const load = host.loadId();
            state.going++;
            try {
                return await whileFraming(async () => {
                    const result = await chart.goToTime(time);
                    // Nạp lượt khác, bấm mốc hay phát lại bắt đầu trong lúc đi thì khung là của việc ấy.
                    if (
                        range &&
                        load === host.loadId() &&
                        presets === state.presets &&
                        !host.isReplaying()
                    )
                        showTimeRange(range);
                    return result;
                });
            } finally {
                state.going--;
                // Mốc bấm trong lúc đi còn đang đặt khung thì khung của mốc mới được phát.
                if (!state.quiet && state.framing === 0 && !host.isReplaying()) publish();
            }
        },
        toLatest() {
            dropFlight();
            chart.scrollToRealtime();
        },
        resetView() {
            dropFlight();
            chart.resetViewport();
        },
        async toStart() {
            dropFlight();
            await whileFraming(() => chart.scrollToStart());
        },
        onVisibleRange(cb: (range: TimeRange) => void): () => void {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
        dispose() {
            listeners.clear();
            offView();
        },
    };
}
