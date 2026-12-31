/** Tắt một mức thì giữ giá trị của nó, không xoá. */
import { createEffect, For, Index, on, Show, type JSX } from 'solid-js';
import { levelsFor, type Drawing, type FibLevel } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { colourName, palette } from '../../drawings/palette';
import type { TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import { Icon } from '../icons';
import { NumberInput } from '../NumberInput';

const NEW_RATIO = 0.5;

export interface FibLevelsProps {
    drawing: Drawing;
    locale: Locale;
    t: TerminalT;
    /** Ô chưa sửa được hay hình bị khoá. */
    disabled: boolean;
    /** null: hình theo lại bộ mặc định. */
    onLevels(levels: readonly FibLevel[] | null): void;
}

export function FibLevels(props: FibLevelsProps): JSX.Element {
    const t = props.t;
    const levels = () => levelsFor(props.drawing);
    const patch = (ratio: number, change: Partial<FibLevel>) =>
        props.onLevels(
            levels().map((level) => (level.ratio === ratio ? { ...level, ...change } : level)),
        );
    const has = (ratio: number) => levels().some((level) => level.ratio === ratio);
    /** Tỉ lệ chưa ai dùng, nên thêm hai lần ra hai hàng. */
    const freeRatio = () => {
        let candidate = NEW_RATIO;
        while (has(candidate)) candidate += 0.001;
        return Math.round(candidate * 1000) / 1000;
    };
    // Sửa tỉ lệ thì bộ mức xếp lại mà hàng giữ theo vị trí: đưa tiêu điểm theo mức vừa sửa sang
    // hàng mới, đúng ô tương ứng.
    let list: HTMLUListElement | undefined;
    let moved: { ratio: number; from: number } | null = null;
    createEffect(
        on(
            levels,
            (now) => {
                const edit = moved;
                moved = null;
                if (!edit || !list) return;
                const to = now.findIndex((level) => level.ratio === edit.ratio);
                const old = list.children[edit.from];
                const active = document.activeElement as HTMLElement | null;
                if (to < 0 || to === edit.from || !old || !active || !old.contains(active)) return;
                const controls = (row: Element) => [
                    ...row.querySelectorAll<HTMLElement>('button, input'),
                ];
                controls(list.children[to]!)[controls(old).indexOf(active)]?.focus();
            },
            { defer: true },
        ),
    );
    const num = (value: number) => formatNumber(value, props.locale);
    const price = (ratio: number) => {
        const [a, b] = props.drawing.anchors;
        return formatNumber(a!.price + (b!.price - a!.price) * ratio, props.locale, {
            precision: 2,
        });
    };

    return (
        <div class="fib-levels" role="group" aria-label={t('fib.title')}>
            <div class="fib-levels-head">
                <span class="props-label">{t('fib.title')}</span>
                <button
                    type="button"
                    class="props-icon"
                    title={t('fib.add')}
                    aria-label={t('fib.add')}
                    disabled={props.disabled}
                    onClick={() =>
                        props.onLevels([...levels(), { ratio: freeRatio(), visible: true }])
                    }
                >
                    <Icon name="plus" />
                </button>
                {/* null thay vì chép bộ mặc định: hình theo lại bộ mặc định cả khi bộ ấy đổi về sau. */}
                <button
                    type="button"
                    class="btn btn-secondary"
                    aria-label={t('fib.reset')}
                    disabled={props.disabled}
                    onClick={() => props.onLevels(null)}
                >
                    {t('fib.reset')}
                </button>
            </div>
            <ul class="fib-level-rows" ref={(el) => (list = el)}>
                {/* Hàng theo vị trí: sửa một mức thay đối tượng của nó, `For` sẽ dựng lại hàng và
                   tiêu điểm rơi xuống `body`. */}
                <Index each={levels()}>
                    {(level, index) => (
                        <li class="fib-level">
                            <button
                                type="button"
                                class="props-icon"
                                aria-pressed={level().visible}
                                title={t('fib.visible')}
                                aria-label={`${t('fib.visible')} ${num(level().ratio)}`}
                                disabled={props.disabled}
                                onClick={() => patch(level().ratio, { visible: !level().visible })}
                            >
                                <Icon name={level().visible ? 'eye' : 'eyeOff'} />
                            </button>
                            <NumberInput
                                class="fib-ratio"
                                value={level().ratio}
                                bounds={{ step: 0.001 }}
                                small
                                // Hai mức cùng tỉ lệ thành một: mức kia mất cả nhãn và màu.
                                refuse={(next) => (has(next) ? t('fib.taken') : null)}
                                t={t}
                                locale={props.locale}
                                label={`${t('fib.ratio')} ${num(level().ratio)}`}
                                disabled={props.disabled}
                                onValue={(next) => {
                                    moved = { ratio: next, from: index };
                                    patch(level().ratio, { ratio: next });
                                }}
                            />
                            <span class="fib-price">{price(level().ratio)}</span>
                            <input
                                class="fib-label"
                                type="text"
                                value={level().label ?? ''}
                                placeholder={t('fib.labelPlaceholder')}
                                aria-label={`${t('fib.labelPlaceholder')} ${num(level().ratio)}`}
                                disabled={props.disabled}
                                onChange={(e) =>
                                    patch(level().ratio, { label: e.currentTarget.value })
                                }
                            />
                            {/* Mức cuối cùng không có nút xoá: hình không còn gì để vẽ thì không tìm
                               lại được để sửa. */}
                            <Show when={levels().length > 1}>
                                <button
                                    type="button"
                                    class="props-icon danger"
                                    title={t('fib.remove')}
                                    aria-label={`${t('fib.remove')} ${num(level().ratio)}`}
                                    disabled={props.disabled}
                                    onClick={() =>
                                        props.onLevels(
                                            levels().filter((x) => x.ratio !== level().ratio),
                                        )
                                    }
                                >
                                    <Icon name="close" />
                                </button>
                            </Show>
                            <span
                                class="fib-swatches"
                                role="group"
                                aria-label={`${t('style.colour')} ${num(level().ratio)}`}
                            >
                                <For each={palette()}>
                                    {(color) => (
                                        <button
                                            type="button"
                                            class="swatch small"
                                            style={{ background: color }}
                                            aria-label={t(colourName(color))}
                                            aria-pressed={color === level().color}
                                            disabled={props.disabled}
                                            onClick={() => patch(level().ratio, { color })}
                                        />
                                    )}
                                </For>
                            </span>
                        </li>
                    )}
                </Index>
            </ul>
        </div>
    );
}
