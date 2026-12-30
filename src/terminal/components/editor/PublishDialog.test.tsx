// @vitest-environment happy-dom
import { createStore } from 'solid-js/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { formatDateTime } from '@core/i18n/format';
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
    ownSource: vi.fn(),
    versionsOf: vi.fn(),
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
        signals: [],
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
const onOpen = vi.fn();
const onClose = vi.fn();
function open(patch: Partial<PublishDialogProps> = {}, buffer: Partial<EditorBuffer> = {}) {
    const [props, setProps] = createStore<PublishDialogProps>({
        locale: 'vi',
        buffer: { ...newBuffer(), name: 'Đường của tôi', source: 'plot(close)', ...buffer },
        blocked: null,
        exposed: { inputs: [], plots: [], imports: [], signals: [] },
        onPublished,
        onOpen,
        onLost: (lost) => setProps({ buffer: { ...props.buffer, lost } }),
        onLevel: (level) => setProps({ buffer: { ...props.buffer, level } }),
        onClose,
        ...patch,
    });
    render(() => <PublishDialog {...props} />);
    return setProps;
}
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const fill = (name: string, value: string) => fireEvent.input(field(name), { target: { value } });
const send = () => screen.getByRole<HTMLButtonElement>('button', { name: t('publish.send') });
const level = (name: 'open' | 'hidden') =>
    screen.getByRole<HTMLInputElement>('radio', {
        name: name === 'open' ? t('library.open') : tt('indicator.user.hidden'),
    });
const picked = () =>
    (['open', 'hidden'] as const).filter((name) => level(name).checked).join() || null;
const press = () => fireEvent.submit(document.querySelector('form')!);
/** Chưa chọn mức thì chọn mở: chỉ các test về mức chia sẻ mới nói tới nó. */
const submit = () => {
    if (picked() === null) fireEvent.click(level('open'));
    press();
};
/** Hơn 40 token. */
const LONG = 'plot(' + Array.from({ length: 30 }, () => 'close').join(' + ') + ')';

