export const token = {
  get: () => sessionStorage.getItem('token'),
  set: (t) => (t ? sessionStorage.setItem('token', t) : sessionStorage.removeItem('token')),
};

async function call(path, method = 'GET', body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token.get() && { Authorization: `Bearer ${token.get()}` }) },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401 && path !== '/auth/login') { token.set(null); location.reload(); }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Request failed (${res.status})`);
  return res;
}
export const get = async (p) => (await call(p)).json();
export const send = async (p, method, body) => (await call(p, method, body)).json();
export async function download(path, name) {
  const url = URL.createObjectURL(await (await call(path)).blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
