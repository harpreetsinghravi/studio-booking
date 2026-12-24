import { expect, request as playwrightRequest } from '@playwright/test';
import { post, TEST_PASSWORD, uniqueEmail } from './api';
import { linkIn, newestMailTo, type EmailedLink } from './mailpit';

export interface Customer {
  name: string;
  email: string;
}

/** Signs up through the API, as the form does. Unconfirmed, and without a password, until the link is used. */
export async function signedUpCustomer(baseURL: string, email = uniqueEmail('eve'), name = 'Eve Novak') {
  const api = await playwrightRequest.newContext({ baseURL });
  try {
    await post(api, '/auth/sign-up', { name, email, adultConfirmed: true }, 201);
  } finally {
    await api.dispose();
  }
  return { name, email } satisfies Customer;
}

/** The newest sign-up link sent to the address, other than the ones already known. */
export async function signUpLink(email: string, ...known: string[]): Promise<EmailedLink> {
  const mail = await newestMailTo(email, (candidate) => {
    // A reset link opens the same page: the subject says which one this is.
    return candidate.subject.startsWith('Choose your password') && !known.includes(linkIn(candidate).token);
  });
  const link = linkIn(mail);
  expect(link.path).toMatch(/^\/set-password#token=/);
  return link;
}

/** An Active customer: signed up, and a password chosen through the link from the email. */
export async function activeCustomer(
  baseURL: string,
  name = 'Ana Ruiz',
  email = uniqueEmail('ana'),
): Promise<Customer> {
  const customer = await signedUpCustomer(baseURL, email, name);
  const { token } = await signUpLink(customer.email);
  const api = await playwrightRequest.newContext({ baseURL });
  try {
    await post(api, '/auth/password-sets', { token, newPassword: TEST_PASSWORD }, 204);
  } finally {
    await api.dispose();
  }
  return customer;
}
