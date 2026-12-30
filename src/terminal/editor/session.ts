/** Trạng thái của trình soạn công thức: đang soạn bản nào, còn gì chưa lưu. Không Solid, không DOM. */
import { signedInUserId } from '../../account/boot';
import { EDITOR_BUFFER_KEY, storeEditorBuffer, takeSetAsideText } from '../../account/editorBuffer';
import type { BundleVersion, OwnIndicator, Visibility } from '../../library/types';
import type { Params } from '../formula/protocol';
import { newDraft, readDraft, type Draft, type DraftOrigin } from '../indicators/drafts';
import { STARTERS } from './starter';

/** Một lần đăng đã gửi mà chưa có câu trả lời: máy chủ có thể đã đăng xong. */
export interface LostTry {
    readonly slug: string;
    readonly version: string;
    readonly source: string;
    /** Nháp đã gửi, có thể không phải bản đang mở. `null`: chính chữ chưa lưu đang mở. */
    readonly draftId: string | null;
    readonly visibility: Visibility;
}

export interface EditorBuffer {
    /** `null`: chưa lưu thành nháp nào. */
    readonly draftId: string | null;
    readonly name: string;
    readonly source: string;
    readonly params: Params;
    readonly derivedFrom: DraftOrigin | null;
    readonly published: Draft['published'];
    /** Mã và tham số của lần mở hay lưu gần nhất. */
    readonly savedSource: string | null;
    readonly savedParams: Params;
    /** `updatedAt` của nháp lúc mở hay lưu; `null` khi chưa từng lưu (`changedDraft`). */
    readonly openedAt: string | null;
    readonly lost: LostTry | null;
    /** Mức người viết đã chọn cho lần đăng tới; `null`: chưa chọn. */
    readonly level: Visibility | null;
}

export const newBuffer = (source = ''): EditorBuffer => ({
    draftId: null,
    name: '',
    source,
    params: {},
    derivedFrom: null,
    published: null,
    savedSource: null,
    savedParams: {},
    openedAt: null,
    lost: null,
    level: null,
});

export const draftBuffer = (draft: Draft): EditorBuffer => ({
    draftId: draft.id,
    name: draft.name,
    source: draft.source,
    params: draft.params,
    derivedFrom: draft.derivedFrom,
    published: draft.published,
    savedSource: draft.source,
    savedParams: draft.params,
    openedAt: draft.updatedAt,
    lost: null,
    level: null,
});

/** Nguồn gốc ghi ngay ở đây, để không lối lưu hay đăng nào làm mất nó. */
export const forkBuffer = (v: BundleVersion): EditorBuffer => ({
    ...newBuffer(),
    name: v.name,
    source: v.source ?? '',
    derivedFrom: {
        versionId: v.versionId,
        slug: v.slug,
        version: v.version,
        name: v.name,
        author: v.author.handle,
    },
});

/** Mã ẩn của chính mình, đăng tiếp vào đúng chỉ báo ấy. */
export const ownBuffer = ({ card }: OwnIndicator, source: string): EditorBuffer => ({
    ...newBuffer(),
    name: card.name,
    source,
    published: { indicatorId: card.indicatorId, slug: card.slug },
});

/** Công thức mở đầu còn nguyên thì không có gì để lưu. */
export function isDirty(b: EditorBuffer): boolean {
    const clean = b.savedSource === null ? Object.values(STARTERS) : [b.savedSource];
    return !clean.includes(b.source) || JSON.stringify(b.params) !== JSON.stringify(b.savedParams);
}

function parse(text: string | null): EditorBuffer | null {
    let raw: Partial<EditorBuffer> | null;
    try {
        raw = JSON.parse(text ?? 'null');
    } catch {
        return null;
    }
    if (typeof raw !== 'object' || raw === null) return null;
    const { draftId, name, source, params, derivedFrom, published } = raw;
    if (typeof name !== 'string' || typeof source !== 'string') return null;
    // Mượn bộ đọc nháp để kiểm các trường chung; tên rỗng (chưa đặt) thì thay tạm.
    const blank = newDraft({ name: name || '?', source });
    const draft = readDraft(
        JSON.stringify({ ...blank, id: draftId ?? blank.id, params, derivedFrom, published }),
    );
    if (draft === null) return null;
    const { savedSource, savedParams, openedAt, lost, level } = raw;
    const known =
        [lost?.slug, lost?.version, lost?.source].every((each) => typeof each === 'string') &&
        (lost!.draftId === null || typeof lost!.draftId === 'string');
    return {
        draftId: draftId ?? null,
        name,
        source,
        params: draft.params,
        derivedFrom: draft.derivedFrom,
        published: draft.published,
        savedSource: typeof savedSource === 'string' ? savedSource : null,
        savedParams: savedParams ?? {},
        openedAt: typeof openedAt === 'string' ? openedAt : null,
        // Bản trước chỉ đăng được mức mở và không ghi nó.
        lost: known ? { ...lost!, visibility: lost!.visibility ?? 'OPEN' } : null,
        level: level === 'OPEN' || level === 'PROTECTED' ? level : null,
    };
}

/** Bản mà `sessionStorage` không nhận: giữ trong trang, để đóng mở bảng không mất chữ. */
let unstored: EditorBuffer | null = null;

export function loadBuffer(session: Storage | null): EditorBuffer | null {
    if (unstored) return unstored;
    try {
        return parse(session?.getItem(EDITOR_BUFFER_KEY) ?? null);
    } catch {
        return null;
    }
}

/** `false`: chỉ còn trong trang này, tải lại là mất. */
export function storeBuffer(b: EditorBuffer): boolean {
    const stored = storeEditorBuffer(signedInUserId(), JSON.stringify(b));
    unstored = stored ? null : b;
    return stored;
}

/** Chữ chưa lưu của chính người này mà trang trước đã cất đi; bản đã lưu rồi thì bỏ qua. */
export function takeSetAsideBuffer(): EditorBuffer | null {
    try {
        for (let text; (text = takeSetAsideText(signedInUserId())) !== null;) {
            const buffer = parse(text);
            if (buffer && isDirty(buffer)) return buffer;
        }
    } catch {
        // `sessionStorage` bị chặn.
    }
    return null;
}

export type PublishTarget =
    { kind: 'new' } | { kind: 'version'; indicatorId: number; from: string };

/** Bản sửa của người khác không có `published` nên luôn thành chỉ báo mới. */
export function publishTarget(b: EditorBuffer, mine: readonly OwnIndicator[]): PublishTarget {
    const own = mine.find(
        ({ card, state }) => card.indicatorId === b.published?.indicatorId && state !== 'REMOVED',
    );
    return own
        ? { kind: 'version', indicatorId: own.card.indicatorId, from: own.card.latestVersion }
        : { kind: 'new' };
}
