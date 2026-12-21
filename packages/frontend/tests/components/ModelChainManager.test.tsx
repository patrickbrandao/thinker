import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import ModelChainManager from '../../src/components/ModelChainManager';
import type { AvailableModel, ModelRoute, RoutingProvider } from '../../src/services/api';

const models: AvailableModel[] = [
  {
    model_name: 'gpt-4o',
    provider: 'OpenAI',
    input_price_per_token: 0.000002,
    output_price_per_token: 0.00001,
    context_window: 128000,
    capability_reasoning: false,
    capability_code: false,
    quality_score: 3,
    display_name: 'GPT-4o',
  },
  {
    model_name: 'claude-sonnet',
    provider: 'Anthropic',
    input_price_per_token: 0.000003,
    output_price_per_token: 0.000015,
    context_window: 200000,
    capability_reasoning: false,
    capability_code: false,
    quality_score: 4,
    display_name: 'Claude Sonnet',
  },
  {
    model_name: 'gemini-pro',
    provider: 'Google',
    input_price_per_token: 0.000001,
    output_price_per_token: 0.000005,
    context_window: 200000,
    capability_reasoning: false,
    capability_code: false,
    quality_score: 4,
    display_name: 'Gemini Pro',
  },
];

const providers: RoutingProvider[] = [
  {
    id: 'p1',
    provider: 'openai',
    auth_type: 'api_key',
    is_active: true,
    has_api_key: true,
    label: 'Default',
    priority: 0,
    connected_at: '',
  },
  {
    id: 'p2',
    provider: 'anthropic',
    auth_type: 'api_key',
    is_active: true,
    has_api_key: true,
    label: 'Default',
    priority: 0,
    connected_at: '',
  },
  {
    id: 'p3',
    provider: 'google',
    auth_type: 'api_key',
    is_active: true,
    has_api_key: true,
    label: 'Default',
    priority: 0,
    connected_at: '',
  },
];

const primaryOld: ModelRoute = { provider: 'openai', authType: 'api_key', model: 'gpt-4o' };
const fallbackA: ModelRoute = { provider: 'anthropic', authType: 'api_key', model: 'claude-sonnet' };
const fallbackB: ModelRoute = { provider: 'google', authType: 'api_key', model: 'gemini-pro' };

describe('ModelChainManager', () => {
  it('syncs back to the latest server-confirmed chain when step 2 fails after step 1 updated props', async () => {
    function Harness() {
      const [serverRoutes, setServerRoutes] = useState<ModelRoute[]>([
        primaryOld,
        fallbackA,
        fallbackB,
      ]);
      const onSave = vi.fn(async (next: ModelRoute[]) => {
        // Step 1 (override primary) persists the new primary on the server and drops
        // any matching fallback, then step 2 (setFallbacks) fails so the old remaining
        // fallback stays active on the server.
        setServerRoutes([next[0]!, fallbackB]);
        await new Promise((r) => setTimeout(r, 10));
        throw new Error('fallbacks failed');
      });

      return (
        <ModelChainManager
          agentName="demo"
          chainId="tier-1"
          chainName="auto"
          routes={serverRoutes}
          models={models}
          customProviders={[]}
          connectedProviders={providers}
          onSave={onSave}
          onClose={vi.fn()}
        />
      );
    }

    render(<Harness />);

    // Move Claude Sonnet (index 1) up to become primary (index 0).
    const moveUpButtons = screen.getAllByRole('button', { name: /Move up/i });
    fireEvent.click(moveUpButtons[1]!);

    await waitFor(() => {
      const flowItems = Array.from(document.querySelectorAll('[data-flow-item="true"]')).map((el) =>
        el.textContent?.trim(),
      );
      expect(flowItems).toHaveLength(2);
      expect(flowItems[0]).toContain('Claude Sonnet');
      expect(flowItems[1]).toContain('Gemini Pro');
    });
  });
});
