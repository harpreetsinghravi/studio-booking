import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { ApiError, toProblem, unwrap } from './api-error';

const problem = {
  type: 'about:blank',
  title: 'Bad Request',
  status: 400,
  correlationId: 'c-1',
  errors: [{ field: 'email', message: 'Enter an email address', code: 'NotBlank' }],
};

describe('unwrap', () => {
  it('returns data and the ETag of a successful response', async () => {
    const response = new HttpResponse({ body: { id: '1' }, headers: new HttpHeaders({ ETag: '"3"' }) });
    const result = await unwrap(Promise.resolve({ data: { id: '1' }, error: undefined, response }));
    expect(result).toEqual({ data: { id: '1' }, etag: '"3"' });
  });

  it('throws ApiError with status, problem and field errors on failure', async () => {
    const response = new HttpErrorResponse({ status: 400, error: problem });
    const failure = unwrap(Promise.resolve({ data: undefined, error: problem, response }));
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await failure.catch((error: ApiError) => {
      expect(error.status).toBe(400);
      expect(error.fieldErrors).toHaveLength(1);
      expect(error.correlationId).toBe('c-1');
    });
  });

  it('carries Retry-After in seconds', async () => {
    const response = new HttpErrorResponse({ status: 429, headers: new HttpHeaders({ 'Retry-After': '1' }) });
    await expect(unwrap(Promise.resolve({ data: undefined, error: {}, response }))).rejects.toMatchObject({
      retryAfter: 1,
    });
  });

  it('reports status 0 for network failures without a response', async () => {
    await expect(unwrap(Promise.resolve({ data: undefined, error: new Error('offline') }))).rejects.toMatchObject({
      status: 0,
      problem: null,
    });
  });
});

describe('toProblem', () => {
  it('reads a problem from an HttpErrorResponse body', () => {
    expect(toProblem(new HttpErrorResponse({ status: 400, error: problem }))?.title).toBe('Bad Request');
  });

  it('returns null for non-problem bodies', () => {
    expect(toProblem(new HttpErrorResponse({ status: 502, error: '<html>' }))).toBeNull();
  });
});

describe('the two refusals the booking pages tell apart', () => {
  const error = (status: number, slug: string | null) =>
    new ApiError(status, slug === null ? null : { type: `https://x/problems/${slug}`, title: 'x', status });

  it('knows a different account by status and slug (ADR-009)', () => {
    expect(error(409, 'different-account').isDifferentAccount).toBe(true);
    expect(error(409, 'class-full').isDifferentAccount).toBe(false);
    expect(error(409, null).isDifferentAccount).toBe(false);
  });

  it('takes the proxy’s 429, which has no problem document, for no limit of the person’s', () => {
    expect(error(429, 'rate-limited').isRateLimited).toBe(true);
    expect(error(429, null).isRateLimited).toBe(false);
    expect(error(503, 'rate-limited').isRateLimited).toBe(false);
  });
});

// R3: RFC 9457 lets `type` be left out, as a proxy's own JSON answer may; it then means "about:blank".
describe('a problem without a type', () => {
  it.each([409, 429, 403, 503])('is read without an error: %i', async (status) => {
    const body = { title: 'x', status };
    const response = new HttpErrorResponse({ status, error: body });
    const error: ApiError = await unwrap(Promise.resolve({ data: undefined, error: body, response })).then(
      () => Promise.reject(new Error('answered')),
      (refusal: ApiError) => refusal,
    );
    expect([error.isDifferentAccount, error.isRateLimited, error.isCsrfRefusal]).toEqual([false, false, false]);
    expect(error.problem?.type).toBe('about:blank');
  });
});
