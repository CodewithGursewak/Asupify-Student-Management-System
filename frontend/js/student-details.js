import { apiRequest, escapeHtml, showToast, statusBadge } from './api.js';
import { initAppShell } from './main.js';

async function init() {
  await initAppShell('Student Details');
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  if (!id) {
    window.location.href = 'students.html';
    return;
  }

  try {
    const { student, attendance } = await apiRequest(`/students/${id}`);

    document.getElementById('studentAvatar').src = student.avatar || 'assets/images/default-avatar.png';
    document.getElementById('studentFullName').textContent = `${student.first_name} ${student.last_name}`;
    document.getElementById('studentMeta').textContent = `${student.student_code} • ${student.course_name || 'Unassigned'} • ${student.semester}`;
    document.getElementById('studentStatusBadge').innerHTML = statusBadge(student.status);
    document.getElementById('editStudentLink').href = `edit-student.html?id=${student.id}`;

    const fields = [
      ['Email', student.email],
      ['Phone', student.phone || '—'],
      ['Date of Birth', student.date_of_birth || '—'],
      ['Gender', student.gender || '—'],
      ['Enrollment Date', student.enrollment_date || '—'],
      ['GPA', Number(student.gpa).toFixed(2)],
      ['Course', student.course_name ? `${student.course_code} - ${student.course_name}` : 'Unassigned'],
      ['Guardian Name', student.guardian_name || '—'],
      ['Guardian Phone', student.guardian_phone || '—'],
      ['Address', student.address || '—'],
      ['Notes', student.notes || '—']
    ];

    document.getElementById('detailsGrid').innerHTML = fields.map(([label, value]) => `
      <div>
        <div class="detail-item-label">${escapeHtml(label)}</div>
        <div class="detail-item-value">${escapeHtml(value)}</div>
      </div>
    `).join('');

    const attBody = document.getElementById('studentAttendanceBody');
    if (!attendance.length) {
      attBody.innerHTML = '<tr><td colspan="4" class="empty-state">No attendance records yet.</td></tr>';
    } else {
      attBody.innerHTML = attendance.map(a => `
        <tr>
          <td>${escapeHtml(a.date)}</td>
          <td>${escapeHtml(a.course_name || '—')}</td>
          <td>${statusBadge(a.status)}</td>
          <td>${escapeHtml(a.remarks || '—')}</td>
        </tr>
      `).join('');
    }

    const modal = document.getElementById('deleteModal');
    document.getElementById('openDeleteBtn').addEventListener('click', () => modal.classList.add('open'));
    document.getElementById('cancelDeleteBtn').addEventListener('click', () => modal.classList.remove('open'));
    document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
      try {
        await apiRequest(`/students/${id}`, { method: 'DELETE' });
        showToast('Student deleted.', 'success');
        window.location.href = 'students.html';
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
