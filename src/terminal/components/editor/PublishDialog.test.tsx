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
        // Backend của kế hoạch 3a từ chối trường lạ: chưa gửi mức chia sẻ.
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
                },
            ],
        ]);
        expect(onPublished).toHaveBeenCalledWith(
            { indicatorId: 9, versionId: 30, slug: 'duong_cua_toi', version: '1.0.0' },
            'Đà hai nến',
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
            [5, { version: '1.4.3', notes: '', source: 'plot(close)', derivedFromVersionId: null }],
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

    it('a try whose answer was lost is recognised as published', async () => {
        api.publishNew.mockResolvedValueOnce(refuse('NETWORK', 0));
        api.publishNew.mockResolvedValueOnce(refuse('SLUG_TAKEN', 409));
        open();
        await settle();
        submit();
        await settle();
        const card = { indicatorId: 9, slug: 'duong_cua_toi', latestVersion: '1.0.0' };
        api.myIndicators.mockResolvedValue(done([own({ ...card, latestVersionId: 30 })]));
        submit();
        await settle();
        expect(onPublished).toHaveBeenCalledWith(
            { indicatorId: 9, versionId: 30, slug: 'duong_cua_toi', version: '1.0.0' },
            'Đường của tôi',
        );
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
