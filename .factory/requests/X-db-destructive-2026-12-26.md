# studio-booking: may an email be marked "skipped"? (X-db-destructive)

**Decide:** one small database change for increment 3b, before it is merged.
**Recommendation:** approve.
**Cost:** $0.

**Why:** if email delivery fails for a while and the class is then cancelled, "You have a seat" could arrive after "Class cancelled", and somebody might turn up. The app now skips an email that is no longer true, and the database needs a word for that: `SKIPPED`.

**What it does:** `V202612251020` replaces two rules on the email table with wider ones. Everything allowed before stays allowed. No row is changed or deleted. Only test databases on this Mac exist.

**Why you are asked:** the approved data model says that every later DROP needs this approval. Replacing a rule drops the old one first. The plan for 3b had no database change.

**If you refuse:** the change and the skipping are taken out again. An outdated email can then arrive in the rare case above.

**Look at:** `backend/src/main/resources/db/migration/V202612251020*` on the branch `slice-3b/closing-and-cancelling` (pull request #20), eight lines

**Run:** `/factory-approve studio-booking X-db-destructive`
