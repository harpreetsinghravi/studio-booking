import { TestBed } from '@angular/core/testing';
import { UnsavedWork } from './unsaved-work';

describe('UnsavedWork', () => {
  const mine = (value: string) => value === 'edit';

  it('keeps entries until their own form takes them, once', () => {
    const work = TestBed.inject(UnsavedWork);
    work.keep('u1', 'edit');
    expect(work.take<string>('u1', (value) => value === 'new')).toBeUndefined();
    expect(work.take<string>('u1', mine)).toBe('edit');
    expect(work.take<string>('u1', mine)).toBeUndefined();
  });

  it('drops them for another person, and on forget (sign-out)', () => {
    const work = TestBed.inject(UnsavedWork);
    work.keep('u1', 'edit');
    expect(work.take<string>('u2', mine)).toBeUndefined();
    expect(work.take<string>('u1', mine)).toBeUndefined();
    work.keep('u1', 'edit');
    work.forget();
    expect(work.take<string>('u1', mine)).toBeUndefined();
  });
});
