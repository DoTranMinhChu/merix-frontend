/**
 * Menu "Thao tác danh mục": tạo, đổi tên, nhân bản, xoá danh mục; nhập, xuất tệp; chọn cột; và ô
 * đặt tên mà menu mở ra. Tách từ `Watchlist.tsx` (dựa trên broker_intelligence
 * `components/Watchlist.tsx`, `750b1eb`).
 */
import { For, Show, type JSX } from 'solid-js';
import { errorMessage, useTranslations, type Locale } from '@core/i18n';
import { terminalT } from '../i18n';
import '../i18n/vi-panels';
import type { QuoteStore, WatchlistStore } from '../state/watchlists';
import {
    download,
    downloadCsv,
    exportCsv,
    exportTxt,
    MAX_IMPORT_BYTES,
    shortList,
} from '../watchlist/io';
import { MAX_NAME_LENGTH, type NameError } from '../workspace/names';
import { MAX_LISTS, WATCH_COLUMNS, type WatchColumn } from '../workspace/watchlists';
import { Icon } from './icons';
import { MenuButton } from './MenuButton';
import { columnValue, heading } from './WatchlistRow';

export interface WatchlistMenuProps {
    lists: WatchlistStore;
    quotes: Pick<QuoteStore, 'quote'>;
    /** Các cột đang hiện và các mã theo thứ tự đang hiện: tệp xuất giống bảng. */
    columns: readonly WatchColumn[];
    shown: readonly string[];
    /** Tên hiện của danh mục đang mở (danh mục mặc định có tên của giao diện). */
    listName: string;
    locale: Locale;
    /** Mở ô đặt tên cho danh mục mới, đổi tên hay nhân bản. */
    onNaming(kind: 'new' | 'rename' | 'duplicate'): void;
    /** Còn chỗ cho một danh mục nữa; hết chỗ thì tự báo. */
    roomForList(): boolean;
    onNotice(text: string): void;
    buttonRef(el: HTMLButtonElement): void;
}

