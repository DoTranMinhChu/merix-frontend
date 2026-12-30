/** Luật của trang kiểm duyệt: đọc biểu mẫu, và biết việc nào đang làm được. */
import type { CommunityKey } from '@core/i18n/community';
import {
    ACTIONS,
    RULES,
    type Action,
    type CaseView,
    type DecisionInput,
} from '../../community/types';
import { hasHidden } from '../../library/text';

export const NOTE_MAX = 500;

export type FieldErrors = Partial<Record<'rule' | 'note' | 'confirm' | 'form', CommunityKey>>;

const isId = (text: string) => /^[1-9]\d{0,18}$/.test(text);
const known = <T extends string>(list: readonly T[], value: string): value is T =>
    (list as readonly string[]).includes(value);

/** Cùng luật với `check_decision_note` của backend, để người gõ biết sai ở đâu. */
function noteError(note: string): CommunityKey | null {
    if ([...note].length > NOTE_MAX) return 'moderation.noteTooLong';
    if (hasHidden(note, true)) return 'moderation.noteHidden';
    return /:\/\/|www\./.test(note.normalize('NFKC').toLowerCase()) ? 'moderation.noteLinks' : null;
}

export function decisionInput(form: FormData): { input: DecisionInput } | { errors: FieldErrors } {
    const text = (name: string) => String(form.get(name) ?? '');
    const [caseId, action, last] = [text('caseId'), text('action'), text('lastDecisionId')];
    if (isId(caseId) && !action) return { errors: { form: 'moderation.actionMissing' } };
    if (!isId(caseId) || !known(ACTIONS, action) || (last && !isId(last)))
        return { errors: { form: 'moderation.invalid' } };

    // Luật còn chọn từ trước không được thành lý do của việc khôi phục hay bỏ qua.
    const harms = action === 'HIDE' || action === 'LOCK';
    const picked = text('rule');
    const rule = harms && known(RULES, picked) ? picked : null;
    const note = text('note').replaceAll('\r\n', '\n').trim();
    const wrongNote = noteError(note);
    const errors: FieldErrors = {
        ...(harms && !rule && { rule: 'moderation.ruleMissing' }),
        ...(wrongNote && { note: wrongNote }),
        ...(action === 'LOCK' && !form.has('confirm') && { confirm: 'moderation.confirmMissing' }),
    };
    if (Object.keys(errors).length) return { errors };
    return { input: { caseId, action, rule, note, lastDecisionId: last || null } };
}

/**
 * Quyết định mới nhất của vụ, khi nó là của chính người này và mới hơn lúc mở biểu mẫu. `sent`: chính
 * lần gửi này (tải lại trang, bấm đúp, câu trả lời trước bị mất). `other`: ghi ở một thẻ khác.
 */
export function ownDecision(
    view: CaseView,
    sent: DecisionInput,
    viewer: Viewer,
): 'sent' | 'other' | null {
    const last = view.decisions[0];
    if (!last || last.decisionId === sent.lastDecisionId) return null;
    if (last.moderator.handle !== viewer.handle) return null;
    const { action, rule, note } = sent;
    return last.action === action && last.rule === rule && last.note === note ? 'sent' : 'other';
}

export interface Viewer {
    admin: boolean;
    /** Tên người dùng của người đang xem; `null` khi chưa biết, backend vẫn từ chối. */
    handle: string | null;
}

/** Bình luận đã xoá không còn chữ nào để ẩn hay khôi phục. */
const isGone = ({ target, targetKind }: CaseView) => targetKind === 'COMMENT' && !target.text;

/** Vì sao người này không làm được việc mà vụ còn cần, bằng mã lỗi của backend. */
export function refusals(view: CaseView, viewer: Viewer): string[] {
    const { owner, target } = view;
    if (owner.handle === viewer.handle) return ['CANNOT_MODERATE_SELF'];
    if (viewer.admin) return [];
    if (owner.staff) return ['CANNOT_MODERATE_STAFF'];
    return [
        ...(target.hidden && target.hiddenByAdmin && !isGone(view) ? ['HIDDEN_BY_ADMIN'] : []),
        ...(owner.locked && owner.lockedByAdmin ? ['LOCKED_BY_ADMIN'] : []),
    ];
}

/**
 * Quản trị viên khoá lại được tài khoản mà người kiểm duyệt đã khoá, để từ đó chỉ quản trị viên mở được.
 * Không có thư thứ hai.
 */
export const takesLockOver = ({ owner }: CaseView, viewer: Viewer): boolean =>
    viewer.admin && owner.locked && !owner.lockedByAdmin;

/** Vụ đã đóng chỉ nhận khôi phục và mở khoá. Tài khoản không có gì để khôi phục. */
export function possibleActions(view: CaseView, viewer: Viewer): Action[] {
    const stopped = refusals(view, viewer);
    if (stopped.some((code) => code.startsWith('CANNOT_'))) return [];
    const { target, owner } = view;
    const open = view.closedAt === null;
    const gone = isGone(view);
    const can: Record<Action, boolean> = {
        HIDE: open && !target.hidden && !gone,
        RESTORE: target.hidden && !gone && !stopped.includes('HIDDEN_BY_ADMIN'),
        LOCK: open && (!owner.locked || takesLockOver(view, viewer)),
        UNLOCK: owner.locked && !stopped.includes('LOCKED_BY_ADMIN'),
        DISMISS: open,
    };
    return ACTIONS.filter((action) => can[action]);
}

/** Bản chụp lúc báo cáo, mỗi bản một lần, bỏ bản giống hiện tại. Dòng đầu là tên. */
export function oldSnapshots(view: CaseView): (string | null)[] {
    const { target, targetKind, owner } = view;
    // Bản chụp của bình luận mang tên người viết; của chỉ báo thì có cả số phiên bản.
    const name = {
        INDICATOR: `${target.label} ${target.version ?? ''}`.trimEnd(),
        COMMENT: owner.displayName,
        USER: target.label,
    }[targetKind];
    const seen = new Set<string | null>([null, `${name}\n${target.text}`.trimEnd()]);
    return view.reports.map(({ snapshot }) => {
        if (seen.has(snapshot)) return null;
        seen.add(snapshot);
        return snapshot;
    });
}
