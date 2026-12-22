# ADR-008: Passwords over bcrypt's 72 bytes are pre-hashed, under their own encoder id

- **Status:** accepted
- **Date:** 2026-12-22
- **Requirements:** FR-22, NFR-10; AC-03.2. Refines `architecture.md` "Passwords: delegating encoder (bcrypt)".

## Context
- The policy allows 15 to 64 characters, counted as Unicode code points, with no composition rules.
- bcrypt takes at most 72 bytes of input, and Spring Security refuses to hash more. 64 code points are up to 256 bytes in UTF-8, so a 39-character Cyrillic passphrase or 20 emoji passed the policy and then failed with a 500 (increment 0a review, M-2).

## Decision
`common.security.LongPasswordEncoder` wraps the delegating encoder:

| Password (UTF-8) | Stored as |
|---|---|
| up to 72 bytes | `{bcrypt}` hash of the password, as before |
| over 72 bytes | `{bcrypt-sha256}` bcrypt hash of base64(SHA-256(password)) |

- Verification follows the stored id, so existing `{bcrypt}` hashes keep verifying and are not re-hashed.
- base64 gives 44 ASCII characters: under the limit and with no NUL byte, which would end bcrypt's input early. Nothing is truncated.
- A password over 72 bytes checked against a `{bcrypt}` hash (the dummy hash for unknown accounts included) does not match, and costs one bcrypt comparison like any wrong password (FR-16).
- No new dependency.

## Consequences
- The stored form tells someone who holds the database that a password is longer than 72 bytes. That helps an attacker very little.
- The pre-hash is unsalted SHA-256 inside salted bcrypt. The known weakness of that construction ("password shucking", OWASP Password Storage Cheat Sheet) needs a leaked plain SHA-256 of the same password, and applies only to passwords over 72 bytes. A keyed pre-hash (HMAC with a pepper) would close it but adds a secret to manage; not worth it for the pilot.
- A later move to another algorithm goes through the same `{id}` mechanism (rehash at sign-in).

## Alternatives considered
- **Lower the maximum to 72 bytes:** contradicts FR-22 and NFR-10 (at least 64 characters).
- **Pre-hash every password:** changes the form of every hash for no gain.
- **Argon2id:** needs BouncyCastle, a new dependency, and departs from the approved architecture.
