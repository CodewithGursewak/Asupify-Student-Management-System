import { apiRequest, showToast } from './api.js';
import { applyTheme, initAppShell } from './main.js';

async function init() {
  await initAppShell('Settings');

  try {
    const { settings } = await apiRequest('/settings');
    document.getElementById('institutionName').value = settings.institutionName || '';
    document.getElementById('academicYear').value = settings.academicYear || '';
    document.getElementById('currentSemester').value = settings.currentSemester || '';
    document.getElementById('theme').value = settings.theme || 'light';
    document.getElementById('attendanceThreshold').value = settings.attendanceThreshold || '75';
    document.getElementById('emailNotifications').checked = settings.emailNotifications === 'true';
  } catch (err) {
    showToast(err.message, 'error');
  }

  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      institutionName: document.getElementById('institutionName').value.trim(),
      academicYear: document.getElementById('academicYear').value.trim(),
      currentSemester: document.getElementById('currentSemester').value.trim(),
      theme: document.getElementById('theme').value,
      attendanceThreshold: document.getElementById('attendanceThreshold').value,
      emailNotifications: String(document.getElementById('emailNotifications').checked)
    };
    try {
      await apiRequest('/settings', { method: 'PUT', body: JSON.stringify(payload) });
      applyTheme(payload.theme);
      showToast('System settings saved!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('passwordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = document.getElementById('currentPassword').value;
    const newPassword = document.getElementById('newPassword').value;
    try {
      await apiRequest('/auth/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      e.target.reset();
      showToast('Password updated!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('exportCsvBtn').addEventListener('click', async () => {
    try {
      const { students } = await apiRequest('/students?limit=100');
      const headers = ['ID', 'Code', 'First Name', 'Last Name', 'Email', 'Course', 'GPA', 'Status'];
      const rows = students.map(s => [
        s.id, s.student_code, s.first_name, s.last_name, s.email, s.course_name || '', s.gpa, s.status
      ]);
      const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'students-export.csv';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported students CSV!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

init();
