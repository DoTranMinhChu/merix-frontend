/** Không trùng giữa các ô, các tab và các lần nạp. */
import { uuid } from '../ids';

export const drawingId = (): string => 'd-' + uuid();
export const groupId = (): string => 'g-' + uuid();
