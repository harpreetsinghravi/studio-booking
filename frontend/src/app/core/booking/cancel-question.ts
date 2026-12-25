import type { ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { studioParts } from '../../shared/util/studio-date';

/** "Tue 12 Jan", in studio time. */
export function shortStudioDay(value: string): string {
  const { weekday, day, month } = studioParts(value);
  return `${weekday} ${day} ${month}`;
}

/** SCR-08 and SCR-02: the question before a customer's cancellation. */
export function cancelQuestion(title: string, startAt: string): ConfirmDialogData {
  return {
    title: `Cancel your booking for ${title} on ${shortStudioDay(startAt)}?`,
    message: 'Your seat will go to someone else.',
    confirmLabel: 'Cancel booking',
    cancelLabel: 'Keep my seat',
    destructive: true,
  };
}
