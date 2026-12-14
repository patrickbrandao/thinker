import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import OpenCodeSetup, { getOpenCodeConfig } from '../../src/components/OpenCodeSetup';

const writeText = vi.fn().mockResolvedValue(undefined);

vi.stubGlobal('navigator', {
  clipboard: { writeText },
});

describe('OpenCodeSetup', () => {
  beforeEach(() => {
    writeText.mockClear();
  });

  it('offers the detailed config only when the model details are loaded', () => {
    const base = { apiKey: null, keyPrefix: 'thk_live', baseUrl: 'http://localhost:38240/v1' };
    const simple = render(<OpenCodeSetup {...base} />);
    expect(simple.container.querySelector('[role="tablist"]')).toBeNull();
    simple.unmount();

    const { container } = render(
      <OpenCodeSetup {...base} modelDetails={[{ id: 'auto', efforts: ['low', 'high'] }]} />,
    );
    expect(container.textContent).toContain('aisdk:@ai-sdk/openai-compatible');
    expect(container.textContent).not.toContain('"effort"');
    fireEvent.click(screen.getByRole('tab', { name: 'Detailed' }));
    expect(container.textContent).toContain('"effort"');
    expect(container.textContent).toContain('thinker/auto#high');
    expect(container.textContent).toContain('Copy this again');
  });

  it('renders a paste-ready opencode.json block with a placeholder when the full key is unavailable', async () => {
    const { container } = render(
      <OpenCodeSetup apiKey={null} keyPrefix="thk_live" baseUrl="http://localhost:38240/v1" />,
    );

    expect(container.textContent).toContain('~/.config/opencode/opencode.json');
    expect(container.textContent).not.toContain('project root');
    expect(container.textContent).toContain('"baseURL": "http://localhost:38240/v1"');
    expect(container.textContent).toContain('"apiKey": "thk_YOUR_KEY"');
    expect(container.textContent).not.toContain('"apiKey": "thk_live..."');
    expect(container.textContent).toContain('"model": "thinker/auto"');
    expect(screen.queryByLabelText('Reveal API key')).toBeNull();

    const copyConfig = container.querySelector(
      '.setup-cli-block__actions [aria-label="Copy to clipboard"]',
    );
    expect(copyConfig).not.toBeNull();
    fireEvent.click(copyConfig!);
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"apiKey": "thk_YOUR_KEY"'));
    });
    expect(writeText).not.toHaveBeenCalledWith(expect.stringContaining('thk_live...'));
  });

  it('reveals and hides the full API key without changing the copy payload', async () => {
    const { container } = render(
      <OpenCodeSetup
        apiKey="thk_secret"
        keyPrefix="thk_live"
        baseUrl="http://localhost:38240/v1"
      />,
    );

    expect(container.textContent).toContain('"apiKey": "thk_live..."');
    expect(container.textContent).not.toContain('thk_secret');

    fireEvent.click(screen.getByLabelText('Reveal API key'));
    expect(container.textContent).toContain('"apiKey": "thk_secret"');

    fireEvent.click(screen.getByLabelText('Hide API key'));
    expect(container.textContent).toContain('"apiKey": "thk_live..."');

    const copyFullConfig = container.querySelector(
      '.setup-cli-block__actions [aria-label="Copy to clipboard"]',
    );
    expect(copyFullConfig).not.toBeNull();
    fireEvent.click(copyFullConfig!);
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"apiKey": "thk_secret"'));
    });
  });
});

describe('getOpenCodeConfig', () => {
  it('writes the OpenCode 2 format with auto and the virtual models', () => {
    const config = JSON.parse(
      getOpenCodeConfig('http://localhost:38240/v1', 'thk_YOUR_KEY', ['fast', 'auto', 'premium']),
    );
    expect(config.provider).toBeUndefined();
    expect(config.model).toBe('thinker/auto');
    expect(config.providers.thinker).toEqual({
      package: 'aisdk:@ai-sdk/openai-compatible',
      name: 'Thinker',
      settings: { baseURL: 'http://localhost:38240/v1', apiKey: 'thk_YOUR_KEY' },
      models: {
        auto: { name: 'Thinker Auto' },
        fast: { name: 'Thinker fast' },
        premium: { name: 'Thinker premium' },
      },
    });
  });
  it('declares limits, modalities and effort levels in the detailed config', () => {
    const config = JSON.parse(
      getOpenCodeConfig(
        'http://localhost:38240/v1',
        'thk_YOUR_KEY',
        ['fast', 'plain', 'cold'],
        [
          {
            id: 'auto',
            contextWindow: 200000,
            maxOutputTokens: 64000,
            efforts: ['low', 'medium', 'high'],
            imageInput: true,
            tools: true,
          },
          { id: 'plain', contextWindow: 32000, efforts: [], imageInput: false },
          { id: 'fast', efforts: ['none', 'max'] },
        ],
      ),
    );
    const provider = config.providers.thinker;
    expect(provider.package).toBe('aisdk:@ai-sdk/openai-compatible');
    expect(Object.keys(provider.models)).toEqual(['auto', 'fast', 'plain', 'cold']);
    expect(provider.models.auto).toEqual({
      name: 'Thinker Auto',
      limit: { context: 200000, output: 64000 },
      capabilities: {
        tools: true,
        input: ['text', 'image'],
        output: ['text'],
        reasoning: { supported: true, effort: ['low', 'medium', 'high'] },
      },
    });
    expect(provider.models.plain).toEqual({
      name: 'Thinker plain',
      limit: { context: 32000 },
      capabilities: { input: ['text'], output: ['text'], reasoning: { supported: false } },
    });
    expect(provider.models.fast.capabilities).toEqual({
      reasoning: { supported: true, effort: ['none', 'max'] },
    });
    // Nothing known about the model: only its name, OpenCode's defaults apply.
    expect(provider.models.cold).toEqual({ name: 'Thinker cold' });
  });
});
