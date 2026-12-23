import { TestBed } from '@angular/core/testing';
import { AuthStore } from '../../core/auth/auth-store';
import { ClassListPlace } from './class-list-place';

describe('ClassListPlace', () => {
  let user: { id: string } | null;
  const place = () => {
    TestBed.configureTestingModule({ providers: [{ provide: AuthStore, useValue: { user: () => user } }] });
    return TestBed.inject(ClassListPlace);
  };
  beforeEach(() => (user = { id: 'u1' }));

  it('gives back the tab and page that were open last', () => {
    const list = place();
    list.remember({ period: 'recent', page: '3' });
    expect(list.params()).toEqual({ period: 'recent', page: '3' });
  });

  it('forgets an older page once the list is opened without one', () => {
    const list = place();
    list.remember({ page: '3' });
    list.remember({});
    expect(list.params()).toEqual({});
  });

  it('gives nothing to anyone else', () => {
    const list = place();
    list.remember({ page: '3' });
    user = { id: 'u2' };
    expect(list.params()).toEqual({});
    user = null;
    expect(list.params()).toEqual({});
  });
});
