// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { ToolIcon, type ToolIconName } from './drawing/toolIcons';
import { Icon, type IconName } from './icons';

afterEach(cleanup);

/** Hình vẽ hiện có: `d` của mọi `path`, cộng các hình tròn. */
const shape = (root: Element) =>
    [...root.querySelectorAll('path, circle')]
        .map((el) => el.getAttribute('d') ?? `circle ${el.getAttribute('r')}`)
        .join('|');

// `IconFrame` giữ hình khi tên không đổi; đổi tên thì phải vẽ hình mới.
describe('IconFrame', () => {
    it('Icon redraws when its name changes and keeps its nodes when it does not', () => {
        const [name, setName] = createSignal<IconName>('eye');
        const { container } = render(() => <Icon name={name()} />);
        const eye = shape(container);
        const first = container.querySelector('path');
        setName('eye');
        expect(container.querySelector('path')).toBe(first);
        setName('eyeOff');
        expect(shape(container)).not.toBe(eye);
        setName('lock');
        const lock = shape(container);
        setName('unlock');
        expect(shape(container)).not.toBe(lock);
    });

    it('ToolIcon redraws when its name changes', () => {
        const [name, setName] = createSignal<ToolIconName>('trendline');
        const { container } = render(() => <ToolIcon name={name()} />);
        const before = shape(container);
        setName('fib');
        expect(shape(container)).not.toBe(before);
    });
});