export function WatchlistMenu(props: WatchlistMenuProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const st = () => props.lists.state;
    const act = () => props.lists.actions;
    const isDefault = () => st().active === 0;
    let fileInput: HTMLInputElement | undefined;

    const exportAs = (kind: 'txt' | 'csv') => {
        const base = props.listName.replace(/[\\/:*?"<>|]/gu, '_');
        if (kind === 'txt') return download(`${base}.txt`, exportTxt(props.shown), 'text/plain');
        const cols = props.columns;
        const header = [tt('watchlist.symbol'), ...cols.map((c) => tt(heading(c)))];
        // Giá trị chứ không phải chữ của ô: "1,656.09" và "68tr" là chữ với bảng tính.
        const row = (s: string) => [
            s,
            ...cols.map((c) => columnValue(c, s, props.quotes.quote(s))),
        ];
        downloadCsv(`${base}.csv`, exportCsv(props.shown, header, row));
    };

    const onFile = (input: HTMLInputElement) => {
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        // Không đọc tệp quá lớn để là một danh mục: tệp nhầm sẽ làm treo thẻ.
        if (file.size > MAX_IMPORT_BYTES) return props.onNotice(tt('watchlist.importTooLarge'));
        file.text()
            .then((text) => act().importFile(file.name, text))
            .then(
                ({ added, skipped, truncated }) => {
                    const over = truncated
                        ? ` · ${tt('watchlist.importTruncated', { count: truncated })}`
                        : '';
                    if (added.length === 0)
                        return props.onNotice(tt('watchlist.importEmpty') + over);
                    const done =
                        added.length === 1
                            ? tt('watchlist.importedOne')
                            : tt('watchlist.imported', { count: added.length });
                    const rest = skipped.length
                        ? ` · ${tt('watchlist.skipped', { count: skipped.length, list: shortList(skipped) })}`
                        : '';
                    props.onNotice(done + rest + over);
                },
                (error: { code?: string; message?: string }) =>
                    props.onNotice(
                        error.code === 'TOO_LARGE'
                            ? tt('watchlist.importTooLarge')
                            : error.code === 'LISTS_FULL'
                              ? tt('watchlist.listsFull', { count: MAX_LISTS })
                              : errorMessage(t, { ...error, code: error.code ?? 'UNKNOWN' }),
                    ),
            );
    };

    const item = (label: string, run: () => void, disabled = false) => (
        <button type="button" role="menuitem" class="flyout-item" disabled={disabled} onClick={run}>
            {label}
        </button>
    );

    return (
        <>
            <MenuButton
                ref={props.buttonRef}
                class="panel-action"
                label={tt('watchlist.menu')}
                align="right"
                menu={(close) => {
                    const then = (run: () => void) => () => {
                        close();
                        run();
                    };
                    const empty = () =>
                        (st().lists[st().active] ?? st().lists[0]!).symbols.length === 0;
                    return (
                        <>
                            {item(
                                tt('watchlist.newList'),
                                then(() => props.onNaming('new')),
                            )}
                            <Show when={!isDefault()}>
                                {item(
                                    tt('watchlist.renameList'),
                                    then(() => props.onNaming('rename')),
                                )}
                            </Show>
                            {item(
                                tt('watchlist.duplicateList'),
                                then(() => props.onNaming('duplicate')),
                            )}
                            {item(tt('watchlist.clearList'), then(act().clear), empty())}
                            <Show when={!isDefault()}>
                                {item(
                                    tt('watchlist.removeList'),
                                    then(() => act().removeList(st().active)),
                                )}
                            </Show>
                            <div class="menu-separator" role="separator" />
                            {item(
                                tt('watchlist.import'),
                                then(() => props.roomForList() && fileInput?.click()),
                            )}
                            {item(
                                tt('watchlist.exportTxt'),
                                then(() => exportAs('txt')),
                                empty(),
                            )}
                            {item(
                                tt('watchlist.exportCsv'),
                                then(() => exportAs('csv')),
                                empty(),
                            )}
                            <div class="menu-separator" role="separator" />
                            <p class="menu-heading">{tt('watchlist.columns')}</p>
                            <For each={WATCH_COLUMNS}>
                                {(column) => {
                                    const on = () => props.columns.includes(column);
                                    return (
                                        <button
                                            type="button"
                                            role="menuitemcheckbox"
                                            class="flyout-item"
                                            aria-checked={on()}
                                            // Giữ menu mở: thường chọn vài cột một lượt.
                                            onClick={() =>
                                                act().setColumns(
                                                    WATCH_COLUMNS.filter((each) =>
                                                        each === column
                                                            ? !on()
                                                            : props.columns.includes(each),
                                                    ),
                                                )
                                            }
                                        >
                                            <span class="menu-check" aria-hidden="true">
                                                {on() ? '✓' : ''}
                                            </span>
                                            {tt(heading(column))}
                                        </button>
                                    );
                                }}
                            </For>
                        </>
                    );
                }}
            >
                <Icon name="more" />
            </MenuButton>
            <input
                ref={(el) => (fileInput = el)}
                type="file"
                hidden
                accept=".txt,.csv,text/plain,text/csv"
                onChange={(event) => onFile(event.currentTarget)}
            />
        </>
    );
}

/** Ô đặt tên tại chỗ cho danh mục mới, đổi tên hay nhân bản (mở từ menu trên). */
export function ListNameForm(props: {
    initial: string;
    error: NameError | null;
    locale: Locale;
    onSave(name: string): void;
    onCancel(): void;
}): JSX.Element {
    const tt = terminalT(props.locale);
    return (
        <form
            class="name-field watchlist-name"
            onSubmit={(event) => {
                event.preventDefault();
                const input = event.currentTarget.elements.namedItem('name');
                props.onSave((input as HTMLInputElement).value);
            }}
        >
            <input
                ref={(el) => queueMicrotask(() => el.focus())}
                name="name"
                aria-label={tt('watchlist.listName')}
                value={props.initial}
                aria-invalid={props.error !== null}
                onKeyDown={(event) => {
                    if (event.key !== 'Escape') return;
                    // Chỉ đóng ô tên: ngăn kéo quanh nó xem `defaultPrevented`.
                    event.preventDefault();
                    props.onCancel();
                }}
            />
            <span class="name-actions">
                <button type="submit" class="btn btn-primary">
                    {tt('names.save')}
                </button>
                <button type="button" class="btn btn-secondary" onClick={() => props.onCancel()}>
                    {tt('names.cancel')}
                </button>
            </span>
            <Show when={props.error}>
                {(err) => (
                    <span class="name-error">{tt(`names.${err()}`, { max: MAX_NAME_LENGTH })}</span>
                )}
            </Show>
        </form>
    );
}
