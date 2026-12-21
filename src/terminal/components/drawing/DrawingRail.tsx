/**
 * Thanh công cụ vẽ bên trái lưới (máy tính, máy tính bảng). Dựa trên broker_intelligence
 * `components/DrawingToolbar.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid trên store vẽ của trang,
 * bảng con dùng `MenuButton` của 1b (một bảng mở mỗi lúc, Esc và bấm ra ngoài đóng) thay cho cổng
 * và `placePopover` riêng, hoàn tác và làm lại dời lên thanh trên, nút khoá hết và ẩn hết giữ một tên
 * (trạng thái nằm ở `aria-pressed`). Mọi nút khoá khi tài liệu của ô đang chọn chưa `ready`.
 */
import { createSignal, For, onCleanup, type JSX } from 'solid-js';
import type { DrawingKind } from '@merix/chart';
import { TOOL_GROUPS, toolEntry, type ToolEntry, type ToolGroup } from '../../drawings/groups';
import type { TerminalKey, TerminalT } from '../../i18n';
import type { DrawingStore } from '../../state/drawing';
import { CURSOR_MODES, type CursorMode } from '../../workspace/storage';
import { Icon, type IconName } from '../icons';
import { MenuButton } from '../MenuButton';
import { ToolIcon } from './toolIcons';

const FAVOURITES = 'favourites';

/** How long a press on a group's face is held to open its flyout (K-85). */
export const LONG_PRESS_MS = 450;

const CURSOR_ICONS: Record<CursorMode, IconName> = {
    cross: 'crosshair',
    dot: 'dot',
    arrow: 'cursor',
    eraser: 'eraser',
};

