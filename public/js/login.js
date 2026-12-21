// Page « Connexion ».

const $ = id => document.getElementById(id);

function next() {
  const s = new URLSearchParams(location.search).get('suite');
  return s && /^\/(?!\/)[A-Za-z0-9/_-]*$/.test(s) && s !== '/connexion' ? s : '/casino';
}

$('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  $('login-err').textContent = '';
  const btn = e.submitter;
  if (btn) btn.disabled = true;
  try {
    const r = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: $('login-user').value, password: $('login-pass').value })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Connexion impossible.');
    location.href = d.user.mustChange ? '/compte' : next();
  } catch (err) {
    $('login-err').textContent = err.message;
    $('login-pass').select();
  } finally {
    if (btn) btn.disabled = false;
  }
});

$('login-user').focus();
