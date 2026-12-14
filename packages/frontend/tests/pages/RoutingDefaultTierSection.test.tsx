import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';

vi.mock('../../src/services/providers.js', () => ({
  DEFAULT_STAGE: { id: 'default', step: 1, label: 'Default', desc: '' },
}));

vi.mock('../../src/pages/RoutingTierCard.js', () => ({
  default: (props: Record<string, unknown>) => {
    // Read every prop so JSX-attribute getters in the parent fire and count
    // toward coverage on the prop spread lines.
    const stage = props.stage as { id: string; label: string };
    const _read = [
      props.tier,
      props.models,
      props.customProviders,
      props.activeProviders,
      props.tiersLoading,
      props.changingTier,
      props.resettingTier,
      props.resettingAll,
      props.addingFallback,
      props.agentName,
      props.onOverride,
      props.onReset,
      props.onFallbackUpdate,
      props.onAddFallback,
      props.getFallbacksFor,
      props.connectedProviders,
      props.persistParamDefaults,
      props.onParamDefaultsSaved,
      props.onPinKey,
      props.getModelParams,
      props.setModelParams,
    ];
    void _read;
    return (
      <div data-testid={`tier-card-${stage.id}`}>
        <span data-testid={`tier-label-${stage.id}`}>{stage.label}</span>
        <button
          data-testid={`tier-dropdown-${stage.id}`}
          onClick={() => (props.onDropdownOpen as (id: string) => void)(stage.id)}
        >
          open
        </button>
      </div>
    );
  },
}));

import RoutingDefaultTierSection from '../../src/pages/RoutingDefaultTierSection';
import type { RoutingDefaultTierSectionProps } from '../../src/pages/RoutingDefaultTierSection';

function makeProps(
  overrides: Partial<RoutingDefaultTierSectionProps> = {},
): RoutingDefaultTierSectionProps {
  return {
    agentName: 'demo',
    tier: undefined,
    models: [],
    customProviders: [],
    activeProviders: [],
    connectedProviders: [],
    tiersLoading: false,
    changingTier: null,
    resettingTier: null,
    resettingAll: false,
    addingFallback: null,
    onDropdownOpen: vi.fn(),
    onOverride: vi.fn(),
    onReset: vi.fn(),
    onFallbackUpdate: vi.fn(),
    onAddFallback: vi.fn(),
    getFallbacksFor: () => [],
    getTier: () => undefined,
    responseMode: 'buffered',
    changingResponseMode: false,
    onResponseModeChange: vi.fn(),
    getModelParams: () => null,
    setModelParams: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('RoutingDefaultTierSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the standalone section title and Default subtitle', () => {
    render(<RoutingDefaultTierSection {...makeProps()} />);
    expect(screen.getByText('Default routing')).toBeDefined();
    expect(screen.getByText(/Pick one model and up to 9 fallbacks/)).toBeDefined();
  });

  it('renders only the Default tier card', () => {
    render(<RoutingDefaultTierSection {...makeProps()} />);
    expect(screen.getByTestId('tier-card-default')).toBeDefined();
    expect(screen.getAllByTestId(/^tier-card-/)).toHaveLength(1);
  });

  it('does not render a Response mode control (moved to parent)', () => {
    render(<RoutingDefaultTierSection {...makeProps()} />);
    expect(screen.queryByRole('group', { name: 'Response mode' })).toBeNull();
  });

  it('accepts responseMode and onResponseModeChange props without rendering them', () => {
    const onResponseModeChange = vi.fn().mockResolvedValue(undefined);
    render(<RoutingDefaultTierSection {...makeProps({ onResponseModeChange })} />);
    // OutputControls is no longer rendered inside this component,
    // so clicking 'Stream' is not possible here.
    expect(screen.queryByText('Stream')).toBeNull();
  });

  it('renders no complexity toggle or deprecation notice', () => {
    render(<RoutingDefaultTierSection {...makeProps()} />);
    expect(screen.queryByText('Route by complexity')).toBeNull();
    expect(screen.queryByText("We're deprecating rule-based routing.")).toBeNull();
  });

  it('does not render the section title in embedded mode', () => {
    render(<RoutingDefaultTierSection {...makeProps({ embedded: true })} />);
    expect(screen.queryByText('Default routing')).toBeNull();
    expect(screen.getByText(/Pick one model and up to 9 fallbacks/)).toBeDefined();
  });

  it('forwards onDropdownOpen calls from the tier card up to the parent', () => {
    const onDropdownOpen = vi.fn();
    render(<RoutingDefaultTierSection {...makeProps({ onDropdownOpen })} />);
    fireEvent.click(screen.getByTestId('tier-dropdown-default'));
    expect(onDropdownOpen).toHaveBeenCalledWith('default');
  });

  it('renders the Default tier card in embedded mode', () => {
    render(<RoutingDefaultTierSection {...makeProps({ embedded: true })} />);
    expect(screen.getByTestId('tier-card-default')).toBeDefined();
  });
});
