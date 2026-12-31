import type { AppUser } from '@core/api/admin-types';

/** Backend cũng từ chối tự đổi vai trò và tự khoá. */
export function userActions(user: AppUser, selfId: number | null) {
    const other = user.appUserId !== selfId;
    return {
        canChangeRole: other,
        canLock: other,
        /** Backend không cho biết ai đã khoá; gửi lại khi quản trị viên đã khoá thì không đổi gì. */
        canTakeOver: other && !user.isActive,
        lockLabel: user.isActive ? ('lock' as const) : ('unlock' as const),
    };
}
