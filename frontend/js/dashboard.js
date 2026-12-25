import { apiRequest, escapeHtml, statusBadge, showToast } from './api.js';
import { initAppShell } from './main.js';

async function loadDashboard() {
  await initAppShell('Dashboard');
  try {
    const data = await apiRequest('/dashboard');
    const { stats, recentStudents, courseDistribution } = data;

    document.getElementById('statTotalStudents').textContent = stats.totalStudents;
    document.getElementById('statActiveStudents').textContent = `${stats.activeStudents} active`;
    document.getElementById('statTotalCourses').textContent = stats.totalCourses;
    document.getElementById('statAvgGpa').textContent = Number(stats.avgGpa || 0).toFixed(2);
    document.getElementById('statAttendanceRate').textContent = `${stats.attendanceRate}%`;

    const tbody = document.getElementById('recentStudentsBody');
    if (!recentStudents.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No students enrolled yet.</td></tr>';
    } else {
      tbody.innerHTML = recentStudents.map(s => `
        <tr>
          <td>
            <div class="student-cell">
              <img src="${escapeHtml(s.avatar || 'assets/images/default-avatar.png')}" alt="" class="avatar" />
              <div>
                <a href="student-details.html?id=${s.id}" class="student-name">${escapeHtml(s.first_name)} ${escapeHtml(s.last_name)}</a>
                <div class="student-email">${escapeHtml(s.student_code)}</div>
              </div>
            </div>
          </td>
          <td>${escapeHtml(s.course_name || 'Unassigned')}</td>
          <td>${Number(s.gpa).toFixed(2)}</td>
          <td>${statusBadge(s.status)}</td>
          <td><a href="student-details.html?id=${s.id}" class="btn btn-secondary btn-sm">View</a></td>
        </tr>
      `).join('');
    }

    const distEl = document.getElementById('courseDistributionList');
    const maxCount = Math.max(1, ...courseDistribution.map(c => c.student_count));
    distEl.innerHTML = courseDistribution.map(c => `
      <div class="progress-item">
        <div class="progress-item-header">
          <span>${escapeHtml(c.code)} — ${escapeHtml(c.name)}</span>
          <strong>${c.student_count}</strong>
        </div>
        <div class="progress-bar-track">
          <div class="progress-bar-fill" style="width: ${Math.round((c.student_count / maxCount) * 100)}%"></div>
        </div>
      </div>
    `).join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

loadDashboard();
