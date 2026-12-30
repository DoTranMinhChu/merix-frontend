import { describe, expect, it } from 'vitest';
import type { AppUser } from '@core/api/admin-types';
import { userActions } from './userActions';

const user = (appUserId: number, isActive = true) => ({ appUserId, isActive }) as AppUser;

describe('userActions', () => {
    it('chính mình thì không đổi vai trò và không khoá', () => {
        expect(userActions(user(1), 1)).toMatchObject({ canChangeRole: false, canLock: false });
    });

    it('người khác đang hoạt động thì khoá được', () => {
        expect(userActions(user(2), 1)).toEqual({
            canChangeRole: true,
            canLock: true,
            canTakeOver: false,
            lockLabel: 'lock',
        });
    });

    it('người đã khoá thì mở khoá', () => {
        expect(userActions(user(2, false), 1).lockLabel).toBe('unlock');
    });
});
