import { HttpInterceptorFn } from '@angular/common/http';

/** Adds an X-Correlation-Id to API requests so frontend errors can be matched to backend logs. */
export const correlationIdInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/') || req.headers.has('X-Correlation-Id')) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { 'X-Correlation-Id': crypto.randomUUID() } }));
};
