/**
 * Dựa trên broker_intelligence `components/DrawingDonePill.tsx` (`750b1eb`); đã sửa: viết lại bằng
 * Solid, nhận hàm dịch của terminal.
 *
 * "Done · Cancel", top-centre over the chart while a path is being drawn
 * (K-80). A path has no point count to reach, and a finger has no Enter
 * key and no reliable double-tap: this is the way to say "that's all".
 */
import type { JSX } from 'solid-js';
import type { TerminalT } from '../../i18n';

export function DonePill(props: {
    t: TerminalT;
    /** Commit the path with the points placed so far. */
    onDone: () => void;
    /** Put the tool down, dropping the half-made path. */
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
