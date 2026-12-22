/** Mã hình (`d-<uuid>`) và mã nhóm (`g-<uuid>`) không trùng giữa các ô, các tab và các lần nạp. */
import { uuid } from '../ids';

export const drawingId = (): string => 'd-' + uuid();
export const groupId = (): string => 'g-' + uuid();
