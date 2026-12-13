/**
 * Provider-typed tools on a translated route.
 *
 * Some are only a schema the model was trained on and the client runs the
 * call (Anthropic `bash_*`, `text_editor_*`, `memory_*`, `computer_*`; OpenAI
 * `shell`, `apply_patch`, `computer`): they go upstream as plain functions and
 * the calls come back in the client's own shape. The rest run on the
 * provider's servers (web search, code execution, hosted MCP...): no other
 * provider can run them, so they are dropped and reported
 * (`x-thinker-dropped-tools`).
 *
 * Anthropic schemas: docs `tool-use/{bash,text-editor,memory,computer-use}-tool`.
 */
import type { ProxyApiMode } from './proxy-types';

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const str = (description: string) => ({ type: 'string', description });
const int = (description: string) => ({ type: 'integer', description });
const num = (description: string) => ({ type: 'number', description });
const ints = (description: string, count: number) => ({
  type: 'array',
  items: { type: 'integer' },
  minItems: count,
  maxItems: count,
  description,
});
const choice = (values: readonly string[], description: string) => ({
  type: 'string',
  enum: values,
  description,
});

const object = (properties: JsonRecord, required: string[] = []) => ({
  type: 'object',
  properties,
  ...(required.length > 0 ? { required } : {}),
});

function chatFunction(name: string, description: string, parameters: JsonRecord): JsonRecord {
  return { type: 'function', function: { name, description, parameters } };
}

const FILE_PROPERTIES = {
  path: str('Path of the file or directory.'),
  view_range: ints('view: first and last line to show, 1-indexed; -1 reads to the end.', 2),
  file_text: str('create: the whole content of the new file.'),
  old_str: str('str_replace: the exact text to replace, unique in the file.'),
  new_str: str('str_replace: the new text; omit it to delete old_str.'),
  insert_line: int('insert: line to insert after, 0 for the start of the file.'),
  insert_text: str('insert: the text to insert.'),
};

function textEditorTool(name: string, tool: JsonRecord): JsonRecord {
  const commands = ['view', 'create', 'str_replace', 'insert'];
  if (/_(20241022|20250124)$/.test(String(tool.type))) commands.push('undo_edit');
  const limit =
    typeof tool.max_characters === 'number'
      ? ` A view is cut at ${tool.max_characters} characters.`
      : '';
  return chatFunction(
    name,
    `View, create and edit text files on the user's machine. Read a file before editing it.${limit}`,
    object({ command: choice(commands, 'The operation to run.'), ...FILE_PROPERTIES }, [
      'command',
      'path',
    ]),
  );
}

function memoryTool(name: string): JsonRecord {
  return chatFunction(
    name,
    'Read and write persistent memory files under /memories. View /memories before starting a ' +
      'task to recover earlier progress, and save what later sessions will need.',
    object(
      {
        command: choice(
          ['view', 'create', 'str_replace', 'insert', 'delete', 'rename'],
          'The operation to run.',
        ),
        ...FILE_PROPERTIES,
        path: str('Path under /memories (every command but rename).'),
        old_path: str('rename: the current path.'),
        new_path: str('rename: the new path.'),
      },
      ['command'],
    ),
  );
}

function bashTool(name: string): JsonRecord {
  return chatFunction(
    name,
    'Run a command in a persistent bash session on the user\'s machine. Give "command", or ' +
      '"restart": true to start a new session.',
    object({
      command: str('The bash command to run.'),
      restart: { type: 'boolean', description: 'Restart the bash session.' },
    }),
  );
}

const COORDINATE = ints('[x, y] in pixels of the last full screenshot.', 2);
const MODIFIERS = str('Modifier keys to hold, such as "shift" or "ctrl+shift".');
const CLICK = object({ coordinate: COORDINATE, text: MODIFIERS });
const DIRECTION = choice(['up', 'down', 'left', 'right'], 'Scroll direction.');
const REGION = ints('[x0, y0, x1, y1] of the area to inspect.', 4);
const NOTHING = object({});

