/**
 * Hộp phím tắt, đổi phím ngay trên dòng. Dựa trên broker_intelligence `components/ShortcutHelp.tsx`
 * (`750b1eb`); đã sửa: viết lại bằng Solid, Esc xử lý ở pha capture (không chép `escape.ts`), nút
 * "Về mặc định" luôn có trên dòng, thêm dòng báo phím bị việc khác lấy. Luôn nạp chậm.
 */
import { createSignal, For, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT, type TerminalKey } from '../i18n';
import {
    chordFromEvent,
    conflictsOf,
    describeChord,
    type Chord,
    type ShortcutOverrides,
} from '../shortcuts/overrides';
import {
    isMac,
    SHORTCUTS,
    shortcutLabel,
    type Shortcut,
    type ShortcutGroup,
    type ShortcutId,
} from '../shortcuts/registry';
import { holdDialogFocus } from './dialogFocus';
import { Icon } from './icons';

const GROUPS: readonly (readonly [ShortcutGroup, TerminalKey])[] = [
    ['chart', 'shortcuts.groupChart'],
    ['drawing', 'shortcuts.groupDrawing'],
    ['edit', 'shortcuts.groupEdit'],
    ['panel', 'shortcuts.groupPanel'],
];

export function ShortcutHelp(props: {
    locale: Locale;
    overrides: ShortcutOverrides;
    onRebind(id: ShortcutId, chord: Chord): void;
    onReset(id: ShortcutId): void;
    onClose(): void;
}): JSX.Element {
    const tt = terminalT(props.locale);
    /** Phím tắt đang chờ tổ hợp mới. */
    const [listening, setListening] = createSignal<ShortcutId | null>(null);
    let panel: HTMLDivElement | undefined;
    holdDialogFocus(() => panel);

    // Pha capture: phím đang ghi và Esc không tới trình nghe của trang.
    const onKey = (e: KeyboardEvent) => {
        if (e.isComposing || e.keyCode === 229) return;
        const id = listening();
        // Tab vẫn đi tiêu điểm: bỏ ghi chứ không lấy phím.
        if (id !== null && e.key === 'Tab') return setListening(null);
        if (e.key !== 'Escape') {
            // Enter bấm nút, Delete và Backspace là của engine: không gán được.
            if (id === null || ['Enter', 'Delete', 'Backspace'].includes(e.key)) return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
            // Esc huỷ việc ghi trước, không đóng cả hộp.
            if (id === null) props.onClose();
            else setListening(null);
            return;
        }
        const chord = chordFromEvent(e);
        if (chord === null) return;
        props.onRebind(id!, chord);
        setListening(null);
    };
    document.addEventListener('keydown', onKey, true);
    onCleanup(() => document.removeEventListener('keydown', onKey, true));

    /** Việc đã lấy phím của dòng này (đặt sau cùng), nếu có. */
    const takenBy = (shortcut: Shortcut): Shortcut | undefined => {
        const ids = Object.keys(props.overrides) as ShortcutId[];
        const later = ids.slice(ids.indexOf(shortcut.id) + 1);
        const id = later.findLast(
            (other) =>
                other !== shortcut.id &&
                conflictsOf(other, props.overrides[other]!, props.overrides).includes(shortcut.id),
        );
        return SHORTCUTS.find((s) => s.id === id);
    };

    return (
        <>
            <div class="shortcut-backdrop" onPointerDown={() => props.onClose()} />
            <div
                ref={(el) => (panel = el)}
                class="shortcut-help"
                // Nhận tiêu điểm khi mở, không là một chặng Tab.
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label={tt('shortcuts.title')}
            >
                <header class="shortcut-head">
                    <h2>{tt('shortcuts.title')}</h2>
                    <button
                        type="button"
                        class="tb-button"
                        title={tt('settings.close')}
                        aria-label={tt('settings.close')}
                        onClick={() => props.onClose()}
                    >
                        <Icon name="close" />
                    </button>
                </header>
                <div class="shortcut-groups">
                    <For each={GROUPS}>
                        {([group, heading]) => (
                            <section>
                                <h3>{tt(heading)}</h3>
                                <ul>
                                    <For each={SHORTCUTS.filter((s) => s.group === group)}>
                                        {(shortcut) => {
                                            const own = () => props.overrides[shortcut.id];
                                            const label = tt(shortcut.labelKey);
                                            return (
                                                <li class="shortcut-row">
                                                    <span class="shortcut-label">{label}</span>
                                                    <span class="shortcut-keys">
                                                        <kbd>
                                                            {shortcutLabel({
                                                                keys: own()
                                                                    ? describeChord(own()!)
                                                                    : shortcut.keys,
                                                            })}
                                                        </kbd>
                                                        <Show
                                                            when={
                                                                !own() && !isMac() && shortcut.alias
                                                            }
                                                        >
                                                            <kbd>{shortcut.alias}</kbd>
                                                        </Show>
                                                        <button
                                                            type="button"
                                                            class="shortcut-button"
                                                            aria-label={`${tt('shortcuts.rebind')} ${label}`}
                                                            onClick={() =>
                                                                setListening(shortcut.id)
                                                            }
                                                        >
                                                            {listening() === shortcut.id
                                                                ? tt('shortcuts.listening')
                                                                : tt('shortcuts.rebind')}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            class="shortcut-button"
                                                            aria-label={`${tt('shortcuts.reset')} ${label}`}
                                                            disabled={!own()}
                                                            onClick={() =>
                                                                props.onReset(shortcut.id)
                                                            }
                                                        >
                                                            {tt('shortcuts.reset')}
                                                        </button>
                                                    </span>
                                                    <Show when={takenBy(shortcut)}>
                                                        {(other) => (
                                                            <span class="shortcut-conflict">
                                                                {tt('shortcuts.conflict', {
                                                                    name: tt(other().labelKey),
                                                                })}
                                                            </span>
                                                        )}
                                                    </Show>
                                                </li>
                                            );
                                        }}
                                    </For>
                                </ul>
                            </section>
                        )}
                    </For>
                </div>
            </div>
        </>
    );
}