export function DrawingRail(props: { store: DrawingStore; t: TerminalT }): JSX.Element {
    const view = props.store.view;
    const act = props.store.actions;
    const t = props.t;
    const off = () => view.docState !== 'ready';
    /** Mặt của nhóm ★: công cụ chọn sau cùng từ bảng con của chính nhóm ấy. */
    const [favFace, setFavFace] = createSignal<DrawingKind | null>(null);

    // The starred tools as a group of their own, first on the rail (K-86).
    const groups = (): readonly ToolGroup[] => {
        const starred = view.favourites
            .map((kind) => toolEntry(kind)?.tool)
            .filter((tool): tool is ToolEntry => tool !== undefined);
        return starred.length === 0
            ? TOOL_GROUPS
            : [{ id: FAVOURITES, key: 'toolgroup.favourites', tools: starred }, ...TOOL_GROUPS];
    };

    function Group(p: { group: ToolGroup }): JSX.Element {
        const fav = p.group.id === FAVOURITES;
        const face = () => {
            const last = fav ? favFace() : view.lastInGroup[p.group.id];
            return p.group.tools.find((tool) => tool.kind === last) ?? p.group.tools[0]!;
        };
        // The ★ group lights only for the tool on its own face.
        const on = () =>
            fav ? face().kind === view.tool : p.group.tools.some((x) => x.kind === view.tool);

        // Nhấn giữ 450 ms (mọi loại con trỏ) mở bảng con; lần `click` theo sau không cầm công cụ.
        let caret: HTMLButtonElement | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let opened = false;
        let finger = false;
        const endPress = () => {
            clearTimeout(timer);
            timer = undefined;
        };
        onCleanup(endPress);
        const openMenu = () => {
            opened = true;
            if (caret?.getAttribute('aria-expanded') !== 'true') caret?.click();
        };

        return (
            <div class="tool-group" classList={{ favourites: fav }}>
                <button
                    type="button"
                    class="tool"
                    classList={{ active: on() }}
                    aria-pressed={on()}
                    title={t(face().key)}
                    aria-label={t(face().key)}
                    disabled={off()}
                    onPointerDown={(e) => {
                        endPress();
                        opened = false;
                        finger = e.pointerType !== 'mouse';
                        timer = setTimeout(() => {
                            timer = undefined;
                            openMenu();
                        }, LONG_PRESS_MS);
                    }}
                    onPointerUp={endPress}
                    onPointerLeave={endPress}
                    onPointerCancel={endPress}
                    // A held finger brings the browser's own menu, and may cancel the
                    // press before the timer runs: that hold opens the flyout too.
                    onContextMenu={(e) => {
                        e.preventDefault();
                        if (!finger || opened) return;
                        endPress();
                        openMenu();
                    }}
                    onClick={(e) => {
                        // A key's click (no pointer behind it) always arms the tool.
                        if (e.detail === 0) opened = false;
                        if (opened) {
                            opened = false;
                            return;
                        }
                        act.pickTool(face().kind);
                    }}
                >
                    <ToolIcon name={face().icon} />
                </button>
                <MenuButton
                    class="tool-more"
                    side="right"
                    label={t(p.group.key)}
                    disabled={off()}
                    ref={(el) => (caret = el)}
                    menu={(close) => (
                        <For each={p.group.tools}>
                            {(tool) => {
                                const name = t(tool.key);
                                const starred = () => view.favourites.includes(tool.kind);
                                const starKey = (): TerminalKey =>
                                    starred() ? 'tool.unfavourite' : 'tool.favourite';
                                return (
                                    <div class="flyout-row">
                                        <button
                                            type="button"
                                            role="menuitem"
                                            class="flyout-item"
                                            classList={{ active: tool.kind === view.tool }}
                                            onClick={() => {
                                                if (fav) setFavFace(tool.kind);
                                                act.pickTool(tool.kind);
                                                close();
                                            }}
                                        >
                                            <ToolIcon name={tool.icon} />
                                            <span>{name}</span>
                                        </button>
                                        <button
                                            type="button"
                                            class="flyout-star"
                                            classList={{ active: starred() }}
                                            aria-pressed={starred()}
                                            aria-label={`${t(starKey())}: ${name}`}
                                            title={t(starKey())}
                                            onClick={() => act.toggleFavourite(tool.kind)}
                                        >
                                            <Icon name="star" />
                                        </button>
                                    </div>
                                );
                            }}
                        </For>
                    )}
                >
                    <span class="caret" />
                </MenuButton>
            </div>
        );
    }

    function Toggle(p: { label: TerminalKey; icon: IconName; on: boolean; run: () => void }) {
        return (
            <button
                type="button"
                class="tool"
                classList={{ active: p.on }}
                aria-pressed={p.on}
                title={t(p.label)}
                aria-label={t(p.label)}
                disabled={off()}
                onClick={() => p.run()}
            >
                <Icon name={p.icon} />
            </button>
        );
    }

    return (
        <nav class="drawing-rail" aria-label={t('toolbar.drawing')}>
            {/* One button to put the tool down, and a flyout for the pointer mode. */}
            <div class="tool-group">
                <button
                    type="button"
                    class="tool"
                    classList={{ active: view.tool === null }}
                    aria-pressed={view.tool === null}
                    title={t('tool.cursor')}
                    aria-label={t('tool.cursor')}
                    disabled={off()}
                    onClick={() => act.pickTool(null)}
                >
                    <Icon name={CURSOR_ICONS[view.cursor]} />
                </button>
                <MenuButton
                    class="tool-more"
                    side="right"
                    label={t('tool.cursorModes')}
                    disabled={off()}
                    menu={(close) => (
                        <For each={CURSOR_MODES}>
                            {(mode) => (
                                <button
                                    type="button"
                                    role="menuitemradio"
                                    class="flyout-item"
                                    classList={{ active: view.cursor === mode }}
                                    aria-checked={view.cursor === mode}
                                    onClick={() => {
                                        act.setCursor(mode);
                                        close();
                                    }}
                                >
                                    <Icon name={CURSOR_ICONS[mode]} />
                                    {t(`cursor.${mode}`)}
                                </button>
                            )}
                        </For>
                    )}
                >
                    <span class="caret" />
                </MenuButton>
            </div>

            <span class="rail-divider" aria-hidden="true" />
            <For each={groups()}>{(group) => <Group group={group} />}</For>
            <span class="rail-divider" aria-hidden="true" />

            <Toggle label="tool.magnet" icon="magnet" on={view.magnet} run={act.toggleMagnet} />
            <Toggle label="tool.stayMode" icon="stayMode" on={view.stay} run={act.toggleStay} />
            <Toggle
                label="tool.lockAll"
                icon={view.allLocked ? 'lock' : 'unlock'}
                on={view.allLocked}
                run={act.toggleLockAll}
            />
            <Toggle
                label="tool.hideAll"
                icon={view.allHidden ? 'eyeOff' : 'eye'}
                on={view.allHidden}
                run={act.toggleHideAll}
            />
            <span class="rail-divider" aria-hidden="true" />
            <button
                type="button"
                class="tool danger"
                title={t('tool.clear')}
                aria-label={t('tool.clear')}
                disabled={off()}
                onClick={() => act.clearAll()}
            >
                <Icon name="trash" />
            </button>
        </nav>
    );
}
