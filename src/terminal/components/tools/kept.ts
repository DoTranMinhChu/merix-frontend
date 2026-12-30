import { createSignal, onCleanup, type Signal } from 'solid-js';
import { signedInUserId } from '../../../account/boot';

let owner: number | null = null;
const kept = new Map<string, unknown>();

/**
 * Như `createSignal`, nhưng bảng gỡ rồi mở lại thì còn giá trị cũ: trên điện thoại, mở một mã là đóng
 * bảng. Chỉ nhớ trong trang, và người khác đăng nhập thì quên hết.
 */
export function createKept<T>(key: string, initial: T): Signal<T> {
    if (owner !== signedInUserId()) kept.clear();
    owner = signedInUserId();
    const signal = createSignal<T>(kept.has(key) ? (kept.get(key) as T) : initial);
    onCleanup(() => kept.set(key, signal[0]()));
    return signal;
}
