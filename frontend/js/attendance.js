import { apiRequest, escapeHtml, showToast } from './api.js';
import { initAppShell } from './main.js';

let currentRecords = [];

function renderSummary() {
  const counts = { Present: 0, Late: 0, Absent: 0 };
  currentRecords.forEach(r => {
    if (counts[r.status] !== undefined) counts[r.status]++;
  });
  document.getElementById('countPresent').textContent = counts.Present;
  document.getElementById('countLate').textContent = counts.Late;
  document.getElementById('countAbsent').textContent = counts.Absent;
}

async function loadAttendance() {
  const date = document.getElementById('attDate').value;
  const courseId = document.getElementById('attCourse').value;
  const params = new URLSearchParams({ date });
  if (courseId) params.set('courseId', courseId);

  const data = await apiRequest(`/attendance?${params.toString()}`);
  currentRecords = data.records;
  const tbody = document.getElementById('attendanceTableBody');

  if (!currentRecords.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No students in this course.</td></tr>';
    renderSummary();
    return;
  }

  tbody.innerHTML = currentRecords.map((r, idx) => `
    <tr>
      <td><code>${escapeHtml(r.student_code)}</code></td>
      <td><strong>${escapeHtml(r.first_name)} ${escapeHtml(r.last_name)}</strong></td>
      <td>${escapeHtml(r.course_name || 'Unassigned')}</td>
      <td>
        <div class="status-radio-group">
          ${['Present', 'Late', 'Absent'].map(st => `
            <button type="button" class="status-btn ${r.status === st ? `active-${st}` : ''}" data-idx="${idx}" data-status="${st}">${st}</button>
          `).join('')}
        </div>
      </td>
      <td>
        <input type="text" class="form-control remark-input" data-idx="${idx}" value="${escapeHtml(r.remarks)}" placeholder="Optional remark..." />
      </td>
    </tr>
  `).join('');

  document.querySelectorAll('.status-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      currentRecords[idx].status = btn.dataset.status;
      const group = btn.parentElement;
      group.querySelectorAll('.status-btn').forEach(b => {
        b.className = `status-btn ${b.dataset.status === btn.dataset.status ? `active-${b.dataset.status}` : ''}`;
      });
      renderSummary();
    });
  });

  document.querySelectorAll('.remark-input').forEach(inp => {
    inp.addEventListener('input', () => {
      currentRecords[Number(inp.dataset.idx)].remarks = inp.value;
    });
  });

  renderSummary();
}

async function init() {
  await initAppShell('Attendance');
  document.getElementById('attDate').value = new Date().toISOString().slice(0, 10);

  const { courses } = await apiRequest('/courses');
  const select = document.getElementById('attCourse');
  courses.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = `${c.code} - ${c.name}`;
    select.appendChild(opt);
  });

  await loadAttendance();

  document.getElementById('attDate').addEventListener('change', loadAttendance);
  document.getElementById('attCourse').addEventListener('change', loadAttendance);

  document.getElementById('saveAttendanceBtn').addEventListener('click', async () => {
    const date = document.getElementById('attDate').value;
    const entries = currentRecords
      .filter(r => r.course_id)
      .map(r => ({
        student_id: r.student_id,
        course_id: r.course_id,
        status: r.status,
        remarks: r.remarks
      }));

    try {
      await apiRequest('/attendance', {
        method: 'POST',
        body: JSON.stringify({ date, entries })
      });
      showToast('Attendance saved successfully!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

init();