/** Members of `computer_toolset_20260801`: description and input schema. */
const COMPUTER_MEMBERS: Record<string, [string, JsonRecord]> = {
  screenshot: ['Capture the whole screen as an image.', NOTHING],
  zoom: [
    'Capture a region of the screen at full resolution.',
    object({ region: REGION }, ['region']),
  ],
  left_click: ['Left-click at a position, or at the cursor.', CLICK],
  right_click: ['Right-click at a position, or at the cursor.', CLICK],
  middle_click: ['Middle-click at a position, or at the cursor.', CLICK],
  double_click: ['Double-click at a position, or at the cursor.', CLICK],
  triple_click: ['Triple-click at a position, or at the cursor.', CLICK],
  left_click_drag: [
    'Press at one position, drag to another and release.',
    object({ start_coordinate: COORDINATE, coordinate: COORDINATE, text: MODIFIERS }, [
      'start_coordinate',
      'coordinate',
    ]),
  ],
  mouse_move: ['Move the cursor.', object({ coordinate: COORDINATE }, ['coordinate'])],
  left_mouse_down: ['Press the left mouse button at the cursor.', NOTHING],
  left_mouse_up: ['Release the left mouse button at the cursor.', NOTHING],
  cursor_position: ['Report the cursor position.', NOTHING],
  scroll: [
    'Scroll at a position, or at the cursor.',
    object(
      {
        scroll_direction: DIRECTION,
        scroll_amount: int('Scroll wheel clicks.'),
        coordinate: COORDINATE,
        text: MODIFIERS,
      },
      ['scroll_direction', 'scroll_amount'],
    ),
  ],
  type: ['Type text at the keyboard focus.', object({ text: str('The text to type.') }, ['text'])],
  key: [
    'Press a key or a combination such as "ctrl+s".',
    object({ text: str('Key or combination.'), repeat: int('Times to press it, 1 to 100.') }, [
      'text',
    ]),
  ],
  hold_key: [
    'Hold a key down.',
    object({ text: str('Key or combination.'), duration: num('Seconds, up to 300.') }, [
      'text',
      'duration',
    ]),
  ],
  wait: [
    'Pause before the next action.',
    object({ duration: num('Seconds, up to 300.') }, ['duration']),
  ],
};

/** The single-function computer tools (`computer_20241022` to `computer_20251124`). */
function computerTool(name: string, tool: JsonRecord): JsonRecord {
  const actions = Object.keys(COMPUTER_MEMBERS).filter(
    (action) => action !== 'zoom' || tool.enable_zoom === true,
  );
  const size =
    typeof tool.display_width_px === 'number' && typeof tool.display_height_px === 'number'
      ? ` The screen is ${tool.display_width_px}x${tool.display_height_px} pixels.`
      : '';
  return chatFunction(
    name,
    `Control the user's screen, mouse and keyboard, one action per call. Take a screenshot to see the result.${size}`,
    object(
      {
        action: choice(actions, 'The action to run.'),
        coordinate: COORDINATE,
        start_coordinate: COORDINATE,
        text: str('Text to type, key combination to press, or modifier keys to hold.'),
        scroll_direction: DIRECTION,
        scroll_amount: int('Scroll wheel clicks.'),
        duration: num('Seconds, for wait and hold_key.'),
        ...(tool.enable_zoom === true ? { region: REGION } : {}),
      },
      ['action'],
    ),
  );
}

/** A toolset member's own name behind the function name sent upstream. */
export interface AnthropicToolsetMember {
  name: string;
  toolset_name: string;
}
export type AnthropicToolsetNames = ReadonlyMap<string, AnthropicToolsetMember>;

const COMPUTER_TOOLSET_RE = /^computer_toolset_\d{8}$/;

/** Function name of a toolset member: members of two toolsets share names. */
export function toolsetFunctionName(
  toolset: string,
  member: string,
  names?: AnthropicToolsetNames,
): string {
  if (names) {
    for (const [wireName, original] of names) {
      if (original.name === member && original.toolset_name === toolset) return wireName;
    }
  }
  return `${toolset}_${member}`;
}

