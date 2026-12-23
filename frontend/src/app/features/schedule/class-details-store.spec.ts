import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client } from '../../api/client.gen';
import { provideHeyApiClient } from '../../api/client/client.gen';
import { ClassDetailsStore } from './class-details-store';

describe('ClassDetailsStore', () => {
  it('reads the class of the id, and again when the id changes', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(client), ClassDetailsStore],
    });
    const http = TestBed.inject(HttpTestingController);
    const id = signal('c1');
    const resource = TestBed.runInInjectionContext(() => TestBed.inject(ClassDetailsStore).read(id));
    const request = async (classId: string) => {
      TestBed.tick();
      let found = http.match((r) => r.urlWithParams.endsWith(`/classes/${classId}`))[0];
      await vi.waitFor(() => {
        TestBed.tick();
        found ??= http.match((r) => r.urlWithParams.endsWith(`/classes/${classId}`))[0];
        expect(found, classId).toBeDefined();
      });
      return found;
    };

    (await request('c1')).flush({ id: 'c1', title: 'Pinch pots' });
    await vi.waitFor(() => expect(resource.value()).toMatchObject({ title: 'Pinch pots' }));
    id.set('c2');
    (await request('c2')).flush({}, { status: 404, statusText: 'Not Found' });
    await vi.waitFor(() => expect(resource.statusCode()).toBe(404));
  });
});
