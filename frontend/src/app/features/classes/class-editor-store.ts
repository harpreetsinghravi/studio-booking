import { DestroyRef, Service, inject, signal } from '@angular/core';
import { getStaffClassResource, listTeachersResource } from '../../api/@angular/common.gen';
import { createClass, getStaffClass, listSchedule, updateClass } from '../../api/sdk.gen';
import type { ClassInput, StaffClass } from '../../api/types.gen';
import { ApiError, unwrap } from '../../core/http/api-error';
import { UnconfirmedChange, isBusy, isOutcomeUnknown, readBack } from '../../core/http/outcome';

const READ_BACK_SIZE = 100;
/** Far more classes than a studio schedules; a search that long counts as failed rather than "not there". */
const READ_BACK_PAGES = 20;

/**
 * After a lost answer a class with what was sent is on the schedule. It may be the one just sent, or an older one that
 * looks the same (the schedule does not show the description), so it is pointed at, not claimed.
 */
export class SimilarClass extends Error {
  constructor(readonly id: string) {
    super('A similar class is on the schedule');
  }
}

/** What was sent, as far as the public schedule can show it. */
interface Attempt {
  readonly input: ClassInput;
  readonly teacherName: string;
}

/** What may already be on the schedule. Kept with the form's entries when the session ends, and given back with them. */
export interface Attempts {
  /** Requests with no answer yet: they may have been saved, or still be waiting to be. */
  readonly unanswered: Map<string, Attempt>;
  /** Those since found on the schedule: the same class is not sent again. */
  readonly found: Map<string, Attempt>;
}

export type UpdateOutcome =
  /** `item`: the class as the answer, or the read after a lost one, has it. */
  | { readonly kind: 'saved'; readonly item: StaffClass }
  /** Someone else changed the class meanwhile (412). Nothing was saved by this request. */
  | { readonly kind: 'stale'; readonly latest: StaffClass; readonly etag: string };

/** Creating, copying and editing a class (SCR-12). Provided by the page. */
@Service({ autoProvided: false })
export class ClassEditorStore {
  #attempts: Attempts = { unanswered: new Map(), found: new Map() };
  #pageGone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#pageGone = true));
  }

  /** The live record, not a copy: an answer that comes after the page has gone still changes what was kept. */
  get attempts(): Attempts {
    return this.#attempts;
  }

  /** Carries on from the attempts of a page that was taken away. */
  resume(attempts: Attempts): void {
    this.#attempts = attempts;
  }

  readonly #sourceId = signal<string | null>(null);
  /** The class being edited or copied, with its ETag in `headers()`. */
  readonly source = getStaffClassResource(() => {
    const classId = this.#sourceId();
    return classId ? { path: { classId } } : undefined;
  });

  open(classId: string): void {
    this.#sourceId.set(classId);
  }

  /**
   * Saves an edit against the version `etag` names. Throws ApiError when refused, {@link UnconfirmedChange} when it
   * cannot be told whether it was saved. `matches` judges whether the class as read holds what was sent: that is all
   * that lets a lost answer, or a 412 after one, count as saved.
   */
  async update(
    classId: string,
    body: ClassInput,
    etag: string,
    matches: (current: StaffClass) => boolean,
  ): Promise<UpdateOutcome> {
    try {
      const { data } = await unwrap(updateClass({ path: { classId }, body, headers: { 'If-Match': etag } }));
      return { kind: 'saved', item: data };
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        // The read failing leaves the 412 to say what is true: this request saved nothing.
        const read = await this.read(classId).catch(() => null);
        if (!read) throw error;
        return matches(read.item)
          ? { kind: 'saved', item: read.item }
          : { kind: 'stale', latest: read.item, etag: read.etag };
      }
      // Nothing to read back, and nothing is sent again: the person decides.
      if (isBusy(error)) throw error;
      const { item } = await readBack(error, () => this.read(classId));
      if (matches(item)) return { kind: 'saved', item };
      // Not showing yet is not "not saved": the request may still be waiting its turn on the server.
      throw new UnconfirmedChange();
    }
  }

  async read(classId: string): Promise<{ item: StaffClass; etag: string }> {
    const { data, etag } = await unwrap(getStaffClass({ path: { classId } }));
    return { item: data, etag: etag ?? '' };
  }

  /** Active staff only (AC-08.5). */
  readonly teachers = listTeachersResource(() => ({}));

  /**
   * Creates the class and answers its id. Throws ApiError (400 per field, 403, …); UnconfirmedChange when it cannot be
   * told whether a class was saved; SimilarClass when one that may be it is on the schedule. While a request is
   * unanswered it is looked for before anything is sent again, whatever has been edited since.
   */
  async create(input: ClassInput, teacherName: string): Promise<string> {
    const attempt: Attempt = { input, teacherName };
    const key = identity(attempt);
    const { unanswered, found: known } = this.#attempts;
    const same = known.get(key);
    for (const [sentKey, sent] of [...unanswered, ...(same ? [[key, same] as const] : [])]) {
      const found = await this.#find(sent).catch(() => {
        throw new UnconfirmedChange();
      });
      if (found) this.#report(sentKey, sent, found);
    }
    // Recorded before it is sent: the page can be taken away while the answer is still on its way.
    const wasUnanswered = unanswered.has(key);
    unanswered.set(key, attempt);
    try {
      const { data } = await unwrap(createClass({ body: input }));
      unanswered.delete(key);
      // Nobody saw this answer, and the entries may have been kept: they are not to be sent a second time.
      if (this.#pageGone) known.set(key, attempt);
      return data.id;
    } catch (error) {
      if (!isOutcomeUnknown(error)) {
        if (!wasUnanswered) unanswered.delete(key);
        throw error;
      }
      const found = await readBack(error, () => this.#find(attempt));
      if (found) this.#report(key, attempt, found);
      // Not there yet is not "not saved": the request may still be waiting its turn on the server.
      throw new UnconfirmedChange();
    }
  }

  #report(key: string, attempt: Attempt, id: string): never {
    this.#attempts.unanswered.delete(key);
    this.#attempts.found.set(key, attempt);
    throw new SimilarClass(id);
  }

  /** The class on the public schedule (start order) with what was sent, if there is one. */
  async #find({ input, teacherName }: Attempt): Promise<string | undefined> {
    for (let page = 0; page < READ_BACK_PAGES; page++) {
      const { data } = await unwrap(listSchedule({ query: { page, size: READ_BACK_SIZE } }));
      const found = data.content.find(
        (item) =>
          item.startLocal === input.startLocal &&
          item.title === input.title &&
          item.teacherName === teacherName &&
          item.durationMinutes === input.durationMinutes &&
          item.capacity === input.capacity,
      );
      if (found) return found.id;
      const last = data.content.at(-1);
      if (page + 1 >= data.page.totalPages || !last || last.startLocal > input.startLocal) return undefined;
    }
    throw new Error('The schedule is too long to search');
  }
}

/** The parts of a class that the schedule shows, and so all a search of it can go by. */
function identity({ input, teacherName }: Attempt): string {
  return JSON.stringify([input.startLocal, input.title, teacherName, input.durationMinutes, input.capacity]);
}
