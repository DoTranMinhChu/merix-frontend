import { describe, expect, it } from 'vitest';
import { DRAWING_KINDS } from '@merix/chart';
import { vi } from '../i18n';
import { TOOL_PATHS } from '../components/drawing/toolIcons';
import { TOOL_GROUPS, toolEntry } from './groups';

describe('TOOL_GROUPS', () => {
    const tools = TOOL_GROUPS.flatMap((g) => g.tools);

    it('covers exactly the 64 kinds the engine draws, each once', () => {
        expect(TOOL_GROUPS).toHaveLength(7);
        expect(tools).toHaveLength(64);
        expect(new Set(tools.map((t) => t.kind)).size).toBe(tools.length);
        expect(new Set(tools.map((t) => t.kind))).toEqual(new Set(DRAWING_KINDS));
    });

    it('every group and tool has a catalog key and an icon', () => {
        for (const group of TOOL_GROUPS) expect(vi[group.key], group.id).toBeTypeOf('string');
        for (const tool of tools) {
            expect(vi[tool.key], tool.kind).toBeTypeOf('string');
            expect(TOOL_PATHS[tool.icon], tool.kind).toBeTypeOf('function');
        }
    });

    it('toolEntry finds the group of a tool', () => {
        expect(toolEntry('ray')?.group.id).toBe('lines');
        expect(toolEntry('forecast')?.group.id).toBe('measure');
    });
});
