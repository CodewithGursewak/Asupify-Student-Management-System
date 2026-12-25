import { apiRequest, escapeHtml, showToast } from './api.js';
import { initAppShell } from './main.js';

let editingCourseId = null;

async function loadCourses() {
  const { courses } = await apiRequest('/courses');
  const tbody = document.getElementById('coursesTableBody');

  if (!courses.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No courses found.</td></tr>';
    return;
  }

  tbody.innerHTML = courses.map(c => `
    <tr>
      <td><code>${escapeHtml(c.code)}</code></td>
      <td><strong>${escapeHtml(c.name)}</strong></td>
      <td>${escapeHtml(c.department)}</td>
      <td>${escapeHtml(c.instructor)}</td>
      <td>${c.credits}</td>
      <td><span class="badge badge-primary">${c.student_count} students</span></td>
      <td>
        <div class="action-group">
          <button class="btn btn-secondary btn-sm edit-course-btn" data-course='${escapeHtml(JSON.stringify(c))}'>Edit</button>
          <button class="btn btn-danger btn-sm delete-course-btn" data-id="${c.id}">Delete</button>
        </div>
      </td>
    </tr>
  `).join('');

  document.querySelectorAll('.edit-course-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const c = JSON.parse(btn.dataset.course);
      editingCourseId = c.id;
      document.getElementById('courseModalTitle').textContent = 'Edit Course';
      document.getElementById('code').value = c.code;
      document.getElementById('name').value = c.name;
      document.getElementById('department').value = c.department;
      document.getElementById('instructor').value = c.instructor;
      document.getElementById('credits').value = c.credits;
      document.getElementById('schedule').value = c.schedule || '';
      document.getElementById('description').value = c.description || '';
      document.getElementById('courseModal').classList.add('open');
    });
  });

  document.querySelectorAll('.delete-course-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this course? Enrolled students will become unassigned.')) return;
      try {
        await apiRequest(`/courses/${btn.dataset.id}`, { method: 'DELETE' });
        showToast('Course deleted.', 'success');
        await loadCourses();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

async function init() {
  await initAppShell('Courses');
  await loadCourses();

  const modal = document.getElementById('courseModal');
  const form = document.getElementById('courseForm');

  document.getElementById('addCourseBtn').addEventListener('click', () => {
    editingCourseId = null;
    form.reset();
    document.getElementById('courseModalTitle').textContent = 'Add Course';
    modal.classList.add('open');
  });

  document.getElementById('closeCourseModal').addEventListener('click', () => modal.classList.remove('open'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(form).entries());
    try {
      if (editingCourseId) {
        await apiRequest(`/courses/${editingCourseId}`, { method: 'PUT', body: JSON.stringify(payload) });
        showToast('Course updated!', 'success');
      } else {
        await apiRequest('/courses', { method: 'POST', body: JSON.stringify(payload) });
        showToast('Course created!', 'success');
      }
      modal.classList.remove('open');
      await loadCourses();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

init();
