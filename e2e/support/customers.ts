import { expect, request as playwrightRequest } from '@playwright/test';
import { post, TEST_PASSWORD, uniqueEmail } from './api';
import { linkIn, newestMailTo, type EmailedLink } from './mailpit';

export interface Customer {
  name: string;
  email: string;
}

/** Creates a customer account through the API, as the sign-up form does. Unconfirmed until its link is used. */
export async function signedUpCustomer(baseURL: string, email = uniqueEmail('eve'), name = 'Eve Novak') {
  const api = await playwrightRequest.newContext({ baseURL });
  try {
    await post(api, '/auth/sign-up', { name, email, password: TEST_PASSWORD, adultConfirmed: true }, 201);
  } finally {
    await api.dispose();
  }
  return { name, email } satisfies Customer;
}

/** The newest confirmation link sent to the address, other than the ones already known. */
export async function confirmationLink(email: string, ...known: string[]): Promise<EmailedLink> {
  const mail = await newestMailTo(email, (candidate) => {
    const match = candidate.text.match(/\/confirm-email#token=([A-Za-z0-9._~-]+)/);
    return !!match && !known.includes(match[1]!);
  });
  const link = linkIn(mail);
  expect(link.path).toMatch(/^\/confirm-email#token=/);
  return link;
}

/** An Active customer: signed up, and the link from the email used. */
export async function activeCustomer(baseURL: string, name = 'Ana Ruiz'): Promise<Customer> {
  const customer = await signedUpCustomer(baseURL, uniqueEmail('ana'), name);
  const { token } = await confirmationLink(customer.email);
  const api = await playwrightRequest.newContext({ baseURL });
  try {
    await post(api, '/auth/email-confirmations', { token }, 200);
  } finally {
    await api.dispose();
  }
  return customer;
}
