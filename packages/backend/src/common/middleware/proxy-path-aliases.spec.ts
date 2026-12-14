import type { NextFunction, Request, Response } from 'express';
import {
  azureDeployment,
  createAzureDeploymentModelMiddleware,
  createProxyPathAliasMiddleware,
  resolveProxyAlias,
} from './proxy-path-aliases';

function run(url: string, body?: unknown): Request {
  const req = { url, originalUrl: url, body } as unknown as Request;
  const next = jest.fn() as unknown as NextFunction;
  createProxyPathAliasMiddleware()(req, {} as Response, next);
  createAzureDeploymentModelMiddleware()(req, {} as Response, next);
  expect(next).toHaveBeenCalledTimes(2);
  return req;
}

describe('resolveProxyAlias', () => {
  it.each([
    ['/v2/rerank', '/v1/rerank', undefined],
    ['/openai/v1/chat/completions', '/v1/chat/completions', undefined],
    ['/openai/v1/models/gpt-x', '/v1/models/gpt-x', undefined],
    ['/openai/responses', '/v1/responses', undefined],
    ['/openai/models', '/v1/models', undefined],
    ['/openai/deployments/auto/chat/completions', '/v1/chat/completions', 'auto'],
    ['/openai/deployments/my%20model/embeddings', '/v1/embeddings', 'my model'],
    [
      '/openai/deployments/openai%2Fgpt-x/audio/transcriptions',
      '/v1/audio/transcriptions',
      'openai/gpt-x',
    ],
  ])('%s -> %s', (from, path, deployment) => {
    expect(resolveProxyAlias(from)).toEqual(deployment ? { path, deployment } : { path });
  });

  it.each([
    '/v1/chat/completions',
    '/v2/chat',
    '/openai',
    '/openai/',
    '/openai/deployments/',
    '/openai/deployments/auto',
    '/openai/deployments/auto/',
    '/openai/deployments/%E0%A4%A/chat/completions',
    '/openaix/v1/models',
    '/api/v1/openai/v1/models',
  ])('leaves %s alone', (path) => {
    expect(resolveProxyAlias(path)).toBeNull();
  });
});

describe('proxy path alias middleware', () => {
  it('rewrites the URL, keeps the query string and what the client called', () => {
    const req = run('/openai/deployments/auto/chat/completions?api-version=2026-10-01', {
      model: 'gpt-x',
      messages: [],
    });
    expect(req.url).toBe('/v1/chat/completions?api-version=2026-10-01');
    expect(req.originalUrl).toBe(
      '/openai/deployments/auto/chat/completions?api-version=2026-10-01',
    );
    expect(azureDeployment(req)).toBe('auto');
    // Azure semantics: the deployment wins over the body's model.
    expect(req.body).toEqual({ model: 'auto', messages: [] });
  });

  it('does not touch the body without a deployment', () => {
    const req = run('/openai/v1/chat/completions', { model: 'gpt-x' });
    expect(req.url).toBe('/v1/chat/completions');
    expect(azureDeployment(req)).toBeUndefined();
    expect(req.body).toEqual({ model: 'gpt-x' });
  });

  it('leaves non-object bodies and other routes untouched', () => {
    const buffer = Buffer.from('x');
    expect(run('/openai/deployments/auto/chat/completions', buffer).body).toBe(buffer);
    expect(run('/openai/deployments/auto/chat/completions', undefined).body).toBeUndefined();
    const other = run('/v1/rerank?x=1', { model: 'm' });
    expect(other.url).toBe('/v1/rerank?x=1');
    expect(run('/v2/rerank').url).toBe('/v1/rerank');
  });
});
