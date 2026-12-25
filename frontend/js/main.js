import { apiRequest, clearAuth, escapeHtml, getStoredUser, getToken } from './api.js';

const NAV_ITEMS = [
  { href: 'dashboard.html', label: 'Dashboard', icon: 'assets/icons/dashboard.svg' },
  { href: 'students.html', label: 'Students', icon: 'assets/icons/students.svg' },
  { href: 'courses.html', label: 'Courses', icon: 'assets/icons/courses.svg' },
  { href: 'attendance.html', label: 'Attendance', icon: 'assets/icons/attendance.svg' },
  { href: 'settings.html', label: 'Settings', icon: 'assets/icons/settings.svg' }
];

export function applyTheme(theme) {
  const t = theme || localStorage.getItem('sms_theme') || 'light';
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('sms_theme', t);
}

export async function initAppShell(pageTitle = 'Dashboard') {
  applyTheme();
  if (!getToken()) {
    window.location.href = 'login.html';
    return null;
  }

  const currentFile = window.location.pathname.split('/').pop() || 'dashboard.html';
  const sidebarEl = document.getElementById('sidebar');
  const topbarEl = document.getElementById('topbar');

  if (sidebarEl) {
    sidebarEl.innerHTML = `
      <div class="sidebar-brand">
        <img src="assets/images/logo.png" alt="Logo" />
        <span>StudentMS</span>
      </div>
      <nav class="sidebar-nav">
        <div class="nav-section-label">Main Menu</div>
        ${NAV_ITEMS.map(item => `
          <a href="${item.href}" class="nav-link ${currentFile === item.href || (item.href === 'students.html' && ['add-student.html', 'edit-student.html', 'student-details.html'].includes(currentFile)) ? 'active' : ''}">
            <img src="${item.icon}" alt="" class="nav-icon" />
            <span>${item.label}</span>
          </a>
        `).join('')}
        <div class="nav-section-label">Account</div>
        <a href="profile.html" class="nav-link ${currentFile === 'profile.html' ? 'active' : ''}">
          <img src="assets/images/admin-avatar.png" alt="" class="nav-icon" style="border-radius:50%; filter:none;" />
          <span>My Profile</span>
        </a>
      </nav>
      <div class="sidebar-footer">
        <button id="logoutBtn" class="btn btn-secondary" style="width:100%;">Sign Out</button>
      </div>
    `;
  }

  let user = getStoredUser();
  try {
    const res = await apiRequest('/auth/me');
    user = res.user;
    localStorage.setItem('sms_user', JSON.stringify(user));
  } catch {
    return null;
  }

  if (topbarEl) {
    topbarEl.innerHTML = `
      <div class="topbar-left">
        <button id="menuToggleBtn" class="menu-toggle" aria-label="Toggle Menu">&#9776;</button>
        <div class="topbar-title">${escapeHtml(pageTitle)}</div>
      </div>
      <div class="topbar-right">
        <button id="themeToggleBtn" class="btn btn-ghost btn-sm" title="Toggle Theme">Theme</button>
        <a href="profile.html" class="user-pill">
          <img src="${escapeHtml(user?.avatar || 'assets/images/admin-avatar.png')}" alt="Avatar" />
          <div class="user-pill-info">
            <span class="user-pill-name">${escapeHtml(user?.name || 'Admin')}</span>
            <span class="user-pill-role">${escapeHtml(user?.role || 'admin')}</span>
          </div>
        </a>
      </div>
    `;
  }

  // Backdrop for mobile drawer
  let backdrop = document.getElementById('sidebarBackdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'sidebarBackdrop';
    backdrop.className = 'sidebar-backdrop';
    document.body.appendChild(backdrop);
  }

  const menuBtn = document.getElementById('menuToggleBtn');
  if (menuBtn && sidebarEl) {
    menuBtn.addEventListener('click', () => {
      sidebarEl.classList.toggle('open');
      backdrop.classList.toggle('open');
    });
    backdrop.addEventListener('click', () => {
      sidebarEl.classList.remove('open');
      backdrop.classList.remove('open');
    });
  }

  const themeBtn = document.getElementById('themeToggleBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
    });
  }

  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      try {
        await apiRequest('/auth/logout', { method: 'POST' });
      } catch {
        // ignore
      }
      clearAuth();
      window.location.href = 'login.html';
    });
  }

  return user;
}
