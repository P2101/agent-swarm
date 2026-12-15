const connectButton = document.querySelector('#connect-button');
const connectCta = document.querySelector('#connect-cta');
const refreshButton = document.querySelector('#refresh-button');
const banner = document.querySelector('#demo-banner');
const loginDialog = document.querySelector('#login-dialog');
const loginForm = document.querySelector('#login-form');
const loginError = document.querySelector('#login-error');
const loginEmail = document.querySelector('#login-email');
const loginPassword = document.querySelector('#login-password');
const loginOtp = document.querySelector('#login-otp');
let otpChallenge = '';
let connected = false;

function showConnected(user) {
  connected = true;
  const name = user?.nickname || user?.slug || 'Cuenta Sorare';
  document.querySelector('#connection-dot').style.background = '#b5f25a';
  document.querySelector('#connection-title').textContent = 'Sorare conectado';
  document.querySelector('#connection-copy').textContent = 'Perfil sincronizado';
  document.querySelector('#profile-name').textContent = name;
  document.querySelector('#profile-sub').textContent = 'Conectado · solo lectura';
  document.querySelector('#avatar').textContent = name.slice(0, 2).toUpperCase();
  connectButton.querySelector('.profile-more').textContent = '↪';
  connectButton.title = 'Desconectar Sorare';
  connectCta.innerHTML = '<span>✓</span> Sorare conectado';
  connectCta.disabled = true;
  banner.querySelector('strong').textContent = 'Cuenta conectada';
  banner.querySelector('span:not(.demo-icon)').textContent = 'Perfil sincronizado. Las cifras de rendimiento siguen siendo datos de muestra hasta conectar las consultas de jugadores y partidos.';
}

async function loadSession() {
  try {
    const response = await fetch('/api/session');
    const session = await response.json();
    if (session.connected) showConnected(session.user);
    if (session.expired) document.querySelector('#connection-copy').textContent = 'Sesión caducada · vuelve a conectar';
  } catch { /* The preview can still be viewed when the API is offline. */ }
}

function openLogin() {
  if (connected) return;
  loginError.hidden = true;
  loginDialog.showModal();
  loginEmail.focus();
}

connectButton.addEventListener('click', async () => {
  if (!connected) { openLogin(); return; }
  await fetch('/api/logout', { method: 'POST' });
  window.location.reload();
});
connectCta.addEventListener('click', openLogin);
document.querySelector('#login-close').addEventListener('click', () => loginDialog.close());
loginDialog.addEventListener('click', (event) => { if (event.target === loginDialog) loginDialog.close(); });

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = document.querySelector('#login-submit');
  const email = loginEmail.value.trim();
  loginError.hidden = true;
  submit.disabled = true;
  submit.textContent = otpChallenge ? 'Verificando…' : 'Conectando…';
  try {
    let payload;
    if (otpChallenge) {
      payload = { email, otpSessionChallenge: otpChallenge, otpAttempt: loginOtp.value.trim() };
    } else {
      if (!window.bcrypt?.hash) throw new Error('No se pudo cargar el módulo bcrypt local.');
      const saltResponse = await fetch(`/api/sorare/salt?email=${encodeURIComponent(email)}`);
      const saltData = await saltResponse.json();
      if (!saltResponse.ok) throw new Error(saltData.error || 'No se pudo iniciar sesión.');
      const password = loginPassword.value;
      const passwordHash = await window.bcrypt.hash(password, saltData.salt);
      loginPassword.value = '';
      payload = { email, passwordHash };
    }
    const response = await fetch('/api/sorare/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Sorare no aceptó el inicio de sesión.');
    if (result.otpRequired) {
      otpChallenge = result.challenge;
      document.querySelector('#password-fields').hidden = true;
      loginPassword.required = false;
      document.querySelector('#otp-fields').hidden = false;
      loginOtp.required = true;
      loginOtp.focus();
      submit.textContent = 'Verificar código';
      return;
    }
    otpChallenge = '';
    loginForm.reset();
    document.querySelector('#password-fields').hidden = false;
    document.querySelector('#otp-fields').hidden = true;
    loginPassword.required = true;
    loginOtp.required = false;
    loginDialog.close();
    showConnected(result.user);
  } catch (error) {
    loginPassword.value = '';
    loginError.textContent = error.message || 'No se pudo conectar con Sorare.';
    loginError.hidden = false;
  } finally {
    submit.disabled = false;
    if (!otpChallenge) submit.textContent = 'Continuar con Sorare';
  }
});

refreshButton.addEventListener('click', async () => {
  refreshButton.classList.add('spinning');
  await loadSession();
  document.querySelector('#updated-at').textContent = 'Actualizado ahora';
  window.setTimeout(() => refreshButton.classList.remove('spinning'), 450);
});
document.querySelector('#dismiss-demo').addEventListener('click', () => banner.remove());
loadSession();
