const API_BASE = '/api';

export function getToken() {
  return localStorage.getItem('sms_token') || '';
}

export function setAuth(token, user) {
  localStorage.setItem('sms_token', token);
  localStorage.setItem('sms_user', JSON.stringify(user));
}

export function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('sms_user') || 'null');
  } catch {
    return null;
  }
}

export function clearAuth() {
  localStorage.removeItem('sms_token');
  localStorage.removeItem('sms_user');
}

export async function apiRequest(endpoint, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !endpoint.startsWith('/auth/login')) {
      clearAuth();
      window.location.href = 'login.html';
    }
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

export function showToast(message, type = 'info') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3400);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function statusBadge(status) {
  const map = {
    Active: 'badge-success',
    Graduated: 'badge-primary',
    Inactive: 'badge-warning',
    Suspended: 'badge-danger',
    Present: 'badge-success',
    Late: 'badge-warning',
    Absent: 'badge-danger'
  };
  const cls = map[status] || 'badge-neutral';
  return `<span class="badge ${cls}">${escapeHtml(status)}</span>`;
}
