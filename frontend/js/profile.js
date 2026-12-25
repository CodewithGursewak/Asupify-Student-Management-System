import { apiRequest, showToast } from './api.js';
import { initAppShell } from './main.js';

async function init() {
  const user = await initAppShell('My Profile');
  if (!user) return;

  document.getElementById('profileAvatar').src = user.avatar || 'assets/images/admin-avatar.png';
  document.getElementById('profileNameHeading').textContent = user.name;
  document.getElementById('profileRoleText').textContent = `${user.role} • ${user.department || 'Administration'}`;

  document.getElementById('name').value = user.name || '';
  document.getElementById('email').value = user.email || '';
  document.getElementById('phone').value = user.phone || '';
  document.getElementById('department').value = user.department || '';
  document.getElementById('bio').value = user.bio || '';

  document.getElementById('profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById('name').value.trim(),
      phone: document.getElementById('phone').value.trim(),
      department: document.getElementById('department').value.trim(),
      bio: document.getElementById('bio').value.trim()
    };
    try {
      const res = await apiRequest('/auth/me', {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      localStorage.setItem('sms_user', JSON.stringify(res.user));
      document.getElementById('profileNameHeading').textContent = res.user.name;
      showToast('Profile updated successfully!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

init();
