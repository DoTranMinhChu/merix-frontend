// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimEditorBuffer, EDITOR_BUFFER_KEY } from '../../account/editorBuffer';
import type { BundleVersion, OwnIndicator } from '../../library/types';
import { newDraft } from '../indicators/drafts';
import {
    draftBuffer,
    forkBuffer,
    isDirty,
    loadBuffer,
    newBuffer,
    ownBuffer,
    publishTarget,
    storeBuffer,
    takeSetAsideBuffer,
    type EditorBuffer,
} from './session';
import { STARTERS } from './starter';

const LINE = 'indicator("A")\nplot(close)\n';

const original: BundleVersion = {
    versionId: 7,
    slug: 'rsi_plus',
    name: 'RSI Plus',
    version: '1.2.0',
    author: { handle: 'an', displayName: 'An' },
    visibility: 'OPEN',
    source: LINE,
    runsOnServer: false,
    signals: [],
    overlay: true,
    inputs: [],
    imports: [],
    latest: { versionId: 9, version: '1.3.0' },
    derivedFrom: null,
};
const own = (patch: Partial<OwnIndicator> = {}): OwnIndicator => ({
    card: {
        indicatorId: 5,
        slug: 'my_line',
        name: 'My line',
        summary: '',
        category: 'OTHER',
        visibility: 'OPEN',
        author: { handle: 'toi', displayName: 'Tôi' },
        latestVersionId: 11,
        latestVersion: '1.4.2',
        publishedAt: '2026-12-01T00:00:00Z',
        useCount: 0,
        likeCount: 0,
        derivedFrom: null,
        signals: [],
    },
    state: 'LISTED',
    description: '',
    derivedFromVersionId: null,
    sourceReads: [],
    ...patch,
});
const typed = (patch: Partial<EditorBuffer> = {}): EditorBuffer => ({
    ...newBuffer(),
    source: LINE,
    ...patch,
});

beforeEach(() => {
    sessionStorage.clear();
    delete document.documentElement.dataset.account;
});
afterEach(() => vi.unstubAllGlobals());

describe('chữ đang gõ', () => {
    it('unsaved text survives a reload', () => {
        const buffer = typed({ name: 'Đà giá', params: { length: 5 }, level: 'PROTECTED' });
        storeBuffer(buffer);
        expect(loadBuffer(sessionStorage)).toEqual(buffer);
        sessionStorage.setItem(EDITOR_BUFFER_KEY, JSON.stringify({ ...buffer, level: 'X' }));
        expect(loadBuffer(sessionStorage)).toEqual({ ...buffer, level: null });
    });

    it('a publish without an answer survives a reload, a damaged one is dropped alone', () => {
        const lost = { slug: 'my_line', version: '1.4.3', source: LINE, draftId: null };
        for (const visibility of ['OPEN', 'PROTECTED'] as const) {
            storeBuffer(typed({ lost: { ...lost, visibility } }));
            expect(loadBuffer(sessionStorage)).toEqual(typed({ lost: { ...lost, visibility } }));
        }
        // Ghi bởi bản trước, lúc chỉ có mức mở.
        sessionStorage.setItem(EDITOR_BUFFER_KEY, JSON.stringify({ ...typed(), lost }));
        expect(loadBuffer(sessionStorage)?.lost).toEqual({ ...lost, visibility: 'OPEN' });
        for (const bad of [3, {}, { ...lost, slug: 1 }, { ...lost, draftId: 2 }]) {
            sessionStorage.setItem(EDITOR_BUFFER_KEY, JSON.stringify({ ...typed(), lost: bad }));
            expect(loadBuffer(sessionStorage)).toEqual(typed());
        }
    });

    it('a damaged or missing buffer is no buffer', () => {
        expect(loadBuffer(sessionStorage)).toBeNull();
        expect(loadBuffer(null)).toBeNull();
        for (const raw of ['{', '[]', '{"source":1}', JSON.stringify({ ...typed(), name: 3 })]) {
            sessionStorage.setItem(EDITOR_BUFFER_KEY, raw);
            expect(loadBuffer(sessionStorage), raw).toBeNull();
        }
    });

    it('is written under the person the page was made for', () => {
        document.documentElement.dataset.account = '3';
        storeBuffer(typed());
        // Người khác mở trang trong thẻ này: không thấy chữ ấy.
        claimEditorBuffer(4);
        expect(loadBuffer(sessionStorage)).toBeNull();
    });

    it('text that session storage refuses is still there when the panel opens again', () => {
        const real = sessionStorage;
        vi.stubGlobal('sessionStorage', {
            getItem: (k: string) => real.getItem(k),
            removeItem: (k: string) => real.removeItem(k),
            setItem: () => {
                throw new DOMException('full', 'QuotaExceededError');
            },
        });
        expect(storeBuffer(typed({ name: 'Giữ lại' }))).toBe(false);
        expect(loadBuffer(sessionStorage)?.name).toBe('Giữ lại');
        vi.unstubAllGlobals();
        storeBuffer(typed({ name: 'Ghi được' }));
        expect(loadBuffer(sessionStorage)?.name).toBe('Ghi được');
    });

    it('brings back text set aside for this person, skipping saved copies', () => {
        document.documentElement.dataset.account = '3';
        storeBuffer(typed({ name: 'Chưa lưu' }));
        claimEditorBuffer(4);
        document.documentElement.dataset.account = '4';
        storeBuffer(typed({ name: 'Của người 4', savedSource: LINE }));
        claimEditorBuffer(3);
        document.documentElement.dataset.account = '3';
        // Mở lại trang đã trả chữ về; lần cất nữa thì lấy bằng tay.
        expect(loadBuffer(sessionStorage)?.name).toBe('Chưa lưu');
        claimEditorBuffer(4);
        expect(takeSetAsideBuffer()?.name).toBe('Chưa lưu');
        expect(takeSetAsideBuffer()).toBeNull();
    });
});

