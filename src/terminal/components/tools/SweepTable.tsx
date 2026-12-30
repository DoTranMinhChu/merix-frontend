/** Dò tham số: các dòng chọn khoảng dò, rồi bảng kết quả và bản đồ của hai tham số. */
import { createSignal, createUniqueId, For, Index, Show, type JSX } from 'solid-js';
import { LIMITS, type Axis, type Cell, type Report } from '@merix/analysis';
import { controlBounds, type InputDeclaration, type ParameterValue } from '@merix/formula';
import type { Locale } from '@core/i18n';
import type { Params } from '../../formula/protocol';
import type { SweepResult } from '../../formula/tester';
import { parseNumber } from '../../i18n/numbers';
import { failureKey, type TesterKey, type TesterT } from '../../i18n/tester';
import { keypad, stepKey, writeNumber } from '../numberText';
import { percent, tone } from './TestReport';

/** Chữ đang gõ: ô trống phải khác số 0. */
export type AxisDraft = Readonly<Record<'name' | 'from' | 'to' | 'step', string>>;

/** Tên hiện ra của từng tham số. */
export type Labels = Readonly<Record<string, string>>;

export const axisOf = ({ name, from, to, step }: AxisDraft, locale: Locale): Axis => {
    const read = (text: string) => parseNumber(text, locale) ?? NaN;
    return { name, from: read(from), to: read(to), step: read(step) };
};

/** Khoảng gợi ý: sáu giá trị quanh giá trị đang dùng, trong giới hạn đã khai. */
export function suggest(
    input: InputDeclaration,
    value: ParameterValue | undefined,
    locale: Locale,
): AxisDraft {
    const { min, max = Infinity, step: unit } = controlBounds(input);
    const now = typeof value === 'number' ? value : (min ?? 1);
    const smallest = unit ?? (input.type.kind === 'int' ? 1 : 0);
    const wanted = Math.abs(now) / 5 || 1;
    const step = smallest
        ? Math.max(1, Math.round(wanted / smallest)) * smallest
        : Number(wanted.toPrecision(1));
    // Không khai giới hạn mà đang dương (độ dài, hệ số) thì đừng gợi ý số không hay số âm.
    const low = min ?? (now > 0 ? step : -Infinity);
    const write = (number: number) => writeNumber(Number(number.toPrecision(10)), locale);
    return {
        name: input.name,
        from: write(Math.max(low, now - 2 * step)),
        to: write(Math.min(max, now + 3 * step)),
        step: write(step),
    };
}

const PARTS = ['from', 'to', 'step'] as const;

