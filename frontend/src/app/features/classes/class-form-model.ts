import { maxLength, required, schema, validate } from '@angular/forms/signals';
import type { ClassInput, StaffClass } from '../../api/types.gen';
import { textLength } from '../../shared/util/text-length';

export interface ClassFormModel {
  title: string;
  description: string;
  /** Together, so that a refusal of the start (which names both) is lifted when either one changes. */
  start: { date: string; time: string };
  durationMinutes: string;
  teacherId: string;
  capacity: string;
  price: string;
}

export const EMPTY_CLASS: ClassFormModel = {
  title: '',
  description: '',
  start: { date: '', time: '' },
  durationMinutes: '',
  teacherId: '',
  capacity: '8',
  price: '',
};

export const CLASS_MESSAGES = {
  title: 'Title must be 3 to 80 characters',
  description: 'Description must be 10 to 1,000 characters',
  timeStep: 'Start times go in 5-minute steps, for example 6:30 PM or 6:35 PM',
  duration: 'Length must be between 30 minutes and 8 hours',
  capacity: 'Capacity must be 1 to 30',
  price: 'Enter a price like 45 or 45.50',
  priceRange: 'Price must be from 0 to 999.99',
} as const;

/** 30 minutes to 8 hours in 15-minute steps (RULE-13). */
export const DURATIONS: readonly number[] = Array.from({ length: 31 }, (_, step) => 30 + step * 15);

const PRICE = /^\$?\s*(\d+)(\.\d{1,2})?$/;

/** Field rules of RULE-13; the server checks them again and alone decides about the start time (FR-95). */
export const classSchema = schema<ClassFormModel>((path) => {
  required(path.title, { message: 'Enter a title' });
  validate(path.title, ({ value }) => lengthError(value(), 3, 80, CLASS_MESSAGES.title));
  required(path.description, { message: 'Enter a description' });
  validate(path.description, ({ value }) => lengthError(value(), 10, 1000, CLASS_MESSAGES.description));
  required(path.teacherId, { message: 'Choose a teacher' });
  required(path.start.date, { message: 'Enter a start date' });
  required(path.start.time, { message: 'Enter a start time' });
  validate(path.start.time, ({ value }) =>
    value() && Number(value().slice(3, 5)) % 5 !== 0 ? { kind: 'step', message: CLASS_MESSAGES.timeStep } : null,
  );
  required(path.durationMinutes, { message: 'Choose how long the class is' });
  required(path.capacity, { message: 'Enter the capacity' });
  validate(path.capacity, ({ value }) => {
    const text = value().trim();
    if (!text) return null;
    return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 30
      ? null
      : { kind: 'range', message: CLASS_MESSAGES.capacity };
  });
  maxLength(path.price, 12, { message: CLASS_MESSAGES.price });
  validate(path.price, ({ value }) => {
    const text = value().trim();
    if (!text) return null;
    if (!PRICE.test(text)) return { kind: 'pattern', message: CLASS_MESSAGES.price };
    return Number(text.replace(/^\$\s*/, '')) <= 999.99 ? null : { kind: 'range', message: CLASS_MESSAGES.priceRange };
  });
});

/** Counts what the server counts: characters of the trimmed value, not UTF-16 units. */
function lengthError(value: string, min: number, max: number, message: string) {
  if (!value) return null;
  const length = textLength(value.trim());
  return length >= min && length <= max ? null : { kind: 'length', message };
}

export function toClassInput(model: ClassFormModel): ClassInput {
  const price = model.price.trim().replace(/^\$\s*/, '');
  return {
    title: model.title.trim(),
    description: model.description.trim(),
    startLocal: `${model.start.date}T${model.start.time.slice(0, 5)}`,
    durationMinutes: Number(model.durationMinutes),
    teacherId: model.teacherId,
    capacity: Number(model.capacity.trim()),
    priceUsd: price ? Number(price).toFixed(2) : null,
  };
}

/** The form's text for a class the server holds. */
export function toClassModel(item: StaffClass): ClassFormModel {
  return {
    title: item.title,
    description: item.description,
    start: { date: item.startLocal.slice(0, 10), time: item.startLocal.slice(11, 16) },
    durationMinutes: String(item.durationMinutes),
    teacherId: item.teacherId,
    capacity: String(item.capacity),
    price: item.priceUsd ? item.priceUsd.replace(/\.00$/, '') : '',
  };
}

