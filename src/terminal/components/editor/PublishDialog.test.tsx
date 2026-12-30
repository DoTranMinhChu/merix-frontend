// @vitest-environment happy-dom
import { createStore } from 'solid-js/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { OwnIndicator } from '../../../library/types';
import { newBuffer, type EditorBuffer } from '../../editor/session';
import { terminalT } from '../../i18n';
import { editorT, editorVi } from '../../i18n/editor';
import { PublishDialog, type PublishDialogProps } from './PublishDialog';

const t = editorT('vi');
const tt = terminalT('vi');

const api = vi.hoisted(() => ({
    myIndicators: vi.fn(),
    publishNew: vi.fn(),
    publishVersion: vi.fn(),
    updateIndicator: vi.fn(),
}));
vi.mock('../../../library/client', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    ...api,
}));

const own = (over: Partial<OwnIndicator['card']> = {}, state = 'LISTED'): OwnIndicator => ({
    card: {
        indicatorId: 5,
        slug: 'my_line',
        name: 'Đường cũ',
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
        ...over,
    },
    state,
    description: '',
    derivedFromVersionId: null,
    sourceReads: [],
});
const done = (data: unknown) => ({ ok: true, data });
const refuse = (code: string, status = 400) => ({ ok: false, status, code });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const onPublished = vi.fn();
const onClose = vi.fn();
function open(patch: Partial<PublishDialogProps> = {}, buffer: Partial<EditorBuffer> = {}) {
    const [props, setProps] = createStore<PublishDialogProps>({
        locale: 'vi',
        buffer: { ...newBuffer(), name: 'Đường của tôi', source: 'plot(close)', ...buffer },
        blocked: null,
        onPublished,
        onLost: (lost) => setProps({ buffer: { ...props.buffer, lost } }),
        onClose,
        ...patch,
    });
    render(() => <PublishDialog {...props} />);
    return setProps;
}
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const fill = (name: string, value: string) => fireEvent.input(field(name), { target: { value } });
const send = () => screen.getByRole<HTMLButtonElement>('button', { name: t('publish.send') });
const submit = () => fireEvent.submit(document.querySelector('form')!);

beforeEach(() => {
    for (const each of [...Object.values(api), onPublished, onClose]) each.mockReset();
    api.myIndicators.mockResolvedValue(done([]));
    document.documentElement.dataset.account = '3';
    history.replaceState(null, '', '/chart/FPT?tf=1W');
});
afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.account;
});

describe('who may publish', () => {
    it('publishing is blocked while there are errors', async () => {
        const setProps = open({ blocked: 'errors' });
        await settle();
        expect(send().disabled).toBe(true);
        expect(screen.getByText(t('publish.error.SOURCE_INVALID'))).toBeTruthy();
        submit();
        expect(api.publishNew).not.toHaveBeenCalled();
        setProps('blocked', 'foreign');
        expect(screen.getByText(t('publish.error.FOREIGN_UNSUPPORTED'))).toBeTruthy();
        setProps('blocked', null);
        expect(send().disabled).toBe(false);
        expect(screen.getByText(t('publish.disclosure'))).toBeTruthy();
    });

    it('signed out offers sign-in with a way back', async () => {
        delete document.documentElement.dataset.account;
        open();
        await settle();
        const link = screen.getByRole<HTMLAnchorElement>('link', { name: t('publish.signIn') });
        expect(link.getAttribute('href')).toBe(
            '/account/sign-in?next=' + encodeURIComponent('/chart/FPT?tf=1W'),
        );
        expect(screen.queryByRole('button', { name: t('publish.send') })).toBeNull();
        expect(screen.getByText(t('publish.disclosure'))).toBeTruthy();
        expect(api.myIndicators).not.toHaveBeenCalled();
    });
});

