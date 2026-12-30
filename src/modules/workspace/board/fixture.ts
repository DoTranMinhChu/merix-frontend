/** Chỉ dùng trong test: bảng giá của phiên 30/12/2026, rút còn một mã và hai ngành. */
import type { BoardItem, MarketBoard } from '@core/api/marketBoard';
import saved from './fixture.json';

const board = saved as MarketBoard;

export const marketBoard = (over: Partial<MarketBoard> = {}): MarketBoard => ({
    ...board,
    ...over,
});
export const boardItem = (over: Partial<BoardItem> = {}): BoardItem => ({
    ...board.items[0]!,
    ...over,
});
