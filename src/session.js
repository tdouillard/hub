/* Decides what the page shows when it loads, from the stored hub session.
   Returns one of:
     { view: 'signin', email, expired }   no session, or it could not be renewed (email is pre-filled)
     { view: 'mfa', email, factor }       password accepted, second factor still to answer
     { view: 'home', offline }            signed in; offline=true when the sign-in service could not be reached */
export async function resolveSession(client) {
  if (!client.session) return { view: 'signin', email: '', expired: false };
  const email = client.email;
  const unreachable = (e) => e.status === 0 || e.status >= 500;
  try {
    await client.accessToken();
    // The claims (app_access) are written when a token is issued: a rule granted since the sign-in is missing from the stored
    // token until it expires. A fresh token on every load makes the page, and the consent decision, follow the current rules.
    await client.refresh();
  } catch (e) {
    if (unreachable(e)) return { view: 'home', offline: true };
    client.forgetSession();
    return { view: 'signin', email, expired: true };
  }
  if (client.aal !== 'aal2') {
    try {
      const factor = await client.mfaFactor();
      if (factor) return { view: 'mfa', email: client.email, factor };
    } catch (e) {
      if (unreachable(e)) return { view: 'home', offline: true };
      client.forgetSession();
      return { view: 'signin', email, expired: true };
    }
  }
  return { view: 'home', offline: false };
}