describe('a new indicator', () => {
    it('suggests an id from the name and sends what was typed', async () => {
        api.publishNew.mockResolvedValue(
            done({ indicatorId: 9, versionId: 30, slug: 'duong_cua_toi', version: '1.0.0' }),
        );
        open();
        await settle();
        expect(field(t('publish.slug')).value).toBe('duong_cua_toi');
        fill(t('publish.name'), 'Đà 2 nến');
        expect(field(t('publish.slug')).value).toBe('da_2_nen');
        fill(t('publish.slug'), 'da_hai');
        fill(t('publish.name'), 'Đà hai nến');
        expect(field(t('publish.slug')).value).toBe('da_hai');
        fill(t('publish.description'), 'Mô tả\ndòng hai');
        fireEvent.change(field(t('publish.category')), { target: { value: 'TREND' } });
        fill(t('publish.notes'), 'Bản đầu');
        submit();
        await settle();
        expect(api.publishNew.mock.calls).toEqual([
            [
                {
                    slug: 'da_hai',
                    name: 'Đà hai nến',
                    description: 'Mô tả\ndòng hai',
                    category: 'TREND',
                    version: '1.0.0',
                    notes: 'Bản đầu',
                    source: 'plot(close)',
                    derivedFromVersionId: null,
                    visibility: 'OPEN',
                },
            ],
        ]);
        expect(onPublished).toHaveBeenCalledWith(
            { indicatorId: 9, versionId: 30, slug: 'duong_cua_toi', version: '1.0.0' },
            'Đà hai nến',
            expect.objectContaining({ source: 'plot(close)' }),
        );
        const link = screen.getByRole<HTMLAnchorElement>('link', { name: t('library.page') });
        expect(link.getAttribute('href')).toBe('/indicator/duong_cua_toi');
    });

    it('a fork names its origin and sends it', async () => {
        const derivedFrom = {
            versionId: 7,
            slug: 'rsi_plus',
            version: '1.2.0',
            name: 'RSI Plus',
            author: 'an',
        };
        api.publishNew.mockResolvedValue(refuse('SOURCE_ALREADY_PUBLISHED', 409));
        open({}, { derivedFrom });
        await settle();
        const origin = { name: 'RSI Plus', version: '1.2.0', author: 'an' };
        expect(screen.getByText(t('editor.basedOn', origin))).toBeTruthy();
        submit();
        await settle();
        expect(api.publishNew.mock.calls[0]![0]).toMatchObject({ derivedFromVersionId: 7 });
    });

    it('checks the fields before asking the server', async () => {
        open();
        await settle();
        const refusals = [
            [t('publish.slug'), 'AB', 'SLUG_INVALID'],
            [t('publish.slug'), 'merix_x', 'SLUG_RESERVED'],
            [t('publish.version'), '1.0', 'VERSION_INVALID'],
            [t('publish.name'), ' ', 'TEXT_INVALID'],
            [t('publish.notes'), 'a\u202eb', 'TEXT_INVALID'],
        ] as const;
        for (const [name, value, code] of refusals) {
            const before = field(name).value;
            fill(name, value);
            submit();
            expect(screen.getByRole('alert').textContent, code).toBe(t(`publish.error.${code}`));
            expect(field(name).getAttribute('aria-invalid'), code).toBe('true');
            fill(name, before);
        }
        expect(api.publishNew).not.toHaveBeenCalled();
    });
});

describe('the next version', () => {
    const published = { indicatorId: 5, slug: 'my_line' };

    it('goes to the same indicator with the next number', async () => {
        api.myIndicators.mockResolvedValue(done([own()]));
        api.publishVersion.mockResolvedValue(
            done({ indicatorId: 5, versionId: 12, slug: 'my_line', version: '1.4.3' }),
        );
        open({}, { published });
        // Chưa biết đang ở phiên bản nào thì chưa đăng được.
        expect(send().disabled).toBe(true);
        await settle();
        expect(
            screen.getByText(t('publish.nextVersion', { name: 'Đường cũ', version: '1.4.2' })),
        ).toBeTruthy();
        expect(screen.queryByLabelText(t('publish.slug'))).toBeNull();
        expect(field(t('publish.version')).value).toBe('1.4.3');
        submit();
        await settle();
        expect(api.publishVersion.mock.calls).toEqual([
            [
                5,
                {
                    version: '1.4.3',
                    notes: '',
                    source: 'plot(close)',
                    derivedFromVersionId: null,
                    visibility: 'OPEN',
                },
            ],
        ]);
    });

    it('a list that cannot be loaded offers another try', async () => {
        api.myIndicators.mockResolvedValue(refuse('NETWORK', 0));
        open({}, { published });
        await settle();
        expect(screen.getByText(t('publish.mineFailed'))).toBeTruthy();
        expect(send().disabled).toBe(true);
        api.myIndicators.mockResolvedValue(done([own()]));
        fireEvent.click(screen.getByRole('button', { name: tt('legend.retry') }));
        await settle();
        expect(send().disabled).toBe(false);
    });
});

