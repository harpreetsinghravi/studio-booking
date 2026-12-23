import { NEW_EMAIL } from './new-email';

// The contract's `NewEmail` pattern, with the cases of the dev plan (1a-fix, D3).
describe('NEW_EMAIL', () => {
  it.each(['x@b', 'x@localhost', 'x@example.', 'x@.com', 'x@example.c', 'ana@bücher.example', 'aña@example.com'])(
    'refuses %s',
    (address) => expect(NEW_EMAIL.test(address)).toBe(false),
  );

  it.each(['x@example.com', 'x@mail.example.co.uk', 'ana+1@example.com', 'ana@xn--bcher-kva.example'])(
    'accepts %s',
    (address) => expect(NEW_EMAIL.test(address)).toBe(true),
  );
});
