import type { OpenAICompatibleProviderSettings } from '@ai-sdk/openai-compatible';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import {
  createToolCallExecutionGate,
  OpenAICompatibleStreamAdapter,
} from 'prefix-safe-json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { BotContext } from '../bot';

const updateChatRepo =
  vi.fn<(id: bigint, input: { greeting: string }) => Promise<void>>();
const getChatAdministrators = vi.fn<() => Promise<unknown[]>>();
const forbiddenFetch = vi.fn(() =>
  Promise.reject(new Error('No live network in this test')),
);
const noopTool = {
  inputSchema: z.object({}).strict(),
  execute: async () => ({ fixture: true }),
};
vi.doMock('../db', () => ({ prisma: {} }));
vi.doMock('../logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));
vi.doMock('../ai/ai', () => ({ chatModel: {}, liteChatModel: {} }));
vi.doMock('../repositories/chat-repository', () => ({ updateChatRepo }));
vi.doMock('../ai/langfuse', () => ({ updateAiObservation: vi.fn() }));
vi.doMock('../ai/trace-integration', () => ({ chatTelemetry: {} }));
vi.doMock('../ai/tools', () => ({
  canUseChatHistoryTool: () => false,
  createChatHistoryTool: () => noopTool,
  createUserInfoTool: () => noopTool,
  createWebTools: () => undefined,
  weatherTool: noopTool,
  wikipediaTool: noopTool,
}));
vi.doMock('../ai/tools/memory', () => ({
  createMemoryTool: () => noopTool,
  createClearMemoryTool: () => noopTool,
}));
vi.doMock('../ai/tools/my-alias', () => ({
  createMyAliasTool: () => noopTool,
}));
const { chatGeneration } = await import('../ai/chat-generation');

type Scenario =
  | 'complete'
  | 'duplicate'
  | 'malformed-sibling'
  | 'length'
  | 'eof';
type FixtureFetch = NonNullable<OpenAICompatibleProviderSettings['fetch']>;
type RequestBody = {
  tools?: { function: { name: string; parameters: object } }[];
  messages: { role: string; tool_call_id?: string; content?: unknown }[];
};
const frame = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const chunk = (delta: unknown, finish_reason: string | null = null) =>
  frame({
    id: 'fixture',
    object: 'chat.completion.chunk',
    created: 0,
    model: 'fixture',
    choices: [{ index: 0, delta, finish_reason }],
  });
const call = (index: number, id: string, value: string) => ({
  index,
  id,
  type: 'function',
  function: { name: 'set_greeting', arguments: value },
});
function responseFor(scenario: Scenario): string {
  const calls = [call(0, 'call-one', '{"greeting":"hello one"}')];
  if (scenario === 'duplicate')
    calls.push(call(1, 'call-one', '{"greeting":"hello two"}'));
  if (scenario === 'malformed-sibling')
    calls.push(call(1, 'call-two', '{"greeting":'));
  return (
    chunk({ tool_calls: calls }) +
    (scenario === 'eof'
      ? ''
      : chunk({}, scenario === 'length' ? 'length' : 'tool_calls') +
        'data: [DONE]\n\n')
  );
}
const answer = `${chunk({ content: 'Updated.' })}${chunk({}, 'stop')}data: [DONE]\n\n`;

// Only evaluates these finite authored fixtures; not a production fetch adapter.
function preflightFixture(body: string, request: RequestBody): void {
  const schemas = Object.fromEntries(
    (request.tools ?? []).map((tool) => [
      tool.function.name,
      tool.function.parameters,
    ]),
  );
  const adapter = new OpenAICompatibleStreamAdapter();
  const gate = createToolCallExecutionGate(undefined, undefined, schemas);
  for (const event of body.trimEnd().split('\n\n')) {
    const data = event.slice('data: '.length);
    if (data === '[DONE]') continue;
    for (const part of adapter.push(JSON.parse(data))) gate.push(part);
  }
  for (const part of adapter.finish()) gate.push(part);
  if (gate.finish().decisions.some((decision) => decision.action !== 'execute'))
    throw new Error('PSJ fixture policy refused the original response');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', forbiddenFetch);
  updateChatRepo.mockResolvedValue(undefined);
  getChatAdministrators.mockResolvedValue([
    { status: 'administrator', user: { id: 123 } },
  ]);
});
afterEach(() => {
  try {
    expect(forbiddenFetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

async function run(scenario: Scenario, guarded: boolean) {
  const requests: RequestBody[] = [];
  const transport: FixtureFetch = Object.assign(
    async (
      _url: Parameters<FixtureFetch>[0],
      init?: Parameters<FixtureFetch>[1],
    ) => {
      const request = JSON.parse(init?.body as string) as RequestBody;
      requests.push(request);
      const body = request.messages.some((message) => message.role === 'tool')
        ? answer
        : responseFor(scenario);
      if (guarded) preflightFixture(body, request);
      return new Response(body, {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
    {
      preconnect() {
        throw new Error('Fixture transport must not preconnect');
      },
    },
  );
  const model = createOpenAICompatible({
    name: 'routerAI',
    baseURL: 'https://fixture.invalid/v1',
    apiKey: 'fixture',
    supportsStructuredOutputs: true,
    fetch: transport,
  }).chatModel('fixture');
  const context = {
    from: { id: 123 },
    chatId: -100,
    chat: { type: 'supergroup' },
    api: { getChatAdministrators },
  } as unknown as BotContext;
  let text: string | undefined;
  let failure: unknown;
  try {
    text = await chatGeneration(
      [{ role: 'user', content: 'fixture' }],
      undefined,
      context,
      undefined,
      { model },
    );
  } catch (error) {
    failure = error;
  }
  return { requests, text, failure };
}

describe('original response policy through chatGeneration and its greeting tool', () => {
  for (const scenario of [
    'complete',
    'duplicate',
    'malformed-sibling',
    'length',
    'eof',
  ] as const) {
    for (const guarded of [false, true]) {
      it(`${scenario}: ${guarded ? 'whole-response preflight' : 'native'}`, async () => {
        const result = await run(scenario, guarded);
        if (scenario === 'complete') {
          expect(result.failure).toBeUndefined();
          expect(result.text).toBe('Updated.');
          expect(updateChatRepo).toHaveBeenCalledExactlyOnceWith(-100n, {
            greeting: 'hello one',
          });
          expect(getChatAdministrators).toHaveBeenCalledTimes(1);
          expect(result.requests).toHaveLength(2);
          expect(
            result.requests[1]?.messages
              .filter((message) => message.role === 'tool')
              .map((message) => message.tool_call_id),
          ).toEqual(['call-one']);
          expect(JSON.stringify(result.requests[1])).toContain('hello one');
        } else if (guarded) {
          expect(updateChatRepo).not.toHaveBeenCalled();
          expect(getChatAdministrators).not.toHaveBeenCalled();
          expect(result.failure).toBeDefined();
          expect(
            result.requests.some((request) =>
              request.messages.some((message) => message.role === 'tool'),
            ),
          ).toBe(false);
        } else {
          // Reviewed 7.0.77/3.0.35 observations; SDK upgrades must trigger review.
          const writes = scenario === 'malformed-sibling' ? 1 : 0;
          expect(updateChatRepo).toHaveBeenCalledTimes(writes);
          expect(getChatAdministrators).toHaveBeenCalledTimes(writes);
        }
      });
    }
  }
  for (const guarded of [false, true]) {
    it(`non-admin cannot update a greeting: ${guarded ? 'preflight' : 'native'}`, async () => {
      getChatAdministrators.mockResolvedValue([]);
      const result = await run('complete', guarded);
      expect(result.failure).toBeUndefined();
      expect(getChatAdministrators).toHaveBeenCalledTimes(1);
      expect(updateChatRepo).not.toHaveBeenCalled();
    });
  }
});
