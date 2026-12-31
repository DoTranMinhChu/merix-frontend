/** Cho đường nhiều điểm: nó không có số điểm để tự kết thúc, và ngón tay không có phím Enter. */
import type { JSX } from 'solid-js';
import type { TerminalT } from '../../i18n';

export function DonePill(props: {
    t: TerminalT;
    /** Chốt đường với các điểm đã đặt. */
    onDone: () => void;
    /** Đặt công cụ xuống, bỏ đường đang dở. */
    onCancel: () => void;
}): JSX.Element {
    return (
        <div class="drawing-done-pill" role="group" aria-label={props.t('drawing.finishPath')}>
            <button type="button" class="done" onClick={() => props.onDone()}>
                {props.t('drawing.done')}
            </button>
            <button type="button" onClick={() => props.onCancel()}>
                {props.t('drawing.cancel')}
            </button>
        </div>
    );
}