describe('isDirty', () => {
    it('the untouched starter is nothing to save, everything typed is', () => {
        // Chuyển ngôn ngữ giữa chừng: công thức mở đầu của thứ tiếng kia cũng là chưa gõ gì.
        for (const starter of Object.values(STARTERS))
            expect(isDirty(newBuffer(starter))).toBe(false);
        expect(isDirty(typed())).toBe(true);
        expect(isDirty(typed({ savedSource: LINE }))).toBe(false);
        expect(isDirty(typed({ savedSource: LINE + ' ' }))).toBe(true);
    });

    it('changed inputs count too', () => {
        const saved = typed({ savedSource: LINE, params: { a: 1 }, savedParams: { a: 1 } });
        expect(isDirty(saved)).toBe(false);
        expect(isDirty({ ...saved, params: { a: 2 } })).toBe(true);
    });
});

describe('bản sửa và bản nháp', () => {
    it('a fork records its origin before the first save', () => {
        const fork = forkBuffer(original);
        expect(fork).toMatchObject({
            draftId: null,
            name: 'RSI Plus',
            source: LINE,
            published: null,
            derivedFrom: {
                versionId: 7,
                slug: 'rsi_plus',
                version: '1.2.0',
                name: 'RSI Plus',
                author: 'an',
            },
        });
        expect(isDirty(fork)).toBe(true);
    });

    it('a stored draft opens clean and remembers when it was read', () => {
        const draft = newDraft({ name: 'Nháp', source: LINE });
        const buffer = draftBuffer(draft);
        expect(buffer).toMatchObject({ draftId: draft.id, openedAt: draft.updatedAt });
        expect(isDirty(buffer)).toBe(false);
    });
});

describe('publishTarget', () => {
    const published = { indicatorId: 5, slug: 'my_line' };

    it('sends a fork to a new indicator', () => {
        expect(publishTarget(forkBuffer(original), [own()])).toEqual({ kind: 'new' });
    });

    it('own published draft goes to the next version', () => {
        expect(publishTarget(typed({ published }), [own()])).toEqual({
            kind: 'version',
            indicatorId: 5,
            from: '1.4.2',
        });
    });

    it('an unknown or removed indicator cannot get a version', () => {
        expect(publishTarget(typed({ published }), [])).toEqual({ kind: 'new' });
        expect(publishTarget(typed({ published }), [own({ state: 'REMOVED' })])).toEqual({
            kind: 'new',
        });
    });
});

it('opening my hidden source publishes back to the same indicator', () => {
    const hidden = own({ card: { ...own().card, visibility: 'PROTECTED' } });
    const buffer = ownBuffer(hidden, LINE);
    expect(buffer).toMatchObject({ name: 'My line', source: LINE, draftId: null, params: {} });
    expect(isDirty(buffer)).toBe(true);
    expect(publishTarget(buffer, [hidden])).toEqual({
        kind: 'version',
        indicatorId: 5,
        from: '1.4.2',
    });
});
