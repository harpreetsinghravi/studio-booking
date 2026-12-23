import { maxLength, required, schema, validate } from '@angular/forms/signals';
import type { ClassInput } from '../../api/types.gen';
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
