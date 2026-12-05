/* The sign-in card: email and password, then the second factor when the account has one (TOTP).
   Shared by the home page (index.html) and the consent page (oauth/consent/index.html). The card is rendered into
   the given container, so each page only needs an empty element. */

import { emailOk, setFieldError } from './ui.js';
import { applyI18n } from './i18n.js';
import { paintIcons } from './icons.js';

const TEMPLATE = `
  <div class="card signin__form" data-role="form">
    <div class="field">
      <label for="si-email" data-i18n="email"></label>
      <input class="input" id="si-email" name="email" type="email" autocomplete="email" placeholder="name@example.com" aria-describedby="si-email-err" data-role="email">
      <p class="field-error" id="si-email-err" data-role="email-err" hidden><span data-icon="alert"></span><span data-i18n="emailErr"></span></p>
    </div>
    <div class="field">
      <label for="si-password" data-i18n="password"></label>
      <input class="input" id="si-password" name="password" type="password" autocomplete="current-password" aria-describedby="si-pw-err" data-role="password">
      <p class="field-error" id="si-pw-err" data-role="pw-err" hidden><span data-icon="alert"></span><span data-role="pw-err-text" data-i18n="pwErr"></span></p>
    </div>
    <p class="field-error" data-role="form-err" hidden><span data-icon="alert"></span><span data-role="form-err-text"></span></p>
    <button class="btn btn--primary btn--block btn--tall" type="button" data-role="submit"><span data-icon="lock"></span><span data-role="submit-label" data-i18n="signin"></span></button>
  </div>
  <div class="card signin__form mfa-step" data-role="mfa" hidden>
    <h2 class="sheet__title" data-i18n="mfaTitle"></h2>
    <p class="sheet__body" data-i18n="mfaBody"></p>
    <div class="field">
      <label for="si-code" data-i18n="mfaCode"></label>
      <input class="input" id="si-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" data-role="code" aria-describedby="si-code-err">
      <p class="field-error" id="si-code-err" data-role="code-err" hidden><span data-icon="alert"></span><span data-i18n="mfaErr"></span></p>
    </div>
    <div class="mfa-step__actions">
      <button class="btn" type="button" data-role="mfa-cancel" data-i18n="cancel"></button>
      <button class="btn btn--primary" type="button" data-role="mfa-verify"><span data-role="mfa-verify-label" data-i18n="mfaVerify"></span></button>
    </div>
  </div>`;

/* Mounts the sign-in card into `root`. `t` is a translator (see i18n.js); `onSignedIn()` runs once the session is complete.
   Returns { setEmail(email), refresh(), startMfa(factor) }. `refresh()` re-applies the text after a language change. */
export function mountSignIn(root, { client, t, onSignedIn }) {
  root.innerHTML = TEMPLATE;
  paintIcons(root);
  const q = (role) => root.querySelector(`[data-role="${role}"]`);
  const el = {
    form: q('form'), mfa: q('mfa'), email: q('email'), password: q('password'), emailErr: q('email-err'), pwErr: q('pw-err'),
    pwErrText: q('pw-err-text'), formErr: q('form-err'), formErrText: q('form-err-text'), submit: q('submit'), submitLabel: q('submit-label'),
    code: q('code'), codeErr: q('code-err'), mfaCancel: q('mfa-cancel'), mfaVerify: q('mfa-verify'), mfaVerifyLabel: q('mfa-verify-label'),
  };
  let challengeId = '';
  let factorId = '';
  let busy = false;

  const formError = (message) => {
    el.formErrText.textContent = message || '';
    el.formErr.hidden = !message;
  };
  const failure = (e) => (e.status === 0 ? t('errNetwork') : t('errGeneric'));

  function paintText() {
    applyI18n(t, root);
    el.submitLabel.textContent = busy ? t('signingIn') : t('signin');
    el.mfaVerifyLabel.textContent = t('mfaVerify');
    paintIcons(root);
  }

  function setBusy(value) {
    busy = value;
    el.submit.disabled = value;
    el.submitLabel.textContent = value ? t('signingIn') : t('signin');
  }

  async function submit() {
    formError('');
    const email = el.email.value.trim();
    const password = el.password.value;
    const emailBad = !emailOk(email);
    const passwordBad = !password;
    setFieldError(el.email, el.emailErr, emailBad);
    setFieldError(el.password, el.pwErr, passwordBad);
    if (emailBad) { el.email.focus(); return; }
    if (passwordBad) { el.password.focus(); return; }

    setBusy(true);
    try {
      await client.signIn(email, password);
    } catch (e) {
      setBusy(false);
      if (e.code === 'invalid_credentials' || e.status === 400) {
        el.pwErrText.textContent = t('errInvalid');
        setFieldError(el.password, el.pwErr, true);
        el.password.select();
      } else {
        formError(failure(e));
      }
      return;
    }
    el.password.value = '';

    let factor = null;
    try {
      factor = await client.mfaFactor();
    } catch (e) {
      // Without knowing whether a second factor is needed, the one-factor session must not be kept.
      client.forgetSession();
      setBusy(false);
      formError(failure(e));
      return;
    }
    setBusy(false);
    if (factor) { await startMfa(factor); return; }
    onSignedIn();
  }

  async function startMfa(factor) {
    factorId = factor.id;
    formError('');
    el.form.hidden = true;
    el.mfa.hidden = false;
    el.code.value = '';
    setFieldError(el.code, el.codeErr, false);
    try {
      challengeId = (await client.mfaChallenge(factorId)).id;
    } catch (e) {
      el.codeErr.lastElementChild.textContent = failure(e);
      setFieldError(el.code, el.codeErr, true);
      return;
    }
    el.code.focus();
  }

  async function verify() {
    const code = el.code.value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) {
      el.codeErr.lastElementChild.textContent = t('mfaErr');
      setFieldError(el.code, el.codeErr, true);
      el.code.focus();
      return;
    }
    el.mfaVerify.disabled = true;
    try {
      await client.mfaVerify(factorId, challengeId, code);
      el.mfaVerify.disabled = false;
      onSignedIn();
    } catch (e) {
      el.mfaVerify.disabled = false;
      el.codeErr.lastElementChild.textContent = e.status === 0 ? failure(e) : t('mfaErr');
      setFieldError(el.code, el.codeErr, true);
      el.code.select();
    }
  }

  async function cancelMfa() {
    await client.signOut();
    el.mfa.hidden = true;
    el.form.hidden = false;
    el.password.value = '';
    el.email.focus();
  }

  el.submit.addEventListener('click', submit);
  el.password.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  el.email.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  el.email.addEventListener('blur', () => { if (el.email.value) setFieldError(el.email, el.emailErr, !emailOk(el.email.value)); });
  el.password.addEventListener('blur', () => { if (el.password.value) setFieldError(el.password, el.pwErr, false); });
  el.email.addEventListener('input', () => { if (el.email.getAttribute('aria-invalid') === 'true') setFieldError(el.email, el.emailErr, !emailOk(el.email.value)); });
  el.password.addEventListener('input', () => { if (el.password.getAttribute('aria-invalid') === 'true') setFieldError(el.password, el.pwErr, !el.password.value); });
  el.code.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); verify(); } });
  el.mfaVerify.addEventListener('click', verify);
  el.mfaCancel.addEventListener('click', cancelMfa);

  paintText();

  return {
    setEmail(email) { el.email.value = email || ''; },
    refresh: paintText,
    startMfa,
    focus() { (el.email.value ? el.password : el.email).focus(); },
  };
}
