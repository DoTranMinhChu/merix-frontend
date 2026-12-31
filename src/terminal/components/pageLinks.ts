/** Liên kết của trang: chép liên kết chia sẻ, và nhận liên kết ở phần `#` của địa chỉ. */
import { createSignal, onCleanup } from 'solid-js';
import { unwrap } from 'solid-js/store';
import { localePath, type Locale } from '@core/i18n';
import { terminalT } from '../i18n';
import { MAX_INDICATORS, type IndicatorInstance } from '../indicators/instance';
import { indicatorName } from '../indicators/resolve';
import { isUserDefId } from '../indicators/user';
import { fromLink } from '../state/indicators';
import type { NoticeAction, NoticeStore } from '../state/notices';
import type { WorkspaceActions } from '../state/workspace';
import type { ViewRange } from '../workspace/share';
import { SYNC_AXES, type TerminalWorkspace } from '../workspace/storage';
import type { CellView, CellViews } from './ChartCell';
import type { EditorTarget } from './editor/EditorPanel';
import type { ToolTarget } from './tools/types';

let shareCode: typeof import('../workspace/share') | undefined;
/** `undefined` khi không tải được. `mount.ts` gọi trước khi gắn, nếu địa chỉ có `#view=`. */
export const loadShare = async () =>
    (shareCode ??= await import('../workspace/share').catch((error: unknown) => {
        console.error(error);
        return undefined;
    }));

interface PageLinksHost {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    notices: Pick<NoticeStore, 'push' | 'dismiss'>;
    locale: Locale;
    announceAdded(added: IndicatorInstance, action?: NoticeAction): void;
    openEditor(target: EditorTarget): void;
    openScan(target: ToolTarget, replace: boolean): void;
}

