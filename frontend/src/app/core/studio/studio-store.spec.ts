import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { APP_NAME } from '../app-info';
import { StudioStore } from './studio-store';

describe('StudioStore', () => {
  let store: StudioStore;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    client.setConfig({ httpClient: TestBed.inject(HttpClient) });
    store = TestBed.inject(StudioStore);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  const studio = {
    name: 'Clay & Co',
    addressLines: ['1 Test Street'],
    phone: '(212) 555-0100',
    email: 'hi@example.com',
    timeZone: 'America/New_York',
  };

  it('falls back to the built-in name until the API has answered', () => {
    TestBed.tick();
    expect(store.name()).toBe(APP_NAME);
    expect(store.details()).toBeNull();
    backend.expectOne((r) => r.url === '/api/v1/studio').flush(studio);
  });

  it('uses the studio name and contact details from GET /studio', async () => {
    TestBed.tick();
    backend.expectOne((r) => r.url === '/api/v1/studio').flush(studio);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(store.name()).toBe('Clay & Co');
    expect(store.details()?.phone).toBe('(212) 555-0100');
  });

  it('keeps the built-in name when the API fails', () => {
    TestBed.tick();
    backend.expectOne((r) => r.url === '/api/v1/studio').flush({}, { status: 500, statusText: 'x' });
    TestBed.tick();
    expect(store.name()).toBe(APP_NAME);
  });
});
