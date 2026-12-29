import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_ID } from '../formula/protocol';
import { fakeUserHost, ready } from './fakeUserHost';
import {
    isDefId,
    isUserDefId,
    onUserInfo,
    setUserHost,
    setUserTracker,
    userHost,
    userInfo,
} from './user';

afterEach(() => {
    setUserHost(null);
    setUserTracker(null);
});

describe('user indicator ids', () => {
    it.each([
        'custom:3f2c1b7a-1111-4222-8333-444455556666',
        PREVIEW_ID,
        `custom:${'a'.repeat(40)}`,
        'lib:1',
        'lib:999999999999999',
    ])('accepts %s', (id) => {
        expect(isUserDefId(id)).toBe(true);
        expect(isDefId(id)).toBe(true);
    });

    it.each([
        'lib:0',
        'lib:01',
        'lib:1.5',
        'lib:-1',
        'lib:1e3',
        'lib:1000000000000000',
        'lib:',
        'custom:',
        'custom:../x',
        'custom:a b',
        'custom:a\n',
        `custom:${'a'.repeat(41)}`,
        'CUSTOM:a',
        ' lib:1',
        'sma',
        7,
        null,
        ['lib:1'],
    ])('refuses %j', (id) => {
        expect(isUserDefId(id)).toBe(false);
    });

    it('a built-in id is a definition id too, an unknown word is not', () => {
        expect(isDefId('sma')).toBe(true);
        expect(isDefId('vwap')).toBe(false);
        expect(isDefId('__proto__')).toBe(false);
    });
});

describe('user indicator info', () => {
    it('without a host info is loading', () => {
        expect(userHost()).toBeNull();
        expect(userInfo('lib:7')).toEqual({ state: 'loading', rev: 0, name: null });
    });

    it('setting a host notifies', () => {
        const heard = vi.fn();
        const off = onUserInfo(heard);
        const info = ready({ name: 'Mine' });
        const fake = fakeUserHost({ 'lib:7': info });
        setUserHost(fake.host);
        expect(heard.mock.calls).toEqual([[null]]);
        expect(userHost()).toBe(fake.host);
        expect(userInfo('lib:7')).toBe(info);

        fake.change('lib:7', ready({ rev: 2 }));
        expect(heard.mock.calls).toEqual([[null], ['lib:7']]);

        off();
        fake.change('lib:7', ready({ rev: 3 }));
        expect(heard).toHaveBeenCalledTimes(2);
    });

    it('a replaced host is no longer heard', () => {
        const old = fakeUserHost();
        setUserHost(old.host);
        setUserHost(fakeUserHost().host);
        expect(old.listeners.size).toBe(0);
    });

    it('reading info tells the tracker', () => {
        const track = vi.fn();
        setUserTracker(track);
        userInfo('lib:7');
        expect(track).toHaveBeenCalledOnce();
        setUserTracker(null);
        userInfo('lib:7');
        expect(track).toHaveBeenCalledOnce();
    });
});
