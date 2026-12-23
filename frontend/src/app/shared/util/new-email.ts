/**
 * An address the app will store (contract `NewEmail`, CR-1): ASCII only, and a domain with a dot and at least two
 * characters after the last one. Addresses typed to sign in or to ask for a link are not held to this.
 */
export const NEW_EMAIL = /^[!-?A-~]+@([A-Za-z0-9-]+\.)+[A-Za-z0-9-]{2,}$/;