describe('when the server refuses', () => {
    it('each server code shows its own message', async () => {
        open();
        await settle();
        const codes = Object.keys(editorVi)
            .filter((key) => key.startsWith('publish.error.'))
            .map((key) => key.slice('publish.error.'.length));
        for (const code of codes) {
            api.publishNew.mockResolvedValue(refuse(code));
            submit();
            await settle();
            const text = t(`publish.error.${code}` as 'publish.error.UNKNOWN', { code });
            expect(screen.getByRole('alert').textContent, code).toBe(text);
        }
        api.publishNew.mockResolvedValue(refuse('SOMETHING_NEW'));
        submit();
        await settle();
        expect(screen.getByRole('alert').textContent).toBe(
            t('publish.error.UNKNOWN', { code: 'SOMETHING_NEW' }),
        );
        expect(onPublished).not.toHaveBeenCalled();
    });

    it('SOURCE_ALREADY_PUBLISHED suggests forking', async () => {
        api.publishNew.mockResolvedValue(refuse('SOURCE_ALREADY_PUBLISHED', 409));
        open();
        await settle();
        submit();
        await settle();
        expect(screen.getByRole('alert').textContent).toContain(t('library.fork'));
    });

    it('a second click while sending does nothing', async () => {
        let answer = (_: unknown) => {};
        api.publishNew.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        open();
        await settle();
        submit();
        submit();
        expect(api.publishNew).toHaveBeenCalledOnce();
        answer(refuse('NETWORK', 0));
        await settle();
        submit();
        expect(api.publishNew).toHaveBeenCalledTimes(2);
    });
});

