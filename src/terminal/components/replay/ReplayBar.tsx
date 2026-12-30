/**
 * Dựa trên broker_intelligence `frontend/src/components/ReplayBar.tsx` (`750b1eb`); đã sửa: viết
 * lại bằng Solid, bỏ nút "tới đầu phiên kế tiếp" (chỉ giá ngày), chữ vị trí là `replay.positionText`,
 * thêm `width` để gập gọn ở ô hẹp. Nạp chậm cùng `replay/state.ts` và `replay.css`.
 */
import { For, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import '../../i18n/vi-panels';
import { REPLAY_SPEEDS, atEnd, type ReplayState } from '../../replay/state';
import { Icon, IconFrame, type IconName } from '../icons';
import '../../styles/replay.css';

/** Ô hẹp hơn mức này chỉ còn lùi, chạy, tiến và thoát (px). */
const COMPACT_BELOW = 360;
/** Hình chạy và tạm dừng (của BI `icons.tsx`) chỉ thanh này dùng: nằm trong chunk nạp chậm. */
const PLAY = () => <path d="M5 3l8 5-8 5z" fill="currentColor" />;
const PAUSE = () => <path d="M5.5 3v10M10.5 3v10" />;

export interface ReplayBarProps {
    locale: Locale;
    state: ReplayState;
    /** Bề rộng ô (px): hẹp hơn 360 thì gập gọn. */
    width: number;
    onPlay(): void;
    onPause(): void;
    onStep(): void;
    onStepBack(): void;
    onSpeed(speed: number): void;
    /** The cursor put at a bar by the scrubber (one-based). */
    onSeek(index: number): void;
    onStop(): void;
}

function ReplayButton(props: {
    label: string;
    icon: IconName | (() => JSX.Element);
    disabled?: boolean;
    pressed?: boolean;
    onClick(): void;
}): JSX.Element {
    return (
        <button
            type="button"
            class="replay-button"
            title={props.label}
            aria-label={props.label}
            aria-pressed={props.pressed}
            disabled={props.disabled}
            onClick={() => props.onClick()}
        >
            {typeof props.icon === 'string' ? (
                <Icon name={props.icon} />
            ) : (
                <IconFrame paths={props.icon} />
            )}
        </button>
    );
}

/** Transport controls for a running replay. */
export function ReplayBar(props: ReplayBarProps): JSX.Element {
    const tt = terminalT(props.locale);
    const done = () => atEnd(props.state);
    const position = () =>
        tt('replay.positionText', {
            index: formatNumber(props.state.index, props.locale),
            total: formatNumber(props.state.total, props.locale),
        });

    return (
        <div class="replay-bar" role="group" aria-label={tt('replay.title')}>
            <ReplayButton
                label={tt('replay.back')}
                icon="chevronLeft"
                disabled={props.state.index <= 1}
                onClick={props.onStepBack}
            />
            <ReplayButton
                label={tt(props.state.playing ? 'replay.pause' : 'replay.play')}
                icon={props.state.playing ? PAUSE : PLAY}
                pressed={props.state.playing}
                disabled={done()}
                onClick={() => (props.state.playing ? props.onPause() : props.onPlay())}
            />
            <ReplayButton
                label={tt('replay.step')}
                icon="chevronRight"
                disabled={done()}
                onClick={props.onStep}
            />
            <Show when={props.width >= COMPACT_BELOW}>
                <select
                    class="sel"
                    aria-label={tt('replay.speed')}
                    value={String(props.state.speed)}
                    onChange={(e) => props.onSpeed(Number(e.currentTarget.value))}
                >
                    <For each={REPLAY_SPEEDS}>
                        {(speed) => (
                            <option value={String(speed)}>
                                {formatNumber(speed, props.locale)}×
                            </option>
                        )}
                    </For>
                </select>
                {/* How far through, in bars, and a scrubber to go anywhere in it. */}
                <input
                    type="range"
                    class="replay-scrub"
                    min={1}
                    max={props.state.total}
                    step={1}
                    value={props.state.index}
                    aria-label={tt('replay.position')}
                    aria-valuetext={position()}
                    onInput={(e) => props.onSeek(Number(e.currentTarget.value))}
                />
                <span class="replay-position" aria-hidden="true">
                    {position()}
                </span>
            </Show>
            <ReplayButton label={tt('replay.stop')} icon="close" onClick={props.onStop} />
        </div>
    );
}
