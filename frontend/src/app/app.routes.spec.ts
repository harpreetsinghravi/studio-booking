import { routes } from './app.routes';
import { sessionReadGuard } from './core/auth/guards';

describe('routes', () => {
  it('reads the session before any back-office page while nobody can be named', () => {
    expect(routes.find((route) => route.path === 'office')?.canActivateChild).toEqual([sessionReadGuard]);
  });
});
