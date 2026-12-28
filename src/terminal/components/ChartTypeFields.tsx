/**
 * Ô tham số của kiểu biến đổi đang chọn, ở cuối menu kiểu biểu đồ của thanh trên: hộp Renko, mức
 * đảo chiều Kagi, hộp và số hộp đảo chiều P&F, số đường Line Break, và "Giá thực trên thang giá".
 * Dựa trên `sizeField`/`countField` trong broker_intelligence `components/TopBar.tsx` (`750b1eb`);
 * đã sửa: Solid, giá trị ngoài miền thì báo dưới ô và không ghi.
 */
import { createEffect, createSignal, createUniqueId, For, on, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT } from '../i18n';
import type { WorkspaceActions } from '../state/workspace';
import type { ChartTypeParams, ChartTypeSize, TerminalWorkspace } from '../workspace/storage';
import { checkNumber, type NumberBounds } from './checkNumber';
import { MenuSeparator } from './MenuButton';

/** Giá trị khởi đầu khi đổi cách tính (như BI). */
const SIZE_STARTS: Readonly<Record<ChartTypeSize['kind'], number>> = {
    atr: 14,
    percent: 1,
    fixed: 1,
};
/** Miền của ô tham số, khớp bộ đọc kho (`readChartTypeParams`). */
const SIZE_BOUNDS: Readonly<Record<ChartTypeSize['kind'], NumberBounds>> = {
    atr: { min: 1, max: 100, whole: true },
    percent: { min: 0.01, max: 50 },
    fixed: { above: 0, max: 1e9 },
};
const COUNT_BOUNDS: NumberBounds = { min: 1, max: 10, whole: true };

/** Ô số của một tham số: ghi khi đổi xong (rời ô, Enter); ngoài miền thì báo dưới ô, không ghi. */
function ParamInput(props: {
    label: string;
    value: number;
    bounds: NumberBounds;
    locale: Locale;
    onValue(value: number): void;
}): JSX.Element {
    const tt = terminalT(props.locale);
    const id = createUniqueId();
    const [error, setError] = createSignal<string | null>(null);
    // Giá trị đổi từ ngoài (đổi cách tính, mẫu biểu đồ): lời báo cũ không còn đúng.
    createEffect(
        on(
            () => props.value,
            () => setError(null),
            { defer: true },
        ),
    );
    return (
        <>
            <input
                type="number"
                inputMode={props.bounds.whole ? 'numeric' : 'decimal'}
                min={props.bounds.min ?? props.bounds.above}
                max={props.bounds.max}
                step={props.bounds.whole ? 1 : 'any'}
                aria-label={props.label}
                value={String(props.value)}
                aria-invalid={error() !== null}
                aria-describedby={error() === null ? undefined : `${id}-error`}
                onChange={(e) => {
                    const checked = checkNumber(
                        e.currentTarget.value.trim(),
                        props.bounds,
                        tt,
                        props.locale,
                    );
                    setError(typeof checked === 'string' ? checked : null);
                    if (typeof checked === 'number' && checked !== props.value)
                        props.onValue(checked);
                }}
            />
            <Show when={error()}>
                {(message) => (
                    <span id={`${id}-error`} class="field-error" role="alert">
                        {message()}
                    </span>
                )}
            </Show>
        </>
    );
}

/** Hộp hay mức đảo chiều: cách tính, rồi giá trị theo đơn vị của cách ấy. */
function SizeField(props: {
    label: string;
    size: ChartTypeSize;
    kinds: readonly ChartTypeSize['kind'][];
    locale: Locale;
    onSize(size: ChartTypeSize): void;
}): JSX.Element {
    const tt = terminalT(props.locale);
    // Số cố định theo đơn vị của trục (nghìn đồng, điểm): trục bên cạnh đã nói, không đặt tên.
    const unit = () =>
        props.size.kind === 'atr'
            ? tt('chartParam.bars')
            : props.size.kind === 'percent'
              ? tt('chartParam.percentUnit')
              : '';
    return (
        <div class="data-type-param">
            <span>{props.label}</span>
            <select
                aria-label={`${props.label}: ${tt('chartParam.method')}`}
                value={props.size.kind}
                onChange={(e) => {
                    const kind = e.currentTarget.value as ChartTypeSize['kind'];
                    props.onSize({ kind, value: SIZE_STARTS[kind] });
                }}
            >
                <For each={props.kinds}>
                    {(kind) => (
                        <option value={kind} selected={kind === props.size.kind}>
                            {tt(`chartParam.${kind}`)}
                        </option>
                    )}
                </For>
            </select>
            <ParamInput
                label={unit() === '' ? props.label : `${props.label} (${unit()})`}
                value={props.size.value}
                bounds={SIZE_BOUNDS[props.size.kind]}
                locale={props.locale}
                onValue={(value) => props.onSize({ kind: props.size.kind, value })}
            />
        </div>
    );
}

export function ChartTypeFields(props: {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
}): JSX.Element {
    const tt = terminalT(props.locale);
    const index = () => props.ws.activeSlot;
    const slot = () => props.ws.slots[index()]!;
    const params = () => slot().chartTypeParams;
    const patch = (next: Partial<ChartTypeParams>) =>
        props.actions.setSlot(index(), { chartTypeParams: { ...params(), ...next } });
    const count = (label: string, key: 'pnfReversal' | 'lineBreakLines') => (
        <div class="data-type-param">
            <span>{label}</span>
            <ParamInput
                label={label}
                value={params()[key]}
                bounds={COUNT_BOUNDS}
                locale={props.locale}
                onValue={(value) => patch({ [key]: value })}
            />
        </div>
    );
    return (
        <>
            <MenuSeparator />
            <Show when={slot().chartType === 'renko'}>
                <SizeField
                    label={tt('chartParam.box')}
                    size={params().renkoBox}
                    kinds={['atr', 'fixed']}
                    locale={props.locale}
                    onSize={(renkoBox) => patch({ renkoBox })}
                />
            </Show>
            <Show when={slot().chartType === 'kagi'}>
                <SizeField
                    label={tt('chartParam.reversal')}
                    size={params().kagiReversal}
                    kinds={['percent', 'atr', 'fixed']}
                    locale={props.locale}
                    onSize={(kagiReversal) => patch({ kagiReversal })}
                />
            </Show>
            <Show when={slot().chartType === 'pointAndFigure'}>
                <SizeField
                    label={tt('chartParam.box')}
                    size={params().pnfBox}
                    kinds={['atr', 'fixed']}
                    locale={props.locale}
                    onSize={(pnfBox) => patch({ pnfBox })}
                />
                {count(tt('chartParam.reversalBoxes'), 'pnfReversal')}
            </Show>
            <Show when={slot().chartType === 'lineBreak'}>
                {count(tt('chartParam.lines'), 'lineBreakLines')}
            </Show>
            <button
                type="button"
                role="menuitemcheckbox"
                class="flyout-item"
                aria-checked={slot().realPrices}
                onClick={() => props.actions.setSlot(index(), { realPrices: !slot().realPrices })}
            >
                <span class="menu-check" aria-hidden="true">
                    {slot().realPrices ? '✓' : ''}
                </span>
                {tt('price.realPrices')}
            </button>
        </>
    );
}
