import { expect, it } from 'vitest';
import { handedProblem, noteTyped } from './handover';

const held = (source: string) => ({ target: { source }, hidden: false });

it('a handed formula runs only while the editor and the host both hold it', () => {
    expect(handedProblem('a')).toBe('edited');
    noteTyped('a', false);
    expect([handedProblem('a'), handedProblem('a', held('a'))]).toEqual([null, null]);
    noteTyped('b', false);
    expect(handedProblem('a', held('a'))).toBe('edited');
    noteTyped('b', true);
    expect(handedProblem('a', held('a'))).toBe('broken');
    // Vừa gõ lại như cũ: host còn giữ bản kia tới lần kiểm kế tiếp.
    noteTyped('a', false);
    expect(handedProblem('a', held('b'))).toBe('edited');
    // Không từ trình soạn thì không liên quan.
    noteTyped('b', true);
    expect(handedProblem(undefined, held('b'))).toBeNull();
});
