'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const request = async (path, options = {}) => {
    const response = await fetch('/api' + path, {
      ...options, headers: { 'Content-Type': 'application/json', ...options.headers },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) throw Object.assign(new Error('Preview API error'), { status: response.status });
    return response.json();
  };
  const client = window.ZOVRO_CREATE_PASSWORDLESS_CLIENT(request, window.ZOVRO_PASSWORDLESS_INPUT);
  const phoneForm = byId('phone-form'), codeForm = byId('code-form'), account = byId('account');
  const notice = byId('notice'), phone = byId('phone'), code = byId('code');
  let challenge = null, busy = false;
  function show(view) {
    for (const node of [phoneForm, codeForm, account]) node.hidden = node !== view;
    notice.textContent = '';
  }
  async function run(form, action, failure) {
    if (busy) return;
    const submit = form.querySelector('button[type="submit"]');
    busy = submit.disabled = true;
    form.setAttribute('aria-busy', 'true');
    notice.textContent = '';
    try { await action(); }
    catch (error) { notice.textContent = failure(error); }
    finally { busy = submit.disabled = false; form.removeAttribute('aria-busy'); }
  }
  function showAccount(user) {
    challenge = null;
    code.value = '';
    byId('role').textContent = 'Demo account role: ' + user.role;
    show(account);
    byId('account-heading').focus();
  }
  phoneForm.addEventListener('submit', event => {
    event.preventDefault();
    void run(phoneForm, async () => {
      ({ challenge } = await client.start(phone.value));
      show(codeForm);
      code.focus();
    }, error => error.status === 429 ? 'Please wait before requesting another code.' : 'Could not send a code. Check your phone number and try again.');
  });
  codeForm.addEventListener('submit', event => {
    event.preventDefault();
    void run(codeForm, async () => {
      const { token } = await client.verify(challenge, code.value);
      const { user } = await request('/preview/session', { method:'POST', headers:{ Authorization:'Bearer '+token } });
      showAccount(user);
    }, error => error.status === 401 ? 'That code did not work. Check it or request a new one.' : 'Could not sign in. Try again.');
  });
  byId('change-phone').addEventListener('click', () => {
    if (busy) return;
    challenge = null;
    code.value = '';
    show(phoneForm);
    phone.focus();
  });
  byId('browse').addEventListener('click', () => { byId('services').hidden = false; });
  request('/preview/session').then(({ user }) => showAccount(user)).catch(() => { show(phoneForm); phone.focus(); });
})();