export function SweepAxes(props: {
    locale: Locale;
    t: TesterT;
    inputs: readonly InputDeclaration[];
    labels: Labels;
    params: Readonly<Record<string, ParameterValue>>;
    axes: readonly AxisDraft[];
    onAxes(axes: readonly AxisDraft[]): void;
}): JSX.Element {
    const remove = (name: string) => props.t('sweep.remove', { name: props.labels[name] ?? name });
    const unused = () => props.inputs.filter((i) => !props.axes.some((a) => a.name === i.name));
    const put = (index: number, axis: AxisDraft) => props.onAxes(props.axes.with(index, axis));
    const boundsOf = (name: string, part: (typeof PARTS)[number]) => {
        // Vừa đổi công thức thì dòng này còn mang tên tham số của công thức trước.
        const input = props.inputs.find((each) => each.name === name);
        const whole = input?.type.kind === 'int' ? 1 : undefined;
        const { min, max, step = whole } = controlBounds(input ?? {});
        return part === 'step' ? { min: step ?? 0, step } : { min, max, step };
    };
    const type = (index: number, part: (typeof PARTS)[number], text: string) =>
        put(index, { ...props.axes[index]!, [part]: text });
    /** Ghi lại số đã hiểu; chữ không đọc được thì để nguyên cho người dùng sửa. */
    const write = (index: number, part: (typeof PARTS)[number], value: number | null) => {
        if (value !== null) type(index, part, writeNumber(value, props.locale));
    };
    return (
        <Show
            when={props.inputs.length > 0}
            fallback={<p class="tester-note">{props.t('sweep.noInputs')}</p>}
        >
            <Index each={props.axes}>
                {(axis, index) => (
                    <div
                        class="tester-axis"
                        role="group"
                        aria-label={props.t('sweep.axis', { index: index + 1 })}
                    >
                        <label class="props-field tester-axis-name">
                            <span class="props-label">
                                {props.t('sweep.axis', { index: index + 1 })}
                            </span>
                            <select
                                value={axis().name}
                                onChange={(e) => {
                                    const input = props.inputs[e.currentTarget.selectedIndex]!;
                                    const value = props.params[input.name];
                                    put(index, suggest(input, value, props.locale));
                                }}
                            >
                                <For each={props.inputs}>
                                    {(input) => (
                                        <option
                                            value={input.name}
                                            selected={input.name === axis().name}
                                            disabled={
                                                input.name !== axis().name &&
                                                !unused().includes(input)
                                            }
                                        >
                                            {props.labels[input.name]}
                                        </option>
                                    )}
                                </For>
                            </select>
                        </label>
                        <For each={PARTS}>
                            {(part) => (
                                <label class="props-field">
                                    <span class="props-label">{props.t(`sweep.${part}`)}</span>
                                    <input
                                        type="text"
                                        role="spinbutton"
                                        autocomplete="off"
                                        inputMode={keypad(boundsOf(axis().name, part), false)}
                                        aria-valuenow={
                                            parseNumber(axis()[part], props.locale) ?? undefined
                                        }
                                        value={axis()[part]}
                                        onInput={(e) => type(index, part, e.currentTarget.value)}
                                        onChange={(e) =>
                                            write(
                                                index,
                                                part,
                                                parseNumber(e.currentTarget.value, props.locale),
                                            )
                                        }
                                        onKeyDown={(e) =>
                                            write(
                                                index,
                                                part,
                                                stepKey(
                                                    e,
                                                    0,
                                                    boundsOf(axis().name, part),
                                                    props.locale,
                                                ),
                                            )
                                        }
                                    />
                                </label>
                            )}
                        </For>
                        <Show when={props.axes.length > 1}>
                            <button
                                type="button"
                                class="props-icon"
                                aria-label={remove(axis().name)}
                                title={remove(axis().name)}
                                onClick={() => props.onAxes(props.axes.toSpliced(index, 1))}
                            >
                                ×
                            </button>
                        </Show>
                    </div>
                )}
            </Index>
            <Show when={props.axes.length < LIMITS.axes && unused()[0]}>
                {(input) => (
                    <button
                        type="button"
                        class="props-text-button"
                        onClick={() =>
                            props.onAxes([
                                ...props.axes,
                                suggest(input(), props.params[input().name], props.locale),
                            ])
                        }
                    >
                        {props.t('sweep.add')}
                    </button>
                )}
            </Show>
        </Show>
    );
}

const few = (report: Report | null) => report !== null && report.trades < LIMITS.fewTrades;
/** Đủ mọi chữ số: hai bộ khác nhau không được trông giống nhau. */
const exact = (value: number, locale: Locale) =>
    value.toLocaleString(locale, { maximumFractionDigits: 12 });
export const paramsText = (params: Params, labels: Labels, locale: Locale) =>
    Object.entries(params)
        .map(
            ([name, value]) =>
                `${labels[name] ?? name} ${typeof value === 'number' ? exact(value, locale) : value}`,
        )
        .join(', ');

const HEADS = [
    'tester.profit',
    'tester.drawdown',
    'tester.trades',
] as const satisfies readonly TesterKey[];

