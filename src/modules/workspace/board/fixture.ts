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
