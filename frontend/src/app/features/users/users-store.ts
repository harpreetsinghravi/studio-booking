import { Service } from '@angular/core';
import { getUserResource, listUsersResource } from '../../api/@angular/common.gen';
import { createUser, updateUser } from '../../api/sdk.gen';
import type { CreateUserRequest, ListUsersData, UpdateUserRequest, User } from '../../api/types.gen';
import { unwrap } from '../../core/http/api-error';

export type UserQuery = NonNullable<ListUsersData['query']>;

/** The only building block in this feature that talks to the API (architecture.md §2). */
@Service()
export class UsersStore {
  /** Reactive page of users for a query. Call from an injection context (component field initializer). */
  list(query: () => UserQuery) {
    return listUsersResource(() => ({ query: query() }));
  }

  /** Reactive single user (value + ETag header) for an id; idle while id is undefined. */
  one(id: () => string | undefined) {
    return getUserResource(() => {
      const userId = id();
      return userId ? { path: { id: userId } } : undefined;
    });
  }

  create(body: CreateUserRequest): Promise<{ data: User; etag: string | null }> {
    return unwrap(createUser({ body }));
  }

  update(id: string, etag: string, body: UpdateUserRequest): Promise<{ data: User; etag: string | null }> {
    return unwrap(updateUser({ path: { id }, headers: { 'If-Match': etag }, body }));
  }
}