export function SweepTable(props: {
    locale: Locale;
    t: TesterT;
    result: SweepResult;
    labels: Labels;
    /** Vắng khi các bộ này không phải của công thức đang chọn. */
    onPick?: ((cell: Cell) => void) | undefined;
}): JSX.Element {
    const [map, setMap] = createSignal(false);
    const id = createUniqueId();
    const text = (cell: Cell) => paramsText(cell.params, props.labels, props.locale);
    const names = () => Object.keys(props.result.cells[0]?.params ?? {});
    const hold = () => props.result.cells.find((cell) => cell.failure === null);
    // Khung hẹp thì CSS bày mỗi dòng thành một thẻ hai cột, như danh sách lệnh của `TestReport`.
    const Numbers = (own: { part: TesterKey; report: Report | null }) => (
        <Show
            when={own.report}
            fallback={
                <td role="cell" colSpan={HEADS.length}>
                    —
                </td>
            }
        >
            {(report) => (
                <>
                    <td
                        role="cell"
                        class="part"
                        classList={tone(report().totalReturn)}
                        data-label={`${props.t(own.part)}: ${props.t('tester.profit')}`}
                    >
                        {percent(report().totalReturn, props.locale)}
                    </td>
                    <td role="cell" data-label={props.t('tester.drawdown')}>
                        {percent(-report().maxDrawdown, props.locale)}
                    </td>
                    <td role="cell" data-label={props.t('tester.trades')}>
                        {exact(report().trades, props.locale)}
                        <Show when={few(report())}>
                            {' '}
                            <span class="tester-few">{props.t('tester.fewTrades')}</span>
                        </Show>
                    </td>
                </>
            )}
        </Show>
    );
    return (
        <>
            <div class="tester-line">
                <p class="tester-note" classList={{ warn: props.result.ended !== null }}>
                    {props.t(`sweep.${props.result.ended ?? 'done'}`, {
                        done: props.result.cells.length,
                        total: props.result.total,
                    })}
                </p>
                <Show when={hold()}>
                    {(cell) => (
                        <p class="tester-note">
                            {props.t('sweep.hold', {
                                train: percent(cell().train?.holdReturn ?? null, props.locale),
                                check: percent(cell().check?.holdReturn ?? null, props.locale),
                            })}
                        </p>
                    )}
                </Show>
                <Show when={names().length === 2}>
                    <div class="tester-choice" role="group" aria-label={props.t('sweep.view')}>
                        <For each={[false, true]}>
                            {(on) => (
                                <button
                                    type="button"
                                    class="props-text-button"
                                    aria-pressed={map() === on}
                                    onClick={() => setMap(on)}
                                >
                                    {props.t(on ? 'sweep.viewMap' : 'sweep.viewTable')}
                                </button>
                            )}
                        </For>
                    </div>
                </Show>
            </div>
            <Show
                when={map() && names().length === 2}
                fallback={
                    <>
                        <p class="tester-note" id={id}>
                            {props.t('sweep.table')}
                        </p>
                        <p class="tester-note">{props.t('tester.about.drawdown')}</p>
                        <div class="tester-frame">
                            <table
                                class="tester-table tester-sweep"
                                role="table"
                                aria-labelledby={id}
                            >
                                <thead>
                                    <tr>
                                        <th scope="col" rowSpan={2}>
                                            {props.t('sweep.set')}
                                        </th>
                                        <th scope="colgroup" class="part" colSpan={HEADS.length}>
                                            {props.t('sweep.train')}
                                        </th>
                                        <th scope="colgroup" class="part" colSpan={HEADS.length}>
                                            {props.t('sweep.check')}
                                        </th>
                                    </tr>
                                    <tr>
                                        <For each={HEADS}>
                                            {(key, i) => (
                                                <th
                                                    scope="col"
                                                    classList={{ part: i() === 0 }}
                                                    aria-sort={i() === 0 ? 'descending' : undefined}
                                                >
                                                    {props.t(key)}
                                                </th>
                                            )}
                                        </For>
                                        <For each={HEADS}>
                                            {(key, i) => (
                                                <th scope="col" classList={{ part: i() === 0 }}>
                                                    {props.t(key)}
                                                </th>
                                            )}
                                        </For>
                                    </tr>
                                </thead>
                                <tbody role="rowgroup">
                                    <For each={props.result.cells}>
                                        {(cell) => (
                                            <Show
                                                when={cell.failure}
                                                fallback={
                                                    // Bấm chỗ nào của dòng cũng được; nút cho bàn phím.
                                                    <tr
                                                        role="row"
                                                        classList={{ pickable: !!props.onPick }}
                                                        onClick={() => props.onPick?.(cell)}
                                                    >
                                                        <th scope="row" role="rowheader">
                                                            <button
                                                                type="button"
                                                                disabled={!props.onPick}
                                                                title={props.t('sweep.use')}
                                                            >
                                                                {text(cell)}
                                                            </button>
                                                        </th>
                                                        <Numbers
                                                            part="sweep.train"
                                                            report={cell.train}
                                                        />
                                                        <Numbers
                                                            part="sweep.check"
                                                            report={cell.check}
                                                        />
                                                    </tr>
                                                }
                                            >
                                                {(reason) => (
                                                    <tr role="row">
                                                        <th scope="row" role="rowheader">
                                                            {text(cell)}
                                                        </th>
                                                        <td
                                                            role="cell"
                                                            class="left"
                                                            colSpan={2 * HEADS.length}
                                                        >
                                                            {props.t(failureKey(reason()))}
                                                        </td>
                                                    </tr>
                                                )}
                                            </Show>
                                        )}
                                    </For>
                                </tbody>
                            </table>
                        </div>
                    </>
                }
            >
                <HeatMap
                    locale={props.locale}
                    t={props.t}
                    cells={props.result.cells}
                    labels={props.labels}
                    names={names() as [string, string]}
                />
            </Show>
        </>
    );
}

