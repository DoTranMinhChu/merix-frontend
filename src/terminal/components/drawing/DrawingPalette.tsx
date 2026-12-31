/**
 * Tẩy ở đây là trạng thái của trang, không phải kiểu con trỏ đã lưu: tẩy bật từ máy tính không xoá
 * hình khi chạm. Tài liệu của ô chưa `ready` thì mọi nút vẽ tắt.
 */
import { For, Show, type JSX } from 'solid-js';
import type { DrawingKind } from '@merix/chart';
import { TOOL_GROUPS, toolEntry, type ToolEntry } from '../../drawings/groups';
import type { TerminalKey, TerminalT } from '../../i18n';
import type { DrawingStore } from '../../state/drawing';
import { Icon, type IconName } from '../icons';
import { ToolIcon } from './toolIcons';

export function DrawingPalette(props: {
    store: DrawingStore;
    t: TerminalT;
    /** Đã cầm công cụ: ngăn đóng để còn biểu đồ mà vẽ. */
    onPicked(): void;
    erasing: boolean;
    onEraser(): void;
}): JSX.Element {
    const view = props.store.view;
    const act = props.store.actions;
    const t = props.t;
    const off = () => view.docState !== 'ready';
    const starred = () =>
        view.favourites
            .map((kind) => toolEntry(kind)?.tool)
            .filter((tool): tool is ToolEntry => tool !== undefined);
    const pick = (kind: DrawingKind) => {
        act.pickTool(kind);
        props.onPicked();
    };

    /** `star` thêm dải sao bên cạnh mỗi ô. */
    function Tools(p: { label: TerminalKey; tools: readonly ToolEntry[]; star: boolean }) {
        return (
            <section class="palette-section">
                <h3 class="palette-heading">{t(p.label)}</h3>
                <div class="palette-tools">
                    <For each={p.tools}>
                        {(tool) => {
                            const name = t(tool.key);
                            const isStarred = () => view.favourites.includes(tool.kind);
                            const starKey = (): TerminalKey =>
                                isStarred() ? 'tool.unfavourite' : 'tool.favourite';
                            return (
                                <div class="palette-cell">
                                    <button
                                        type="button"
                                        class="palette-tool"
                                        classList={{ active: tool.kind === view.tool }}
                                        aria-pressed={tool.kind === view.tool}
                                        disabled={off()}
                                        onClick={() => pick(tool.kind)}
                                    >
                                        <ToolIcon name={tool.icon} size={20} />
                                        <span>{name}</span>
                                    </button>
                                    {/* Dải riêng chứ không ở góc ô: chạm gần góc là cầm công cụ. */}
                                    <Show when={p.star}>
                                        <button
                                            type="button"
                                            class="palette-star"
                                            classList={{ active: isStarred() }}
                                            aria-pressed={isStarred()}
                                            aria-label={`${t(starKey())}: ${name}`}
                                            title={t(starKey())}
                                            onClick={() => act.toggleFavourite(tool.kind)}
                                        >
                                            <Icon name="star" />
                                        </button>
                                    </Show>
                                </div>
                            );
                        }}
                    </For>
                </div>
            </section>
        );
    }

    function Utility(p: {
        label: TerminalKey;
        icon: IconName;
        run: () => void;
        pressed?: boolean;
        disabled?: boolean;
    }) {
        return (
            <button
                type="button"
                class="palette-utility"
                classList={{ active: p.pressed === true }}
                aria-pressed={p.pressed}
                aria-label={t(p.label)}
                title={t(p.label)}
                disabled={off() || p.disabled === true}
                onClick={() => p.run()}
            >
                <Icon name={p.icon} size={20} />
            </button>
        );
    }

    return (
        <div class="drawing-palette">
            <div class="palette-scroll">
                <Show when={starred().length > 0}>
                    <Tools label="toolgroup.favourites" tools={starred()} star={false} />
                </Show>
                <For each={TOOL_GROUPS}>
                    {(group) => <Tools label={group.key} tools={group.tools} star />}
                </For>
            </div>
            <div class="palette-utilities">
                <Utility
                    label="tool.magnet"
                    icon="magnet"
                    pressed={view.magnet}
                    run={act.toggleMagnet}
                />
                <Utility
                    label="tool.stayMode"
                    icon="stayMode"
                    pressed={view.stay}
                    run={act.toggleStay}
                />
                <Utility
                    label="cursor.eraser"
                    icon="eraser"
                    pressed={props.erasing}
                    run={() => props.onEraser()}
                />
                <Utility
                    label="tool.lockAll"
                    icon={view.allLocked ? 'lock' : 'unlock'}
                    pressed={view.allLocked}
                    run={act.toggleLockAll}
                />
                <Utility
                    label="tool.hideAll"
                    icon={view.allHidden ? 'eyeOff' : 'eye'}
                    pressed={view.allHidden}
                    run={act.toggleHideAll}
                />
                <Utility label="tool.undo" icon="undo" disabled={!view.canUndo} run={act.undo} />
                <Utility label="tool.redo" icon="redo" disabled={!view.canRedo} run={act.redo} />
                <Utility label="tool.clear" icon="trash" run={act.clearAll} />
            </div>
        </div>
    );
}