/** Request-scoped reverse lookup of the toolset members a Messages request offers. */
export function anthropicToolsetNames(tools: unknown): AnthropicToolsetNames {
  const names = new Map<string, AnthropicToolsetMember>();
  if (!Array.isArray(tools)) return names;
  const taken = new Set(tools.filter(isRecord).map((tool) => tool.name));
  for (const tool of tools) {
    if (!isRecord(tool) || !COMPUTER_TOOLSET_RE.test(String(tool.type))) continue;
    const configs = isRecord(tool.configs) ? tool.configs : {};
    for (const member of Object.keys(COMPUTER_MEMBERS)) {
      const config = configs[member];
      if (isRecord(config) && config.enabled === false) continue;
      let wireName = toolsetFunctionName('computer', member);
      while (taken.has(wireName)) wireName += '_';
      names.set(wireName, { name: member, toolset_name: 'computer' });
    }
  }
  return names;
}

/**
 * The plain functions standing in for an Anthropic tool the client runs; null
 * for any other typed tool, which only Anthropic can run.
 */
export function anthropicClientToolFunctions(
  tool: JsonRecord,
  names: AnthropicToolsetNames,
): JsonRecord[] | null {
  const type = typeof tool.type === 'string' ? tool.type : '';
  const name = typeof tool.name === 'string' && tool.name ? tool.name : '';
  if (/^bash_\d{8}$/.test(type)) return [bashTool(name || 'bash')];
  if (/^text_editor_\d{8}$/.test(type)) {
    return [textEditorTool(name || 'str_replace_based_edit_tool', tool)];
  }
  if (/^memory_\d{8}$/.test(type)) return [memoryTool(name || 'memory')];
  if (/^computer_\d{8}$/.test(type)) return [computerTool(name || 'computer', tool)];
  if (COMPUTER_TOOLSET_RE.test(type)) {
    return [...names].map(([wireName, member]) =>
      chatFunction(wireName, ...COMPUTER_MEMBERS[member.name]),
    );
  }
  return null;
}

/** A typed Anthropic tool with no schema of its own (`custom` may omit one). */
function isTypedAnthropicTool(tool: JsonRecord): boolean {
  return tool.input_schema === undefined && typeof tool.type === 'string' && tool.type !== 'custom';
}

const NO_NAMES: AnthropicToolsetNames = new Map();

export function isHostedAnthropicTool(tool: JsonRecord): boolean {
  return isTypedAnthropicTool(tool) && anthropicClientToolFunctions(tool, NO_NAMES) === null;
}

/** OpenAI Responses tools the client runs (besides `function` and `custom`). */
export const OPENAI_CLIENT_TOOLS = [
  'shell',
  'local_shell',
  'apply_patch',
  'computer',
  'computer_use_preview',
] as const;
export type OpenAiClientTool = (typeof OPENAI_CLIENT_TOOLS)[number];

/** The client tool a Responses tool entry declares. A `shell` with a container runs at OpenAI. */
export function openAiClientTool(tool: JsonRecord): OpenAiClientTool | null {
  if (!(OPENAI_CLIENT_TOOLS as readonly unknown[]).includes(tool.type)) return null;
  if (tool.type === 'shell' && isRecord(tool.environment) && tool.environment.type !== 'local') {
    return null;
  }
  return tool.type as OpenAiClientTool;
}

const COMPUTER_ACTION = {
  type: 'object',
  properties: {
    type: choice(
      ['screenshot', 'click', 'double_click', 'move', 'drag', 'scroll', 'keypress', 'type', 'wait'],
      'The action to run.',
    ),
    x: int('Horizontal position in screenshot pixels.'),
    y: int('Vertical position in screenshot pixels.'),
    button: choice(['left', 'right', 'wheel', 'back', 'forward'], 'click: mouse button.'),
    scroll_x: int('scroll: horizontal distance in pixels.'),
    scroll_y: int('scroll: vertical distance in pixels.'),
    keys: { type: 'array', items: { type: 'string' }, description: 'keypress: keys to press.' },
    text: str('type: the text to type.'),
    path: {
      type: 'array',
      items: object({ x: int('x'), y: int('y') }, ['x', 'y']),
      description: 'drag: the points to pass through.',
    },
  },
  required: ['type'],
};

