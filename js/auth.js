/**
 * auth.js
 * Supabase email/password login. Shows a sign-in overlay until there is a
 * session, then reveals #app-content and fires `trackro:signed-in` on
 * document, which each page script waits for before loading any data.
 *
 * The overlay is only UI. What actually protects the data is the RLS policies
 * in supabase/schema.sql, which limit every query to the user's own rows.
 */
const AUTH_MODES = {
  signin: {
    submit: 'Sign in', email: true, password: 'current-password',
    links: [['signup', 'Create account'], ['reset', 'Forgot password?']],
  },
  signup: {
    submit: 'Create account', email: true, password: 'new-password',
    links: [['signin', 'I have an account']],
  },
  reset: {
    submit: 'Email me a reset link', email: true, password: null,
    links: [['signin', 'Back to sign in']],
  },
  newpass: {
    submit: 'Save new password', email: false, password: 'new-password',
    links: [],
  },
};

let appStarted = false;

function startApp(session) {
  if (appStarted) return;
  appStarted = true;

  document.getElementById('lock-screen')?.remove();
  document.getElementById('app-content').style.display = '';
  renderAccount(session.user.email);
  document.dispatchEvent(new CustomEvent('trackro:signed-in'));
}

function renderAccount(email) {
  const el = document.createElement('div');
  el.className = 'account';
  el.innerHTML = `
    <span class="account-email"></span>
    <button type="button" class="btn-tiny">Sign out</button>
  `;
  el.querySelector('.account-email').textContent = email;
  // 'local' signs out this device only; the SIGNED_OUT handler reloads the page.
  el.querySelector('button').addEventListener('click', () => supabaseClient.auth.signOut({ scope: 'local' }));
  document.querySelector('.app-header').appendChild(el);
}

function showAuthScreen(initialMode) {
  const overlay = document.createElement('div');
  overlay.id = 'lock-screen';
  overlay.innerHTML = `
    <form class="lock-card">
      <h1>Trackro</h1>
      <input type="email" id="auth-email" placeholder="Email" aria-label="Email" autocomplete="email" required />
      <input type="password" id="auth-password" aria-label="Password" required />
      <button type="submit" class="btn-primary" id="auth-submit" style="width:100%"></button>
      <div class="lock-links" id="auth-links"></div>
      <div class="lock-error" id="auth-message" role="status"></div>
    </form>
  `;
  document.body.appendChild(overlay);

  const form = overlay.querySelector('form');
  const email = overlay.querySelector('#auth-email');
  const password = overlay.querySelector('#auth-password');
  const submit = overlay.querySelector('#auth-submit');
  const links = overlay.querySelector('#auth-links');
  const message = overlay.querySelector('#auth-message');
  let mode;

  function say(text, ok = false) {
    message.textContent = text;
    message.style.color = ok ? 'var(--teal)' : '';
  }

  function setMode(next) {
    mode = next;
    const m = AUTH_MODES[mode];
    email.style.display = m.email ? '' : 'none';
    email.disabled = !m.email;
    password.style.display = m.password ? '' : 'none';
    password.disabled = !m.password;
    password.autocomplete = m.password || 'off';
    password.placeholder = mode === 'newpass' ? 'New password' : 'Password';
    password.value = '';
    submit.textContent = m.submit;
    links.innerHTML = m.links
      .map(([key, label]) => `<button type="button" data-mode="${key}">${label}</button>`)
      .join('');
    say('');
  }

  links.addEventListener('click', (e) => {
    if (e.target.dataset.mode) setMode(e.target.dataset.mode);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    say('');
    submit.disabled = true;
    try {
      await submitAuth();
    } catch (err) {
      say(err.message || 'Something went wrong. Try again.');
    } finally {
      submit.disabled = false;
    }
  });

  async function submitAuth() {
    const auth = supabaseClient.auth;
    const address = email.value.trim();
    const here = window.location.origin + window.location.pathname;

    if (mode === 'reset') {
      const { error } = await auth.resetPasswordForEmail(address, { redirectTo: here });
      if (error) throw error;
      say('If that account exists, a reset link is on its way.', true);
      return;
    }

    if (mode === 'newpass') {
      const { error } = await auth.updateUser({ password: password.value });
      if (error) throw error;
      const { data } = await auth.getSession();
      startApp(data.session);
      return;
    }

    const { data, error } = mode === 'signup'
      ? await auth.signUp({ email: address, password: password.value, options: { emailRedirectTo: here } })
      : await auth.signInWithPassword({ email: address, password: password.value });
    if (error) throw error;

    if (data.session) {
      startApp(data.session);
    } else {
      setMode('signin');
      say('Check your email to confirm your account, then sign in.', true);
    }
  }

  setMode(initialMode);
}

document.addEventListener('DOMContentLoaded', async () => {
  // Covers the sign-out button, other tabs signing out, and expired sessions.
  // Reloading clears the previous user's data from the page.
  supabaseClient.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && appStarted) window.location.reload();
  });

  const { data } = await supabaseClient.auth.getSession();
  if (data.session && IS_PASSWORD_RECOVERY) showAuthScreen('newpass');
  else if (data.session) startApp(data.session);
  else showAuthScreen('signin');
});
