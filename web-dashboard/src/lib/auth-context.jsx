'use client';

import { createContext, useContext, useState, useEffect } from 'react';
import { apiFetch, setToken, clearToken, getToken } from '@/lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Sesi dipulihkan dari localStorage setelah render pertama. Token hanya ada di browser
  // (tidak tersedia saat render sisi server), jadi pembacaan ini memang harus di dalam effect.
  useEffect(() => {
    const token = getToken();
    let dipulihkan = null;

    if (token) {
      try {
        // JWT memakai base64url (- dan _). atob hanya menerima base64 standar,
        // jadi normalisasi dulu agar token valid tidak dibuang saat refresh.
        const bagian = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = bagian.padEnd(bagian.length + ((4 - (bagian.length % 4)) % 4), '=');
        const payload = JSON.parse(atob(padded));
        const kedaluwarsa = payload.exp && payload.exp * 1000 < Date.now();
        if (kedaluwarsa) {
          clearToken();
        } else {
          const tersimpan = localStorage.getItem('user_profile');
          dipulihkan = tersimpan
            ? JSON.parse(tersimpan)
            : {
                id: payload.id,
                username: payload.username,
                role: payload.role,
                kecamatan_id: payload.kecamatan_id,
              };
        }
      } catch {
        // Token rusak / tidak terbaca — bersihkan supaya pengguna diarahkan ke halaman masuk.
        clearToken();
      }
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect -- memulihkan sesi dari localStorage hanya bisa setelah render (token tidak ada di sisi server); satu-satunya setState di effect ini
    setUser(dipulihkan);
    setLoading(false);
  }, []);

  async function login(username, password) {
    const res = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setToken(res.token);
    if (typeof window !== 'undefined') {
      localStorage.setItem('user_profile', JSON.stringify(res.user));
    }
    setUser(res.user);
    return res.user;
  }

  function logout() {
    clearToken();
    setUser(null);
  }

  async function updatePassword(currentPassword, newPassword) {
    const res = await apiFetch('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
    setToken(res.token);
    if (typeof window !== 'undefined') {
      localStorage.setItem('user_profile', JSON.stringify(res.user));
    }
    setUser(res.user);
    return res.user;
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, updatePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