/** The plain function standing in for an OpenAI client tool. */
export function openAiClientToolFunction(kind: OpenAiClientTool, name: string): JsonRecord {
  switch (kind) {
    case 'shell':
      return chatFunction(
        name,
        "Run shell commands on the user's machine. Commands of one call may run in parallel.",
        object(
          {
            commands: {
              type: 'array',
              items: { type: 'string' },
              description: 'The shell commands to run.',
            },
            timeout_ms: int('Time limit in milliseconds.'),
            max_output_length: int('Most characters of output to return per command.'),
          },
          ['commands'],
        ),
      );
    case 'local_shell':
      return chatFunction(
        name,
        "Run a command on the user's machine.",
        object(
          {
            command: {
              type: 'array',
              items: { type: 'string' },
              description: 'The program and its arguments, such as ["bash", "-lc", "ls"].',
            },
            working_directory: str('Directory to run it in.'),
            timeout_ms: int('Time limit in milliseconds.'),
          },
          ['command'],
        ),
      );
    case 'apply_patch':
      return chatFunction(
        name,
        'Create, update or delete one file. "diff" is in the V4A format: for update_file, hunks ' +
          'that start with a line "@@" (optionally followed by a class or function header) and ' +
          'hold context lines prefixed with a space, removed lines with "-" and added lines with ' +
          '"+"; for create_file, the whole file with every line prefixed with "+"; none for ' +
          'delete_file. No line numbers and no "---"/"+++" headers.',
        object(
          {
            type: choice(['create_file', 'update_file', 'delete_file'], 'The operation.'),
            path: str('Path of the file.'),
            diff: str('The V4A diff; omit it for delete_file.'),
          },
          ['type', 'path'],
        ),
      );
    case 'computer':
      return chatFunction(
        name,
        "Control the user's screen, mouse and keyboard. The actions run in order and the " +
          'result is a screenshot.',
        object(
          { actions: { type: 'array', items: COMPUTER_ACTION, description: 'Actions to run.' } },
          ['actions'],
        ),
      );
    case 'computer_use_preview':
      return chatFunction(
        name,
        "Control the user's screen, mouse and keyboard, one action per call. The result is a screenshot.",
        object({ action: COMPUTER_ACTION }, ['action']),
      );
  }
}

