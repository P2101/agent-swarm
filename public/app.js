const connectButton = document.querySelector('#connect-button');
const connectCta = document.querySelector('#connect-cta');
const refreshButton = document.querySelector('#refresh-button');
const banner = document.querySelector('#demo-banner');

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

connectButton.addEventListener('click', async () => {
  if (!connected) { window.location.href = '/auth/sorare'; return; }
  await fetch('/api/logout', { method: 'POST' });
  window.location.reload();
});
connectCta.addEventListener('click', () => { window.location.href = '/auth/sorare'; });
refreshButton.addEventListener('click', async () => {
  refreshButton.classList.add('spinning');
  await loadSession();
  document.querySelector('#updated-at').textContent = 'Actualizado ahora';
  window.setTimeout(() => refreshButton.classList.remove('spinning'), 450);
});
document.querySelector('#dismiss-demo').addEventListener('click', () => banner.remove());
loadSession();