/** Lãi của phần dò theo hai tham số. Màu chỉ phụ: ô nào cũng có số và dấu. */
function HeatMap(props: {
    locale: Locale;
    t: TesterT;
    cells: readonly Cell[];
    labels: Labels;
    names: readonly [string, string];
}): JSX.Element {
    const id = createUniqueId();
    const label = (axis: 0 | 1) => props.labels[props.names[axis]] ?? props.names[axis];
    const values = (name: string) =>
        [...new Set(props.cells.map((cell) => cell.params[name]!))].sort((a, b) => a - b);
    const at = (row: number, column: number) =>
        props.cells.find(
            ({ params }) => params[props.names[0]] === row && params[props.names[1]] === column,
        );
    const largest = () =>
        Math.max(0, ...props.cells.map((cell) => Math.abs(cell.train?.totalReturn ?? 0))) || 1;
    return (
        <>
            <p class="tester-note" id={id}>
                {props.t('sweep.map', { row: label(0), column: label(1) })}
            </p>
            <div class="tester-frame">
                <table class="tester-table tester-map" aria-labelledby={id}>
                    <thead>
                        <tr>
                            <th>{`${label(0)} \\ ${label(1)}`}</th>
                            <For each={values(props.names[1])}>
                                {(value) => <th scope="col">{exact(value, props.locale)}</th>}
                            </For>
                        </tr>
                    </thead>
                    <tbody>
                        <For each={values(props.names[0])}>
                            {(row) => (
                                <tr>
                                    <th scope="row">{exact(row, props.locale)}</th>
                                    <For each={values(props.names[1])}>
                                        {(column) => {
                                            const cell = at(row, column);
                                            const value = cell?.train?.totalReturn ?? null;
                                            return (
                                                <td
                                                    classList={tone(value)}
                                                    style={{
                                                        '--heat': `${Math.round((Math.abs(value ?? 0) / largest()) * 50)}%`,
                                                    }}
                                                >
                                                    {cell?.failure
                                                        ? '×'
                                                        : percent(value, props.locale, 1)}
                                                    {few(cell?.train ?? null) ? '*' : ''}
                                                </td>
                                            );
                                        }}
                                    </For>
                                </tr>
                            )}
                        </For>
                    </tbody>
                </table>
            </div>
            <p class="tester-note">{props.t('sweep.mapNote', { count: LIMITS.fewTrades })}</p>
        </>
    );
}