function parseArguments(json: string): JsonRecord {
  try {
    const parsed: unknown = JSON.parse(json);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : typeof value === 'string' && value
      ? [value]
      : [];
const numberOrNull = (value: unknown) => (typeof value === 'number' ? value : null);

/** OpenAI checks the id prefix of an item sent back to it as history. */
const ITEM_ID_PREFIX: Record<OpenAiClientTool, string> = {
  shell: 'sh',
  local_shell: 'lsh',
  apply_patch: 'apc',
  computer: 'cu',
  computer_use_preview: 'cu',
};

/**
 * The Responses output item of a client tool call, from the function's
 * arguments. `id` is the id of the function call item it stands for.
 */
export function openAiClientToolCall(
  kind: OpenAiClientTool,
  call: { id: string; callId: string; arguments: string; status: string },
): JsonRecord {
  const args = parseArguments(call.arguments);
  const item = (payload: JsonRecord): JsonRecord => ({
    type: `${kind === 'computer_use_preview' ? 'computer' : kind}_call`,
    id: call.id.replace(/^fc_/, `${ITEM_ID_PREFIX[kind]}_`),
    call_id: call.callId,
    ...payload,
    status: call.status,
  });
  switch (kind) {
    case 'shell':
      return item({
        action: {
          commands: strings(args.commands ?? args.command),
          timeout_ms: numberOrNull(args.timeout_ms),
          max_output_length: numberOrNull(args.max_output_length),
        },
        environment: { type: 'local' },
      });
    case 'local_shell':
      return item({
        action: {
          type: 'exec',
          command: strings(args.command),
          env: {},
          working_directory:
            typeof args.working_directory === 'string' ? args.working_directory : null,
          timeout_ms: numberOrNull(args.timeout_ms),
        },
      });
    case 'apply_patch':
      return item({
        operation: {
          type: typeof args.type === 'string' ? args.type : 'update_file',
          path: typeof args.path === 'string' ? args.path : '',
          ...(args.type === 'delete_file'
            ? {}
            : { diff: typeof args.diff === 'string' ? args.diff : '' }),
        },
      });
    case 'computer':
      return item({
        actions: Array.isArray(args.actions) ? args.actions : [],
        pending_safety_checks: [],
      });
    case 'computer_use_preview':
      return item({
        action: isRecord(args.action) ? args.action : { type: 'screenshot' },
        pending_safety_checks: [],
      });
  }
}

/** A client tool call of the history: which tool, and the function arguments it stands for. */
export function openAiClientToolHistory(
  item: JsonRecord,
): { kind: OpenAiClientTool; arguments: string } | null {
  const action = isRecord(item.action) ? item.action : {};
  switch (item.type) {
    case 'shell_call':
      return { kind: 'shell', arguments: JSON.stringify(action) };
    case 'local_shell_call':
      return {
        kind: 'local_shell',
        arguments: JSON.stringify({ ...action, type: undefined, env: undefined }),
      };
    case 'apply_patch_call':
      return { kind: 'apply_patch', arguments: JSON.stringify(item.operation ?? {}) };
    case 'computer_call':
      return Array.isArray(item.actions)
        ? { kind: 'computer', arguments: JSON.stringify({ actions: item.actions }) }
        : { kind: 'computer_use_preview', arguments: JSON.stringify({ action }) };
    default:
      return null;
  }
}

function shellOutputText(output: unknown): string {
  if (!Array.isArray(output)) return typeof output === 'string' ? output : '';
  return output
    .filter(isRecord)
    .map((result) => {
      const outcome = isRecord(result.outcome) ? result.outcome : {};
      const lines = [
        outcome.type === 'timeout' ? 'timed out' : `exit code: ${String(outcome.exit_code ?? 0)}`,
      ];
      if (typeof result.stdout === 'string' && result.stdout)
        lines.push(`stdout:\n${result.stdout}`);
      if (typeof result.stderr === 'string' && result.stderr)
        lines.push(`stderr:\n${result.stderr}`);
      return lines.join('\n');
    })
    .join('\n\n');
}

/** The result of a client tool call as the text of a tool message, plus a screenshot's URL. */
export function openAiClientToolResult(
  item: JsonRecord,
): { text: string; failed?: boolean; imageUrl?: string } | null {
  switch (item.type) {
    case 'shell_call_output':
      return { text: shellOutputText(item.output) };
    case 'local_shell_call_output':
      return { text: typeof item.output === 'string' ? item.output : '' };
    case 'apply_patch_call_output': {
      const failed = item.status === 'failed';
      const text = typeof item.output === 'string' ? item.output : '';
      return { text: text || (failed ? 'The patch failed.' : 'The patch was applied.'), failed };
    }
    case 'computer_call_output': {
      const url = isRecord(item.output) ? item.output.image_url : undefined;
      return typeof url === 'string' && url
        ? { text: '[image attached below]', imageUrl: url }
        : { text: '[screenshot unavailable]' };
    }
    default:
      return null;
  }
}

/**
 * Types of the request's tools that only their own provider can run, in
 * request order without repeats.
 */
export function hostedToolTypes(body: JsonRecord, apiMode: ProxyApiMode): string[] {
  if (!Array.isArray(body.tools)) return [];
  const hosted = body.tools.filter(isRecord).filter((tool) => {
    if (apiMode === 'messages') return isHostedAnthropicTool(tool);
    if (tool.type === 'function' || tool.type === 'custom' || isRecord(tool.function)) return false;
    if (apiMode === 'responses') return tool.type !== 'namespace' && !openAiClientTool(tool);
    return true;
  });
  return [
    ...new Set(hosted.map((tool) => (typeof tool.type === 'string' ? tool.type : 'unknown'))),
  ];
}