/** Gọi trong phạm vi của terminal. */
export function createPageLinks(host: PageLinksHost) {
    const { ws, actions, notices, locale } = host;
    const tt = terminalT(locale);
    // Khoảng thời gian của từng ô đang gắn, và khoảng của liên kết đang chờ ô đang chọn.
    const cellViews = new Map<number, CellView>();
    let sharedRange: ViewRange | null = null;
    const views: CellViews = {
        take: (index) => {
            if (sharedRange === null || index !== ws.activeSlot) return undefined;
            const range = sharedRange;
            sharedRange = null;
            return range;
        },
        register: (index, view) => {
            cellViews.set(index, view);
            return () => {
                if (cellViews.get(index) === view) cellViews.delete(index);
            };
        },
    };
    let gone = false;
    onCleanup(() => (gone = true));
    // Safari chỉ cho chép ngay trong cú bấm: phần mã hoá phải có sẵn trước lần bấm đầu.
    const early = setTimeout(() => void loadShare(), 3000);
    onCleanup(() => clearTimeout(early));
    const snapshot = () => JSON.parse(JSON.stringify(unwrap(ws))) as TerminalWorkspace;

    /** `#view=`: áp rồi xoá hash. `saved` là thứ nút hoàn tác trả về. */
    const openShared = async (saved: () => TerminalWorkspace) => {
        const { hash } = location;
        if (!hash.startsWith('#view=')) return;
        let share = shareCode;
        if (!share) {
            share = await loadShare();
            // Trong lúc chờ, trang đã đóng, đã sang mã khác hay đã nhận liên kết khác.
            if (gone || location.hash !== hash) return;
            // Hash còn đó: tải lại trang là thử lại.
            if (!share) return void notices.push('share.notLoaded');
            // Biểu đồ đã dùng được trong lúc chờ: hoàn tác về đúng lúc này.
            saved = snapshot;
        }
        history.replaceState(history.state, '', location.pathname + location.search);
        const decoded = share.decodeView(hash, unwrap(ws));
        if (decoded === null) return void notices.push('share.invalid');
        const before = saved();
        const off = SYNC_AXES.filter((axis) => unwrap(ws).sync[axis] && !decoded.ws.sync[axis]);
        sharedRange = decoded.range;
        actions.replaceWorkspace(decoded.ws);
        // Ô đang chọn đã gắn sẵn thì không gọi `take` nữa: đặt thẳng.
        const mounted = cellViews.get(ws.activeSlot);
        if (sharedRange !== null && mounted) {
            mounted.show(sharedRange);
            sharedRange = null;
        }
        // Chỉ trả lại phần liên kết đã thay; thanh bên, ưa thích, cài đặt đổi sau đó được giữ.
        const undo = () => {
            const now = unwrap(ws);
            const { layout, activeSlot, maximizedSlot, slots } = before;
            const sync = { ...now.sync };
            for (const axis of off) sync[axis] = true;
            actions.replaceWorkspace({ ...now, layout, activeSlot, maximizedSlot, slots, sync });
        };
        notices.push('share.opened', undefined, { labelKey: 'toast.undo', run: undo });
    };

    // Liên kết phải chép tay (clipboard bị từ chối), và nút đã mở để trả tiêu điểm.
    const [prompt, setPrompt] = createSignal<{ url: string; opener: HTMLElement }>();
    const closePrompt = () => {
        prompt()?.opener.focus();
        setPrompt(undefined);
    };
    const share = async (opener: HTMLElement) => {
        const range = cellViews.get(ws.activeSlot)?.read() ?? null;
        const encoder = await loadShare();
        if (!encoder) return void notices.push('toolbar.linkFailed');
        const { link, trimmed, dropped } = encoder.encodeView(unwrap(ws), range);
        const { symbol } = ws.slots[ws.activeSlot]!;
        const url = location.origin + localePath(locale, '/asset/' + symbol) + link;
        try {
            await navigator.clipboard.writeText(url);
            // Câu về nháp cũng nói "đã chép": chỉ thêm câu kia khi nó còn nói điều khác.
            if (dropped > 0) notices.push('share.draftsLeftOut', { count: dropped });
            if (trimmed || dropped === 0)
                notices.push(
                    trimmed === 'charts'
                        ? 'toolbar.linkTrimmedCharts'
                        : trimmed === 'styles'
                          ? 'toolbar.linkTrimmed'
                          : 'toolbar.linkCopied',
                );
        } catch {
            setPrompt({ url, opener });
        }
    };

    /** `#add=<versionId>`: ghim đúng phiên bản ấy vào ô đang chọn. */
    const addVersion = (versionId: number) => {
        const slot = ws.activeSlot;
        const outcome = actions.addIndicator(slot, `lib:${versionId}`);
        if (!outcome.ok) return void notices.push('indicators.limit', { max: MAX_INDICATORS });
        const { added } = outcome;
        const undo = () => void actions.removeIndicator(slot, added.id);
        host.announceAdded(added, { labelKey: 'toast.undo', run: undo });
        // Không đếm được thì thôi.
        import('../../library/client').then(
            (library) => library.recordUse(versionId),
            () => {},
        );
    };
    let trial: number | undefined;
    /** `#indicator=sma:20,sma:50`: xem tạm các chỉ báo dựng sẵn mà ô đang chọn chưa có. */
    const tryBuiltins = (text: string) => {
        const wanted = fromLink(text);
        if (wanted === null) return void notices.push('indicators.linkInvalid');
        const { added, full } = actions.setTransient(wanted);
        // Nút của câu trước giờ sẽ giữ nhầm thứ khác.
        if (trial !== undefined) notices.dismiss(trial);
        if (full) notices.push('indicators.limit', { max: MAX_INDICATORS });
        if (added.length === 0) return;
        const name = added.map((each) => indicatorName(each, locale, tt)).join(', ');
        trial = notices.push(
            'indicators.trying',
            { name },
            { labelKey: 'indicators.keep', run: actions.keepTransient },
        );
    };
    const openLink = (saved: () => TerminalWorkspace) => {
        const [, kind, id] = /^#(add|fork|scan|indicator)=(.*)$/.exec(location.hash) ?? [];
        if (!kind) return void openShared(saved);
        history.replaceState(history.state, '', location.pathname + location.search);
        if (kind === 'indicator') return tryBuiltins(id!);
        // Cùng luật với kho: số lạ thì lần đọc sau sẽ bỏ chỉ báo.
        const defId = `lib:${id}`;
        if (!isUserDefId(defId))
            notices.push(kind === 'add' ? 'indicators.linkInvalid' : 'share.invalid');
        else if (kind === 'add') addVersion(Number(id));
        else if (kind === 'fork') host.openEditor({ kind, versionId: Number(id) });
        else host.openScan({ defId, params: {}, name: '' }, true);
    };

    return {
        views,
        share,
        prompt,
        closePrompt,
        /**
         * Áp liên kết đang có trên địa chỉ, rồi nghe các liên kết dán vào tab đang mở (chỉ đổi hash,
         * không tải lại trang). `saved`: bố cục mà nút hoàn tác của liên kết đầu trả về.
         */
        listen(saved: () => TerminalWorkspace): void {
            openLink(saved);
            const onHash = () => openLink(snapshot);
            window.addEventListener('hashchange', onHash);
            onCleanup(() => window.removeEventListener('hashchange', onHash));
        },
    };
}
