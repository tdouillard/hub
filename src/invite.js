/* Invitation links: written by Manage access (admin.js), read by the invitation page (welcome.js). Pure functions. */

export const PASSWORD_MIN = 8;

/* The token is in the fragment, which browsers never send to a server. */
export function inviteLink(origin, { token, email }) {
  return `${origin}/welcome/#${new URLSearchParams({ token, email })}`;
}

/* { token, email } from location.hash, or null without a token. */
export function readInvite(hash) {
  const params = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
  const token = params.get('token');
  return token ? { token, email: params.get('email') ?? '' } : null;
}
