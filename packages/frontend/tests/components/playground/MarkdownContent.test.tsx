import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import MarkdownContent from '../../../src/components/playground/MarkdownContent';

describe('MarkdownContent class sanitization (072)', () => {
  it('strips class attributes from anchors, divs, and non-highlighting spans', async () => {
    const md = [
      '<a class="fixed inset-0 z-[1000]" href="https://evil.test" target="_blank">click</a>',
      '<div class="fixed inset-0 bg-black">overlay</div>',
      '<span class="fixed inset-0 hljs-keyword">mixed</span>',
      '<span class="fixed inset-0">plain</span>',
    ].join('\n\n');

    const { container } = render(<MarkdownContent text={md} />);

    await waitFor(() => {
      expect(container.querySelector('a')).not.toBeNull();
    });

    const link = container.querySelector('a')!;
    expect(link.hasAttribute('class')).toBe(false);
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');

    const innerDiv = Array.from(container.querySelectorAll('div')).find(
      (el) => el.textContent === 'overlay',
    );
    expect(innerDiv).toBeDefined();
    expect(innerDiv!.hasAttribute('class')).toBe(false);

    const spans = Array.from(container.querySelectorAll('span'));
    const mixed = spans.find((el) => el.textContent === 'mixed');
    const plain = spans.find((el) => el.textContent === 'plain');
    expect(mixed?.getAttribute('class')).toBe('hljs-keyword');
    expect(plain?.hasAttribute('class')).toBe(false);
  });

  it('preserves hljs and language-* classes on fenced code blocks', async () => {
    const md = '```ts\nconst answer = 42;\n```';

    const { container } = render(<MarkdownContent text={md} />);

    await waitFor(() => {
      expect(container.querySelector('pre > code')).not.toBeNull();
    });

    const code = container.querySelector('pre > code')!;
    expect(code.getAttribute('class')).toBe('hljs language-ts');
    expect(code.querySelector('.hljs-keyword')).not.toBeNull();
  });
});
