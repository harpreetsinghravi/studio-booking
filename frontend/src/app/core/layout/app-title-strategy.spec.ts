import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot } from '@angular/router';
import { StudioStore } from '../studio/studio-store';
import { AppTitleStrategy } from './app-title-strategy';

describe('AppTitleStrategy', () => {
  let strategy: AppTitleStrategy;
  const title = { setTitle: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: Title, useValue: title },
        { provide: StudioStore, useValue: { name: signal('Fig Street Pottery') } },
      ],
    });
    strategy = TestBed.inject(AppTitleStrategy);
  });

  const update = (url: string, page: string | undefined) => {
    vi.spyOn(strategy, 'buildTitle').mockReturnValue(page);
    strategy.updateTitle({ url } as RouterStateSnapshot);
  };

  it('titles public pages "<Page> | <Studio>"', () => {
    update('/sign-in?return=%2Foffice', 'Sign in');
    expect(title.setTitle).toHaveBeenCalledWith('Sign in | Fig Street Pottery');
  });

  it('titles back-office pages with "back office"', () => {
    update('/office/staff', 'Staff accounts');
    expect(title.setTitle).toHaveBeenCalledWith('Staff accounts | Fig Street Pottery back office');
  });

  it('falls back to the studio name when a route has no title', () => {
    update('/', undefined);
    expect(title.setTitle).toHaveBeenCalledWith('Fig Street Pottery');
  });
});
