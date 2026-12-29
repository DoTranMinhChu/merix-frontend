import type { AppUser } from '@core/api/admin-types';

/** Admin không tự đổi vai trò hay khoá chính mình; backend cũng từ chối. */
export function userActions(user: AppUser, selfId: number | null) {
    const other = user.appUserId !== selfId;
    return {
        canChangeRole: other,
        canLock: other,
        lockLabel: user.isActive ? ('lock' as const) : ('unlock' as const),
    };
}
