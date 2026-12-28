import { ApiError } from './api-error';
import { UnconfirmedChange, isOutcomeUnknown, readBack } from './outcome';

describe('unknown outcomes', () => {
  it.each([200, 201, 204])('treats a %i that could not be read as unknown', (status) => {
    expect(isOutcomeUnknown(new ApiError(status, null))).toBe(true);
  });

  it.each([0, 500, 503])('treats %i as unknown', (status) => {
    expect(isOutcomeUnknown(new ApiError(status, null))).toBe(true);
  });

  it.each([400, 409, 422, 429])('treats %i as a refusal and does not read back', async (status) => {
    const error = new ApiError(status, null);
    const read = vi.fn();
    await expect(readBack(error, read)).rejects.toBe(error);
    expect(read).not.toHaveBeenCalled();
  });

  it('answers with what was read', async () => {
    await expect(readBack(new ApiError(0, null), () => Promise.resolve('there'))).resolves.toBe('there');
  });

  it('says so when reading back fails too', async () => {
    const read = () => Promise.reject(new ApiError(0, null));
    await expect(readBack(new ApiError(0, null), read)).rejects.toBeInstanceOf(UnconfirmedChange);
  });
});
