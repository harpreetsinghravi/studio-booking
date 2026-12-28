import type { AttendanceValue } from '../../api/types.gen';

export const attendanceWord = (value: AttendanceValue | null): string =>
  value === 'ATTENDED' ? 'Attended' : value === 'NO_SHOW' ? 'No-show' : 'Not marked';
