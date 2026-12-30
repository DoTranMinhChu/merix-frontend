/**
 * Chọn màu: tám ô màu của `palette.ts` và ô nhập hex, dùng chung cho bảng thuộc tính hình vẽ và hộp
 * cài đặt chỉ báo (PF11). Tách từ `DrawingProperties.tsx` (1c). Màu ghi ra luôn là `#RRGGBB` hoa,
 * dạng của bảng màu, để ô màu trùng sáng lên và kho chỉ báo đọc được.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    on,
    Show,
    type JSX,
} from 'solid-js';
import { colourName, palette } from '../drawings/palette';
import type { TerminalT } from '../i18n';

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function ColourField(props: {
    value: string;
    /** Tên nhóm ô màu ("Màu", "Màu Basis"). */
    label: string;
    disabled?: boolean;
    onColour(colour: string): void;
    t: TerminalT;
}): JSX.Element {
    const [bad, setBad] = createSignal(false);
    const errorId = createUniqueId();
    // Prop báo đổi mà màu vẫn thế (rê chuột trên biểu đồ) thì không đụng tới chữ đang gõ.
    const current = createMemo(() => props.value);
    // Màu đổi theo lối khác (ô màu, hoàn tác, về mặc định): hết báo sai.
    createEffect(on(current, () => setBad(false), { defer: true }));
    return (
        <>
            <div class="props-row" role="group" aria-label={props.label}>
                <For each={palette()}>
                    {(colour) => (
                        <button
                            type="button"
                            class="swatch small"
                            style={{ background: colour }}
                            aria-label={props.t(colourName(colour))}
                            aria-pressed={colour === current().toUpperCase()}
                            disabled={props.disabled}
                            onClick={() => props.onColour(colour)}
                        />
                    )}
                </For>
            </div>
            <label class="props-field">
                <span class="props-label">{props.t('style.hex')}</span>
                <input
                    type="text"
                    class="props-hex"
                    value={current()}
                    spellcheck={false}
                    aria-invalid={bad()}
                    aria-describedby={bad() ? errorId : undefined}
                    disabled={props.disabled}
                    onChange={(e) => {
                        const value = e.currentTarget.value.trim();
                        setBad(!HEX.test(value));
                        if (!HEX.test(value)) return;
                        const colour = (
                            value.length === 4
                                ? `#${value.slice(1).replace(/./g, (c) => c + c)}`
                                : value
                        ).toUpperCase();
                        e.currentTarget.value = colour;
                        props.onColour(colour);
                    }}
                />
            </label>
            {/* Viền đỏ không đủ: câu nói rõ dạng đúng, gắn vào ô qua `aria-describedby`. */}
            <Show when={bad()}>
                <p id={errorId} class="props-error">
                    {props.t('style.hexInvalid')}
                </p>
            </Show>
        </>
    );
}
