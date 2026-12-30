/**
 * Bảng mức của một hình Fibonacci. Dựa trên broker_intelligence `components/FibLevels.tsx`
 * (`750b1eb`); đã sửa: viết lại bằng Solid, nằm ngay trong bảng thuộc tính thay vì cổng ra `body`
 * (Esc của bảng thuộc tính đóng cả hai), ghi qua `onLevels` (store `setLevels`, kiểm `ready`), giá
 * hai chữ số lẻ và nhãn theo `formatNumber`, ô tỉ lệ là `NumberInput`, mọi nút tắt khi `disabled`.
 *
 * Custom ratios can be added beyond the defaults, and switching a level off
 * keeps its value rather than deleting it.
 */
import { createEffect, For, Index, on, Show, type JSX } from 'solid-js';
import { levelsFor, type Drawing, type FibLevel } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { colourName, palette } from '../../drawings/palette';
import type { TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import { Icon } from '../icons';
import { NumberInput } from '../NumberInput';

/** Where a new level lands, in the middle of nothing in particular. */
const NEW_RATIO = 0.5;

export interface FibLevelsProps {
    drawing: Drawing;
    locale: Locale;
    t: TerminalT;
    /** Ô chưa sửa được hay hình bị khoá. */
    disabled: boolean;
    /** Bộ mức mới, hay null để hình theo lại bộ mặc định. */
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
    /** A ratio nothing is using yet, so adding twice adds two rows. */
    const freeRatio = () => {
        let candidate = NEW_RATIO;
        while (has(candidate)) candidate += 0.001;
        return Math.round(candidate * 1000) / 1000;
    };
    // Sửa tỉ lệ thì bộ mức xếp lại theo tỉ lệ, nhưng hàng giữ theo vị trí: tiêu điểm đang ở hàng cũ
    // (ô tỉ lệ khi Enter, ô nhãn khi Tab) theo mức vừa sửa sang hàng mới, đúng ô tương ứng.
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
                {/* Null rather than a copy of the current defaults: a fib handed back
                    inherits again, so a later change to the default set reaches it. */}
                <button
                    type="button"
                    class="props-text-button"
                    aria-label={t('fib.reset')}
                    disabled={props.disabled}
                    onClick={() => props.onLevels(null)}
                >
                    {t('fib.reset')}
                </button>
            </div>
            <ul class="fib-level-rows" ref={(el) => (list = el)}>
                {/* Hàng theo vị trí: sửa một mức thay đối tượng của nó, `For` sẽ dựng lại hàng và
                    tiêu điểm rơi xuống `body` (Esc của bảng hết tác dụng). */}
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
                            {/* The last one keeps no remove control: a fib with nothing to draw
                                is an invisible drawing the analyst cannot find again to fix. */}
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
