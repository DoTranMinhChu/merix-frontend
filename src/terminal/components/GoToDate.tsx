/**
 * Ngày gõ theo thứ tự của ngôn ngữ đang dùng (`dd/mm/yyyy` hay `mm/dd/yyyy`). Tới một ngày xa có
 * thể phải tải nhiều năm lịch sử, nên hộp ở lại với dòng tiến độ tới khi biểu đồ đã tới.
 */
import { createSignal, createUniqueId, onCleanup, onMount, Show, type JSX } from 'solid-js';
import type { NavigationResult } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { datePattern, dateTime, formatDate, isoDate, parseDate } from '../data/navigation';
import { terminalT } from '../i18n';
import '../i18n/vi-panels';
import { holdDialogFocus, trapTab } from './dialogFocus';
import type { Held } from './holdKeys';
import { Icon } from './icons';

export function GoToDate(props: {
    locale: Locale;
    /** Xong khi biểu đồ đã tới. */
    onGo(time: number): Promise<NavigationResult>;
    onClose(): void;
    /** Đọc một lần lúc dựng: phím gõ trong lúc chunk này còn tải. */
    held?(): Held;
}): JSX.Element {
    const t = terminalT(props.locale);
    const pattern = datePattern(props.locale);
    const fieldLabel = t('nav.dateField', { pattern });
    const held = props.held?.();
    const [text, setText] = createSignal(held?.text ?? '');
    const [invalid, setInvalid] = createSignal(false);
    const [busy, setBusy] = createSignal(false);
    const errorId = createUniqueId();
    let form: HTMLFormElement | undefined;
    let input: HTMLInputElement | undefined;
    let picker: HTMLInputElement | undefined;
    holdDialogFocus(() => input);

    // Pha capture: Esc đóng hộp trước khi tới biểu đồ khuất sau nền tối.
    onMount(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault();
            event.stopPropagation();
            props.onClose();
        };
        document.addEventListener('keydown', onKey, true);
        onCleanup(() => document.removeEventListener('keydown', onKey, true));
        if (held?.enter) form!.requestSubmit();
    });
    let alive = true;
    onCleanup(() => (alive = false));

    const submit = async (event: SubmitEvent) => {
        event.preventDefault();
        if (busy()) return;
        const day = parseDate(text(), props.locale);
        if (day === null) {
            setInvalid(true);
            return;
        }
        setInvalid(false);
        setBusy(true);
        // Lỗi tải đã hiện ở dòng trạng thái của ô: hộp vẫn đóng.
        await props.onGo(dateTime(day)).catch(() => null);
        if (!alive) return;
        setBusy(false);
        props.onClose();
    };

    /** Lịch của trình duyệt. */
    const openPicker = () => {
        if (!picker) return;
        const typed = parseDate(text(), props.locale);
        if (typed !== null) picker.value = isoDate(typed);
        try {
            picker.showPicker();
        } catch {
            // Trình duyệt không mở được lịch từ đây: ô vẫn gõ được.
            picker.focus();
        }
    };

    return (
        <>
            <div class="go-to-date-backdrop" onPointerDown={() => props.onClose()} />
            <form
                ref={(el) => (form = el)}
                class="go-to-date"
                role="dialog"
                aria-modal="true"
                aria-label={t('nav.goToDate')}
                aria-busy={busy() ? 'true' : 'false'}
                onSubmit={(event) => void submit(event)}
                // Tab đi vòng trong hộp, không lọt ra biểu đồ khuất sau.
                onKeyDown={(event) =>
                    event.key === 'Tab' &&
                    trapTab(event, form!, 'input[type="text"], button:not([disabled])')
                }
            >
                <header class="go-to-date-head">
                    <h2>{t('nav.goToDate')}</h2>
                    <button
                        type="button"
                        class="go-to-date-icon"
                        title={t('settings.close')}
                        aria-label={t('settings.close')}
                        onClick={() => props.onClose()}
                    >
                        <Icon name="close" />
                    </button>
                </header>
                <label>
                    <span>{fieldLabel}</span>
                    <span class="go-to-date-field">
                        <input
                            ref={(el) => (input = el)}
                            type="text"
                            inputMode="numeric"
                            autocomplete="off"
                            placeholder={pattern}
                            value={text()}
                            aria-label={fieldLabel}
                            aria-invalid={invalid()}
                            aria-describedby={invalid() ? errorId : undefined}
                            onInput={(event) => {
                                setText(event.currentTarget.value);
                                setInvalid(false);
                            }}
                        />
                        <button
                            type="button"
                            class="go-to-date-icon"
                            title={t('nav.pickDate')}
                            aria-label={t('nav.pickDate')}
                            onClick={openPicker}
                        >
                            <Icon name="calendar" />
                        </button>
                        {/* Chỉ để mở lịch; ô chữ mới là ô được đọc. */}
                        <input
                            ref={(el) => (picker = el)}
                            type="date"
                            class="go-to-date-picker"
                            tabIndex={-1}
                            aria-hidden="true"
                            onChange={(event) => {
                                const day = parseDate(event.currentTarget.value, 'en');
                                if (day === null) return;
                                setText(formatDate(day, props.locale));
                                setInvalid(false);
                            }}
                        />
                    </span>
                </label>
                <Show when={invalid()}>
                    <p id={errorId} class="go-to-date-error" role="alert">
                        {t('nav.dateInvalid', { pattern })}
                    </p>
                </Show>
                <div class="go-to-date-actions">
                    <Show when={busy()}>
                        <span class="go-to-date-busy" role="status">
                            {t('nav.going')}
                        </span>
                    </Show>
                    <button type="button" class="btn btn-secondary" onClick={() => props.onClose()}>
                        {t('settings.cancel')}
                    </button>
                    <button type="submit" class="btn btn-primary" disabled={busy()}>
                        {t('nav.goToDate')}
                    </button>
                </div>
            </form>
        </>
    );
}