beforeEach(() => {
    for (const each of [...Object.values(api), onPublished, onOpen, onClose]) each.mockReset();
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
        expect(screen.getByText(t('publish.fixFirst'))).toBeTruthy();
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

    it('a blocked site is shown at the field that mentions it', async () => {
        open();
        await settle();
        const fields = [
            ['NAME_LINK_BLOCKED', t('publish.name')],
            ['DESCRIPTION_LINK_BLOCKED', t('publish.description')],
            ['NOTES_LINK_BLOCKED', t('publish.notes')],
        ] as const;
        for (const [code, name] of fields) {
            api.publishNew.mockResolvedValue(refuse(code, 400));
            submit();
            await settle();
            expect(screen.getByRole('alert').textContent, code).toBe(t(`publish.error.${code}`));
            const wrong = fields.filter(
                ([, each]) => field(each).getAttribute('aria-invalid') === 'true',
            );
            expect(wrong, code).toEqual([[code, name]]);
        }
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
        visibility: 'OPEN' as const,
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

    it('the level that was sent is remembered, and is where the form starts again', async () => {
        const onLost = vi.fn();
        api.publishNew.mockResolvedValue(refuse('TIMEOUT', 504));
        open({ onLost });
        await settle();
        fireEvent.click(level('hidden'));
        press();
        await settle();
        const sent = onLost.mock.lastCall![0];
        expect(sent).toMatchObject({ slug: first.slug, visibility: 'PROTECTED' });
        cleanup();
        // Gửi lại dưới mức khác thì nhớ mức ấy, nhưng vẫn là mã của lần đầu.
        open({ onLost }, { source: 'plot(open)', lost: sent });
        await settle();
        expect(picked()).toBe('hidden');
        fireEvent.click(level('open'));
        press();
        await settle();
        expect(onLost).toHaveBeenLastCalledWith({ ...sent, visibility: 'OPEN' });
        cleanup();
        // Lần thử của một nháp khác không nói gì về bản này.
        open({ onLost }, { lost: { ...sent, draftId: 'khac' } });
        await settle();
        expect(picked()).toBeNull();
    });

    it('one that arrived as open is not called published as hidden', async () => {
        open();
        await attempt(refuse('TIMEOUT', 504));
        fireEvent.click(level('hidden'));
        api.myIndicators.mockResolvedValue(done([own(first)]));
        await attempt(refuse('SLUG_TAKEN', 409));
        expect(onPublished).toHaveBeenCalledOnce();
        expect(alertText()).toBe(t('publish.error.VERSION_NOT_NEWER'));
        expect(picked()).toBe('hidden');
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

describe('who can read the formula', () => {
    const published = { indicatorId: 5, slug: 'my_line' };
    const hidden = { visibility: 'PROTECTED' as const };
    const note = (
        key: 'publish.disclosureProtected' | 'publish.disclosureSignals' | 'publish.shortFormula',
    ) => screen.queryByText(t(key));

    it('a new indicator must pick a level', async () => {
        api.publishNew.mockResolvedValue(refuse('RATE_LIMITED', 429));
        open({}, { source: LONG });
        await settle();
        expect(picked()).toBeNull();
        press();
        expect(api.publishNew).not.toHaveBeenCalled();
        expect(screen.getByRole('alert').textContent).toBe(t('publish.error.VISIBILITY_INVALID'));
        expect(document.activeElement).toBe(level('open'));
        fireEvent.click(level('hidden'));
        press();
        await settle();
        expect(api.publishNew.mock.calls[0]![0]).toMatchObject(hidden);
    });

    it('the next version starts from the last level', async () => {
        for (const [visibility, expected] of [
            ['OPEN', 'open'],
            ['PROTECTED', 'hidden'],
        ] as const) {
            api.myIndicators.mockResolvedValue(done([own({ visibility })]));
            api.publishVersion.mockResolvedValue(refuse('RATE_LIMITED', 429));
            open({}, { published });
            await settle();
            expect(picked()).toBe(expected);
            press();
            await settle();
            expect(api.publishVersion.mock.lastCall![1]).toMatchObject({ visibility });
            cleanup();
        }
    });

    it('a fork cannot be hidden and says why', async () => {
        const derivedFrom = { versionId: 7, slug: 'a', version: '1.0.0', name: 'A', author: 'an' };
        open({}, { derivedFrom });
        await settle();
        expect(level('hidden').disabled).toBe(true);
        expect(picked()).toBe('open');
        expect(screen.getByText(t('publish.levelFork'))).toBeTruthy();
        cleanup();
        // Bài của mình vốn là bản sửa: máy chủ nhớ, dù bản đang soạn không còn ghi.
        api.myIndicators.mockResolvedValue(done([{ ...own(), derivedFromVersionId: 7 }]));
        open({}, { published });
        await settle();
        expect(level('hidden').disabled).toBe(true);
        expect(screen.getByText(t('publish.levelFork'))).toBeTruthy();
    });

    it('a formula that extends an open one cannot be hidden, nor opened without asking', async () => {
        const source = 'indicator("A")\nextend rsi_plus@1.0.0 as r\nplot(close)';
        open({}, { source });
        await settle();
        expect(level('hidden').disabled).toBe(true);
        expect(screen.getByText(t('publish.error.FORK_MUST_STAY_OPEN'))).toBeTruthy();
        cleanup();
        // Bản trước ẩn: mở công thức ra là việc phải tự chọn.
        api.myIndicators.mockResolvedValue(done([own(hidden)]));
        open({}, { source, published });
        await settle();
        expect(picked()).toBeNull();
        press();
        expect(api.publishVersion).not.toHaveBeenCalled();
        cleanup();
        open({}, { source: 'indicator("A") // extend\nplot(close)' });
        await settle();
        expect(level('hidden').disabled).toBe(false);
    });

    it('hiding lists what others will still see', async () => {
        const setProps = open({
            exposed: {
                inputs: ['Độ dài (length)', 'k'],
                plots: ['Đường trên'],
                imports: ['rsi_plus@1.0.0'],
                signals: [],
            },
        });
        await settle();
        fireEvent.click(level('open'));
        expect(note('publish.disclosureProtected')).toBeNull();
        expect(screen.queryByText(/Đường trên/)).toBeNull();
        fireEvent.click(level('hidden'));
        expect(note('publish.disclosureProtected')).toBeTruthy();
        for (const text of [
            `${t('editor.params')}: Độ dài (length), k`,
            `${t('publish.exposedPlots')}: Đường trên`,
            `${t('publish.exposedImports')}: rsi_plus@1.0.0`,
        ])
            expect(screen.getByText(text)).toBeTruthy();
        setProps('exposed', { inputs: [], plots: [], imports: [], signals: [] });
        expect(screen.queryByText(new RegExp(`^${t('editor.params')}:`))).toBeNull();
    });

    it('hiding says that lines behind an `if` may be missing from the list', async () => {
        const text = t('publish.exposedHidden');
        expect(text).toBe(
            'Đường nào chỉ hiện khi đổi tham số thì không được kể ở đây, nhưng người khác vẫn thấy tên của nó.',
        );
        const setProps = open({}, { source: 'if show {\nplot(close, title = "Riêng")\n}' });
        await settle();
        expect(screen.queryByText(text)).toBeNull();
        fireEvent.click(level('hidden'));
        expect(screen.getByText(text)).toBeTruthy();
        setProps('buffer', { source: '// if\nplot(close)' });
        expect(screen.queryByText(text)).toBeNull();
    });

    it('hiding a strategy says that others learn its sessions', async () => {
        const told = t('publish.disclosureSignals');
        expect(told).toBe(
            'Người khác lọc mã, thử chiến lược và đặt cảnh báo được bằng chỉ báo này, nên họ biết nó mua, bán hay thoả điều kiện ở phiên nào.',
        );
        const none = { inputs: [], plots: [], imports: [] };
        const setProps = open({ exposed: { ...none, signals: ['BUY', 'SELL'] } });
        await settle();
        fireEvent.click(level('open'));
        expect(note('publish.disclosureSignals')).toBeNull();
        fireEvent.click(level('hidden'));
        expect(note('publish.disclosureSignals')).toBeTruthy();
        setProps('exposed', { ...none, signals: ['FILTER'] });
        expect(note('publish.disclosureSignals')).toBeTruthy();
        // Chỉ có cột: cột đã nằm trong danh sách "vẫn thấy", và không có phiên nào để lộ.
        for (const signals of [['COLUMN'], []] as const) {
            setProps('exposed', { ...none, signals });
            expect(note('publish.disclosureSignals')).toBeNull();
        }
    });

    it('an open earlier version is named', async () => {
        const text = t('publish.staysOpen', { version: '1.4.2' });
        api.myIndicators.mockResolvedValue(done([own()]));
        open({}, { published });
        await settle();
        expect(screen.queryByText(text)).toBeNull();
        fireEvent.click(level('hidden'));
        expect(screen.getByText(text)).toBeTruthy();
        cleanup();
        api.myIndicators.mockResolvedValue(done([own(hidden)]));
        open({}, { published });
        await settle();
        expect(screen.queryByText(text)).toBeNull();
    });

    it('a short hidden formula warns but publishes', async () => {
        api.publishNew.mockResolvedValue(refuse('RATE_LIMITED', 429));
        const setProps = open();
        await settle();
        fireEvent.click(level('open'));
        expect(note('publish.shortFormula')).toBeNull();
        fireEvent.click(level('hidden'));
        expect(note('publish.shortFormula')).toBeTruthy();
        press();
        await settle();
        expect(api.publishNew).toHaveBeenCalledOnce();
        // Máy chủ đếm cả dấu hết công thức, không đếm xuống dòng: 40 token thì thôi là ngắn.
        const tokens = (count: number) => 'plot' + ' close\n'.repeat(count - 2);
        setProps('buffer', { source: tokens(39) });
        expect(note('publish.shortFormula')).toBeTruthy();
        setProps('buffer', { source: tokens(40) });
        expect(note('publish.shortFormula')).toBeNull();
    });

    it('each new server code has its own message', async () => {
        open();
        await settle();
        const texts = new Set<string>();
        const codes = ['FORK_MUST_STAY_OPEN', 'EXTEND_PROTECTED', 'PROTECTED_CALLS'];
        for (const code of [...codes, 'VISIBILITY_INVALID', 'PROTECTED_ARGUMENT']) {
            api.publishNew.mockResolvedValue(refuse(code));
            submit();
            await settle();
            const text = screen.getByRole('alert').textContent!;
            expect(text, code).not.toContain(code);
            texts.add(text);
        }
        expect(texts.size).toBe(5);
        api.publishNew.mockResolvedValue({
            ...refuse('PROTECTED_ARGUMENT'),
            position: { line: 4, column: 9 },
        });
        submit();
        await settle();
        expect(screen.getByRole('alert').textContent).toBe(
            `${t('editor.errorAt', { line: 4, column: 9 })}: ${t('publish.error.PROTECTED_ARGUMENT')}`,
        );
    });
});

describe('my published indicators', () => {
    const hidden = own({ indicatorId: 6, name: 'Đường ẩn', visibility: 'PROTECTED' });

    it('my hidden source can be opened again', async () => {
        api.myIndicators.mockResolvedValue(done([own(), hidden]));
        open();
        await settle();
        const items = screen.getAllByRole('listitem');
        expect(items[0]!.textContent).toContain(t('library.open'));
        expect(items[1]!.textContent).toContain(tt('indicator.user.hidden'));
        const load = screen.getByRole('button', { name: `${t('publish.ownSource')} Đường ẩn` });
        expect(
            screen.queryByRole('button', { name: `${t('publish.ownSource')} Đường cũ` }),
        ).toBeNull();
        api.ownSource.mockResolvedValueOnce(refuse('NETWORK', 0));
        fireEvent.click(load);
        await settle();
        expect(screen.getByRole('alert').textContent).toBe(t('publish.error.NETWORK'));
        api.ownSource.mockResolvedValueOnce(done({ source: LONG }));
        fireEvent.click(load);
        await settle();
        expect(api.ownSource).toHaveBeenLastCalledWith(11);
        expect(onOpen).toHaveBeenCalledOnce();
        expect(onOpen.mock.calls[0]![0]).toMatchObject({
            name: 'Đường ẩn',
            source: LONG,
            published: { indicatorId: 6, slug: 'my_line' },
        });
        // Đóng form rồi thì câu trả lời tới muộn không mở gì nữa.
        let answer = (_: unknown) => {};
        api.ownSource.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        fireEvent.click(load);
        cleanup();
        answer(done({ source: LONG }));
        await settle();
        expect(onOpen).toHaveBeenCalledOnce();
    });

    it('an older hidden version can be opened again, one button for each', async () => {
        api.myIndicators.mockResolvedValue(
            done([own(), hidden, own({ indicatorId: 7, name: 'Bị gỡ' }, 'REMOVED')]),
        );
        open();
        await settle();
        const older = (name: string) =>
            screen.queryByRole('button', { name: `${t('publish.older')} ${name}` });
        // Bản mới nhất đã mở thì bản cũ hơn vẫn có thể ẩn; bài đã bị gỡ thì máy chủ không kể nữa.
        expect(older('Đường cũ')).toBeTruthy();
        expect(older('Bị gỡ')).toBeNull();

        api.versionsOf.mockResolvedValueOnce(refuse('NETWORK', 0));
        fireEvent.click(older('Đường ẩn')!);
        await settle();
        expect(screen.getByRole('alert').textContent).toBe(t('publish.error.NETWORK'));

        const version = (versionId: number, version: string, visibility = 'PROTECTED') => ({
            versionId,
            version,
            visibility,
        });
        api.versionsOf.mockResolvedValueOnce(
            done([version(11, '1.4.2'), version(9, '1.3.0'), version(8, '1.2.0', 'OPEN')]),
        );
        fireEvent.click(older('Đường ẩn')!);
        await settle();
        expect(api.versionsOf).toHaveBeenLastCalledWith('my_line');
        const load = (name: string) =>
            screen.queryByRole('button', { name: `${t('publish.ownSource')} ${name}` });
        expect(load('Đường ẩn 1.4.2')).toBeNull();
        expect(load('Đường ẩn 1.2.0')).toBeNull();
        api.ownSource.mockResolvedValueOnce(done({ source: LONG }));
        fireEvent.click(load('Đường ẩn 1.3.0')!);
        await settle();
        expect(api.ownSource).toHaveBeenLastCalledWith(9);
        expect(onOpen.mock.calls[0]![0]).toMatchObject({
            name: 'Đường ẩn',
            source: LONG,
            published: { indicatorId: 6, slug: 'my_line' },
        });

        api.versionsOf.mockResolvedValueOnce(done([version(11, '1.4.2', 'OPEN')]));
        fireEvent.click(older('Đường cũ')!);
        await settle();
        expect(screen.getByText(t('publish.noOlder'))).toBeTruthy();
        expect(load('Đường ẩn 1.3.0')).toBeNull();
    });

    it('administrator reads are shown to the author', async () => {
        const reason = 'Kiểm tra khiếu nại của một tác giả khác';
        const at = '2026-12-29T03:05:00Z';
        api.myIndicators.mockResolvedValue(
            done([{ ...hidden, sourceReads: [{ version: '1.2.0', reason, at }] }]),
        );
        open();
        await settle();
        const text = t('publish.sourceRead', {
            version: '1.2.0',
            at: formatDateTime('vi', at)!,
            reason,
        });
        expect(text).toContain('10:05');
        expect(screen.getByText(text)).toBeTruthy();
    });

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
