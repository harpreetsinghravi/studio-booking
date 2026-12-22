import { Service } from '@angular/core';
import { listTeachersResource } from '../../api/@angular/common.gen';
import { createClass, listSchedule } from '../../api/sdk.gen';
import type { ClassInput } from '../../api/types.gen';
import { unwrap } from '../../core/http/api-error';
import { UnconfirmedChange, isOutcomeUnknown, readBack } from '../../core/http/outcome';

const READ_BACK_SIZE = 100;
/** Far more classes than a studio schedules; a search that long counts as failed rather than "not there". */
const READ_BACK_PAGES = 20;

/** Creating a class (SCR-12). Provided by the page. */
@Service({ autoProvided: false })
export class ClassEditorStore {
  /** Inputs whose request got no answer: they may have been saved. */
  readonly #unanswered = new Set<string>();

  /** Active staff only (AC-08.5). */
  readonly teachers = listTeachersResource(() => ({}));

  /**
   * Creates the class and answers its id. Throws ApiError (400 per field, 403, …), or UnconfirmedChange when it
   * cannot be told whether the class was saved. An attempt that got no answer is looked for before anything is sent
   * again, so a retry never creates a second class.
   */
  async create(input: ClassInput, teacherName: string): Promise<string> {
    const key = JSON.stringify(input);
    if (this.#unanswered.has(key)) {
      const found = await this.#find(input, teacherName).catch(() => {
        throw new UnconfirmedChange();
      });
      if (found) return this.#done(key, found);
    }
    try {
      const { data } = await unwrap(createClass({ body: input }));
      return this.#done(key, data.id);
    } catch (error) {
      if (!isOutcomeUnknown(error)) throw error;
      this.#unanswered.add(key);
      const found = await readBack(error, () => this.#find(input, teacherName));
      if (found) return this.#done(key, found);
      throw error;
    }
  }

  #done(key: string, id: string): string {
    this.#unanswered.delete(key);
    return id;
  }

  /** The class on the public schedule (start order) with what was sent, if there is one. */
  async #find(input: ClassInput, teacherName: string): Promise<string | undefined> {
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
