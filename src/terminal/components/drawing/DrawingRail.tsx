/**
 * Thanh công cụ vẽ bên trái lưới (máy tính, máy tính bảng). Dựa trên broker_intelligence
 * `components/DrawingToolbar.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid trên store vẽ của trang,
 * bảng con dùng `MenuButton` của 1b (một bảng mở mỗi lúc, Esc và bấm ra ngoài đóng) thay cho cổng
 * và `placePopover` riêng, hoàn tác và làm lại dời lên thanh trên, nút khoá hết và ẩn hết giữ một tên
 * (trạng thái nằm ở `aria-pressed`). Mọi nút khoá khi tài liệu của ô đang chọn chưa `ready`.
 */
import { createComputed, createEffect, createSignal, For, on, onCleanup, type JSX } from 'solid-js';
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

    // The starred tools as a group of their own, first on the rail (K-86). Một đối tượng cố định,
    // `tools` đọc lại mỗi lần: bỏ sao trong bảng con ★ không dựng lại nhóm (bảng con đang mở giữ nguyên).
    const starred = () =>
        view.favourites
            .map((kind) => toolEntry(kind)?.tool)
            .filter((tool): tool is ToolEntry => tool !== undefined);
    const favGroup: ToolGroup = {
        id: FAVOURITES,
        key: 'toolgroup.favourites',
        get tools() {
            return starred();
        },
    };
    const groups = (): readonly ToolGroup[] =>
        starred().length === 0 ? TOOL_GROUPS : [favGroup, ...TOOL_GROUPS];
    let nav: HTMLElement | undefined;
    let modes: HTMLButtonElement | undefined;
    /** Ngón tay bấm xuống nút con trỏ khi bảng kiểu con trỏ đang đóng. */
    let touched = false;

    // Nút đang có tiêu điểm sắp bị khoá (ô đổi mã, tài liệu đang tải): tiêu điểm đỗ trên rail thay vì
    // rơi xuống `body`, rồi về đúng nút ấy khi rail mở lại. `createComputed` chạy trước khi `disabled`
    // được gắn; trả về thì sau khi nút đã mở (`createEffect`).
    let parked: HTMLElement | null = null;
    createComputed(
        on(
            off,
            (locked) => {
                const at = document.activeElement as HTMLElement | null;
                if (!locked || !nav || !at || at === nav || !nav.contains(at)) return;
                parked = at;
                nav.focus();
            },
            { defer: true },
        ),
    );
    createEffect(
        on(
            off,
            (locked) => {
                if (locked || !parked) return;
                if (document.activeElement === nav && parked.isConnected) parked.focus();
                parked = null;
            },
            { defer: true },
        ),
    );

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
        // Bảng con đang mở lúc bấm xuống: lần bấm ra ngoài của `MenuButton` vừa đóng nó.
        let wasOpen = false;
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
            <div class="tool-group" classList={{ favourites: fav }} data-group={p.group.id}>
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
                        wasOpen = caret?.getAttribute('aria-expanded') === 'true';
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
                        // Chạm lại mặt của công cụ đang cầm mở bảng con của nhóm (như BI): ngón
                        // tay không có mũi tên nhỏ ở góc. Bảng vừa đóng bởi chính lần bấm này thì thôi.
                        if (face().kind === view.tool) {
                            if (e.detail === 0 || !wasOpen) caret?.click();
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
                                        {/* Mục của menu (mũi tên đi tới được), không đóng menu. */}
                                        <button
                                            type="button"
                                            role="menuitemcheckbox"
                                            class="flyout-star"
                                            classList={{ active: starred() }}
                                            aria-checked={starred()}
                                            aria-label={`${t(starKey())}: ${name}`}
                                            title={t(starKey())}
                                            onClick={(e) => {
                                                const menu =
                                                    e.currentTarget.closest('[role="menu"]');
                                                act.toggleFavourite(tool.kind);
                                                if (!fav) return;
                                                // Hàng vừa bỏ sao biến mất khỏi ★: focus sang mục đầu
                                                // của bảng con, hay về mặt nhóm thật khi ★ mất hẳn.
                                                const to = menu?.isConnected
                                                    ? menu.querySelector('[role^="menuitem"]')
                                                    : nav?.querySelector(
                                                          `[data-group="${toolEntry(tool.kind)?.group.id}"] .tool`,
                                                      );
                                                (to as HTMLElement | null)?.focus();
                                            }}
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
        <nav
            ref={(el) => (nav = el)}
            class="drawing-rail"
            aria-label={t('toolbar.drawing')}
            tabIndex={-1}
        >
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
                    onPointerDown={(e) => {
                        touched =
                            e.pointerType !== 'mouse' &&
                            modes?.getAttribute('aria-expanded') !== 'true';
                    }}
                    // Chạm lại nút đang chọn mở bảng kiểu con trỏ, như các nhóm công cụ.
                    onClick={(e) => {
                        if (e.detail > 0 && touched && view.tool === null) modes?.click();
                        else act.pickTool(null);
                    }}
                >
                    <Icon name={CURSOR_ICONS[view.cursor]} />
                </button>
                <MenuButton
                    class="tool-more"
                    side="right"
                    label={t('tool.cursorModes')}
                    disabled={off()}
                    ref={(el) => (modes = el)}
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