export const FIELD_LABELS = {
  title: 'Title',
  description: 'Description',
  start: 'Date and start time',
  durationMinutes: 'Length',
  teacherId: 'Teacher',
  capacity: 'Capacity',
  price: 'Price',
} as const;

export type FieldKey = keyof typeof FIELD_LABELS;
const FIELD_KEYS = Object.keys(FIELD_LABELS) as FieldKey[];

/** A value as the server would get it, so that "45" and "45.00" are the same price. */
function sent(model: ClassFormModel, key: FieldKey): string {
  const input = toClassInput(model);
  const value = {
    title: input.title,
    description: input.description,
    start: input.startLocal,
    durationMinutes: input.durationMinutes,
    teacherId: input.teacherId,
    capacity: input.capacity,
    price: input.priceUsd,
  }[key];
  return String(value);
}

export function sameClass(first: ClassFormModel, second: ClassFormModel): boolean {
  return FIELD_KEYS.every((key) => sent(first, key) === sent(second, key));
}

export interface StaleMerge {
  readonly model: ClassFormModel;
  /** Fields that now show what someone else saved. */
  readonly updated: readonly FieldKey[];
  /** Fields both changed, differently: the person's own entry is shown. */
  readonly conflicting: readonly FieldKey[];
  /** Fields that hold what this person sent earlier; the form shows what they have entered since. */
  readonly sentEarlier: readonly FieldKey[];
  /** Fields this person sent, which the class does not hold: that save never arrived, or was undone since. */
  readonly notHeld: readonly FieldKey[];
  /** The class is time-locked by now, and a time or length the person had entered was replaced. */
  readonly putBack: boolean;
  /** What moved the class on: this person's own save, somebody else, or nothing that shows in a field. */
  readonly cause: 'own' | 'other' | 'unseen';
}

/** What can no longer be changed once someone is booked (FR-60). */
const LOCKABLE: readonly FieldKey[] = ['start', 'durationMinutes'];

/**
 * The entries of a stale edit (412): what the person changed is kept, everything else takes the newer version, so that
 * saving again doesn't quietly undo someone else's change. On a time-locked class the time and length are theirs.
 *
 * `earlier` holds the entries sent before with no usable answer, any of which may have been saved. It is compared field
 * by field (OI-G5): a field changed since one of them was sent counts as changed (also when it was put back), and a
 * value the class holds that was sent is not called someone else's.
 */
export function mergeStale(
  base: ClassFormModel,
  mine: ClassFormModel,
  theirs: ClassFormModel,
  timeLocked = false,
  earlier: readonly ClassFormModel[] = [],
): StaleMerge {
  const model = structuredClone(mine);
  const updated: FieldKey[] = [];
  const conflicting: FieldKey[] = [];
  const sentEarlier: FieldKey[] = [];
  const notHeld: FieldKey[] = [];
  let putBack = false;
  let someoneElse = false;
  const takeTheirs = (key: FieldKey) => Object.assign(model, { [key]: structuredClone(theirs[key]) });
  for (const key of FIELD_KEYS) {
    const now = sent(theirs, key);
    const moved = now !== sent(base, key);
    const own = moved && earlier.some((edit) => sent(edit, key) === now);
    someoneElse ||= moved && !own;
    const differ = sent(mine, key) !== now;
    if (timeLocked && LOCKABLE.includes(key)) {
      takeTheirs(key);
      if (moved && !own) updated.push(key);
      putBack ||= differ && sent(mine, key) !== sent(base, key);
      continue;
    }
    if (!differ) continue;
    if (![base, ...earlier].some((edit) => sent(edit, key) !== sent(mine, key))) {
      takeTheirs(key);
      updated.push(key);
    } else if (own) sentEarlier.push(key);
    else if (moved) conflicting.push(key);
    else if (earlier.some((edit) => sent(edit, key) !== now)) notHeld.push(key);
  }
  const ownSave = !sameClass(theirs, base) && earlier.some((edit) => sameClass(edit, theirs));
  const cause = ownSave ? 'own' : someoneElse ? 'other' : 'unseen';
  return { model, updated, conflicting, sentEarlier, notHeld, putBack, cause };
}
