// Milestone 1: confirm the site and the API are both deployed.

async function checkApi() {
  const el = document.getElementById('api-status');
  try {
    const res = await fetch('/api/health', { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    el.textContent = data.ok ? 'API is up ✓' : 'API answered, but not OK';
    el.classList.add(data.ok ? 'ok' : 'error');
  } catch (err) {
    el.textContent = `API not reachable (${err.message})`;
    el.classList.add('error');
  }
}

checkApi();
