import type { ReactNode } from 'react';
import type { Edge, Node } from '@xyflow/react';

/**
 * Vocabulary of the flow canvas, n8n style: square nodes with the icon
 * inside and the name below, linked left to right.
 *
 *   source ──▶ node ──▶ … ──▶ sink
 *
 * source: where requests come in (a client address); the text goes inside
 *         the node and its left side is rounder, n8n's trigger shape.
 * node:   any other step (a harness, a provider connection, a proxy profile,
 *         the internet).
 * list:   a step that holds a list of members inside a wider box of variable
 *         height (a proxy profile and its proxy servers).
 *
 * Pages build a Graph from API data with an adapter; the canvas never knows
 * the domain.
 */
export type FlowNodeKind = 'source' | 'node' | 'list';

/** A member drawn inside a `list` node. */
export interface FlowListItem {
  id: string;
  label: string;
  /** Border: `active` (carried traffic, green), `error` (errors in the window) or `idle`. */
  state?: 'active' | 'error' | 'idle';
  /** Disabled member: dimmed. */
  disabled?: boolean;
  tooltip?: string;
}

export interface FlowNodeData extends Record<string, unknown> {
  kind: FlowNodeKind;
  /** Drawn inside the node. */
  icon: ReactNode;
  /** For steps: a small icon below the main one. */
  badge?: ReactNode;
  /** Accessible name of the badge. */
  badgeLabel?: string;
  /** Name below the node (`node`), or the text lines inside it (`source`). */
  title: string;
  /** For sources: lines drawn inside the node, next to the icon. */
  lines?: string[];
  /** For sources: smaller text, for long lines (an IPv6 address). */
  dense?: boolean;
  /** Second, dimmer line below the name. */
  subtitle?: string | null;
  /** Hover text (metrics and details). */
  tooltip?: string;
  /** Draw an input handle (something links into it). */
  inbound?: boolean;
  /** Draw an output handle (it links to something). */
  outbound?: boolean;
  /** Border: `active` (traffic, no errors), `error` (errors in the window) or `idle`. */
  state?: 'active' | 'error' | 'idle';
  /** For steps: a circle instead of a square (where traffic ends). */
  round?: boolean;
  /** For steps: the end of the flow (a destination host), with rounder corners. */
  sink?: boolean;
  /** Where a double-click goes. */
  href?: string;
  /** For lists: the members drawn inside the node, top to bottom. */
  items?: FlowListItem[];
}

export type FlowNode = Node<FlowNodeData, FlowNodeKind>;

export interface FlowEdgeData extends Record<string, unknown> {
  /** Live traffic on this link (requests in the window); animates when > 0. */
  live?: number;
  label?: string;
  /** Where the label sits along the line, 0 (source) to 1 (target); default 0.2. */
  labelAt?: number;
  /** Hover text, e.g. the models carried by the link. */
  tooltip?: string;
  dashed?: boolean;
  /** Configured but without traffic in the window: gray, dashed and faded. */
  idle?: boolean;
  /** Arrow at the target end (entry links); other links join handle to handle. */
  arrow?: boolean;
  /** Stroke width in px; defaults to the base width. */
  width?: number;
  state?: 'error';
}

export type FlowEdge = Edge<FlowEdgeData>;

export interface Graph {
  nodes: FlowNode[];
  edges: FlowEdge[];
}