describe('when the answer is lost', () => {
    const unknown = t('publish.error.OUTCOME_UNKNOWN');
    const first = {
        indicatorId: 9,
        slug: 'duong_cua_toi',
        name: 'Đường của tôi',
        latestVersion: '1.0.0',
        latestVersionId: 30,
    };
    const published = { indicatorId: 9, versionId: 30, slug: 'duong_cua_toi', version: '1.0.0' };
    const alertText = () => screen.getByRole('alert').textContent;
    async function attempt(answer: unknown) {
        api.publishNew.mockResolvedValueOnce(answer);
        await settle();
        submit();
        await settle();
    }

    it.each([
        ['NETWORK', 0],
        ['TIMEOUT', 504],
        ['BACKEND_UNREACHABLE', 503],
        ['BAD_GATEWAY', 502],
        ['INTERNAL', 500],
    ])('%s is not known yet, and the next try finds it published', async (code, status) => {
        open();
        await attempt(refuse(code, status));
        expect(alertText()).toBe(unknown);
        api.myIndicators.mockResolvedValue(done([own(first)]));
        await attempt(refuse('SLUG_TAKEN', 409));
        expect(onPublished).toHaveBeenCalledWith(
            published,
            'Đường của tôi',
            expect.objectContaining({ source: 'plot(close)' }),
        );
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it.each(['COMPILER_UNAVAILABLE', 'SESSION_UNKNOWN'])(
        '%s is a refusal, not a lost answer',
        async (code) => {
            open({}, { name: `Đường ${code}` });
            await attempt(refuse(code, 503));
            expect(alertText()).not.toBe(unknown);
            await attempt(refuse('SLUG_TAKEN', 409));
            expect(alertText()).toBe(t('publish.error.SLUG_TAKEN'));
        },
    );

    it('stays not known while the own list cannot be read', async () => {
        open();
        await attempt(refuse('TIMEOUT', 504));
        api.myIndicators.mockResolvedValue(refuse('NETWORK', 0));
        await attempt(refuse('SLUG_TAKEN', 409));
        expect(alertText()).toBe(unknown);
        api.myIndicators.mockResolvedValue(done([own(first)]));
        await attempt(refuse('SLUG_TAKEN', 409));
        expect(onPublished).toHaveBeenCalledOnce();
    });

    it('an ID of someone else is still said to be taken', async () => {
        open();
        await attempt(refuse('TIMEOUT', 504));
        await attempt(refuse('SLUG_TAKEN', 409));
        expect(alertText()).toBe(t('publish.error.SLUG_TAKEN'));
        expect(onPublished).not.toHaveBeenCalled();
    });

    it('an indicator that was there before the try is not taken for it', async () => {
        api.myIndicators.mockResolvedValue(done([own({ ...first, slug: 'duong_co_san' })]));
        open({}, { name: 'Đường có sẵn' });
        await attempt(refuse('TIMEOUT', 504));
        await attempt(refuse('SLUG_TAKEN', 409));
        expect(alertText()).toBe(t('publish.error.SLUG_TAKEN'));
        expect(onPublished).not.toHaveBeenCalled();
    });

    const lost = {
        slug: 'my_line',
        version: '1.4.3',
        source: 'plot(close)',
        draftId: null,
    };
    const next = { published: { indicatorId: 5, slug: 'my_line' }, lost };

    it('is remembered before the answer, and forgotten when the server refuses', async () => {
        const onLost = vi.fn();
        let answer = (_: unknown) => {};
        api.publishNew.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        open({ onLost });
        await settle();
        submit();
        const { slug, latestVersion: version } = first;
        // Tải lại trang trong lúc chờ cũng là mất câu trả lời.
        expect(onLost.mock.calls).toEqual([[{ ...lost, slug, version }]]);
        answer(refuse('RATE_LIMITED', 429));
        await settle();
        expect(onLost).toHaveBeenLastCalledWith(null);
    });

    it('a next version that did arrive is not sent again under a new number', async () => {
        api.myIndicators.mockResolvedValue(
            done([own({ latestVersion: '1.4.3', latestVersionId: 12 })]),
        );
        open({}, next);
        await settle();
        expect(onPublished).toHaveBeenCalledWith(
            { indicatorId: 5, versionId: 12, slug: 'my_line', version: '1.4.3' },
            'Đường cũ',
            expect.objectContaining({ source: 'plot(close)' }),
        );
        expect(
            screen.getByText(t('publish.done', { slug: 'my_line', version: '1.4.3' })),
        ).toBeTruthy();
        expect(screen.queryByRole('button', { name: t('publish.send') })).toBeNull();
    });

    it('one that did not arrive, or was edited since, can be sent', async () => {
        api.myIndicators.mockResolvedValue(done([own()]));
        open({}, next);
        await settle();
        expect(field(t('publish.version')).value).toBe('1.4.3');
        cleanup();
        api.myIndicators.mockResolvedValue(done([own({ latestVersion: '1.4.3' })]));
        open({}, { ...next, source: 'plot(open)' });
        await settle();
        expect(field(t('publish.version')).value).toBe('1.4.4');
        expect(send().disabled).toBe(false);
    });

    it('a try of another draft says nothing about this one', async () => {
        api.myIndicators.mockResolvedValue(done([own({ latestVersion: '1.4.3' })]));
        open({}, { lost: { ...lost, draftId: 'khac' } });
        await settle();
        expect(onPublished).not.toHaveBeenCalled();
        expect(send().disabled).toBe(false);
    });

    it('nothing is sent before the own list is known', async () => {
        api.myIndicators.mockResolvedValue(refuse('NETWORK', 0));
        open();
        expect(send().disabled).toBe(true);
        await settle();
        expect(send().disabled).toBe(true);
        api.myIndicators.mockResolvedValue(done([]));
        fireEvent.click(screen.getByRole('button', { name: tt('legend.retry') }));
        await settle();
        expect(send().disabled).toBe(false);
    });

    it('what was typed since is not called published', async () => {
        const setProps = open();
        await attempt(refuse('TIMEOUT', 504));
        setProps('buffer', { source: 'plot(open)' });
        await attempt(refuse('TIMEOUT', 504));
        api.myIndicators.mockResolvedValue(done([own(first)]));
        onPublished.mockImplementation(({ indicatorId, slug }) =>
            setProps('buffer', { published: { indicatorId, slug } }),
        );
        await attempt(refuse('SLUG_TAKEN', 409));
        expect(onPublished).toHaveBeenCalledOnce();
        expect(alertText()).toBe(t('publish.error.VERSION_NOT_NEWER'));
        // Form chuyển sang phiên bản kế tiếp, chờ người dùng bấm.
        expect(field(t('publish.version')).value).toBe('1.0.1');
        expect(send().disabled).toBe(false);
    });
});

describe('my published indicators', () => {
    it('can be taken out of the library and put back', async () => {
        api.myIndicators.mockResolvedValue(
            done([own(), own({ indicatorId: 6, name: 'Bị gỡ' }, 'REMOVED')]),
        );
        api.updateIndicator.mockResolvedValueOnce(done(own({}, 'UNLISTED')));
        open();
        await settle();
        expect(screen.getByText(t('publish.removed'))).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: `${t('publish.unlist')} Đường cũ` }));
        await settle();
        expect(api.updateIndicator).toHaveBeenLastCalledWith(5, { listed: false });
        expect(screen.getByText(t('publish.unlisted'))).toBeTruthy();
        api.updateIndicator.mockResolvedValueOnce(refuse('NETWORK', 0));
        fireEvent.click(screen.getByRole('button', { name: `${t('publish.relist')} Đường cũ` }));
        await settle();
        expect(api.updateIndicator).toHaveBeenLastCalledWith(5, { listed: true });
        expect(screen.getByRole('alert').textContent).toBe(t('publish.error.NETWORK'));
    });
});
