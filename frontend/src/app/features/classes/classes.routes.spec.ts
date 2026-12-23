import { CLASSES_ROUTES } from './classes.routes';

describe('class routes', () => {
  it('sends /office/classes to the staff home until the list exists (E-09)', () => {
    expect(CLASSES_ROUTES).toContainEqual({ path: '', pathMatch: 'full', redirectTo: '/office' });
  });
});
