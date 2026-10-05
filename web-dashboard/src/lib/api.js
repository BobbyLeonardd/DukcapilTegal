const API_URL = import.meta.env.VITE_API_URL || '/api';

export async function apiFetch(path, options = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!res.ok) {
    // PATCH /auth/me returns 401 when the CURRENT password is wrong. That is a form error,
    // not an expired session, so it must not trigger a global logout/redirect.
    const isAuthMePath = path.startsWith('/auth/me');
    if (res.status === 401 && typeof window !== 'undefined' && !isAuthMePath && !window.location.pathname.startsWith('/login')) {
      clearToken();
      window.location.href = '/login';
      throw new Error('Sesi berakhir, silakan masuk kembali');
    }
    const err = await res.json().catch(() => ({ error: 'Permintaan gagal' }));
    const e = new Error(err.error || `HTTP ${res.status}`);
    // Status disimpan agar pemanggil bisa membedakan 404/403 dari kegagalan jaringan.
    e.status = res.status;
    throw e;
  }

  return res.json();
}

export function setToken(token) {
  if (typeof window !== 'undefined') {
    localStorage.setItem('token', token);
  }
}

export function clearToken() {
  if (typeof window !== 'undefined') {
    // Satu tempat untuk semua kunci sesi: rename kunci cukup diubah di sini.
    localStorage.removeItem('token');
    localStorage.removeItem('user_profile');
  }
}

export function getToken() {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('token');
  }
  return null;
}

export function getFileUrl(filePath) {
  if (!filePath) return '';
  const token = getToken();
  const auth = token ? `?token=${encodeURIComponent(token)}` : '';
  const base = import.meta.env.VITE_API_URL
    ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '')
    : '';
  return `${base}/uploads/${filePath}${auth}`;
}
