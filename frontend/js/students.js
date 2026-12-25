import { apiRequest, escapeHtml, showToast, statusBadge } from './api.js';
import { initAppShell } from './main.js';

let currentPage = 1;
let deleteTargetId = null;

async function loadCoursesFilter() {
  const { courses } = await apiRequest('/courses');
  const select = document.getElementById('courseFilter');
  courses.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = `${c.code} - ${c.name}`;
    select.appendChild(opt);
  });
}

async function fetchStudents() {
  const search = document.getElementById('searchInput').value.trim();
  const courseId = document.getElementById('courseFilter').value;
  const status = document.getElementById('statusFilter').value;

  const params = new URLSearchParams({
    page: String(currentPage),
    limit: '10'
  });
  if (search) params.set('search', search);
  if (courseId) params.set('courseId', courseId);
  if (status) params.set('status', status);

  const data = await apiRequest(`/students?${params.toString()}`);
  const tbody = document.getElementById('studentsTableBody');

  if (!data.students.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6">
          <div class="empty-state">
            <h3>No students found</h3>
            <p>Try adjusting your search or filters, or add a new student.</p>
          </div>
        </td>
      </tr>
    `;
  } else {
    tbody.innerHTML = data.students.map(s => `
      <tr>
        <td>
          <div class="student-cell">
            <img src="${escapeHtml(s.avatar || 'assets/images/default-avatar.png')}" alt="" class="avatar" />
            <div>
              <a href="student-details.html?id=${s.id}" class="student-name">${escapeHtml(s.first_name)} ${escapeHtml(s.last_name)}</a>
              <div class="student-email">${escapeHtml(s.email)}</div>
            </div>
          </div>
        </td>
        <td><code>${escapeHtml(s.student_code)}</code></td>
        <td>${escapeHtml(s.course_name || 'Unassigned')}</td>
        <td>${Number(s.gpa).toFixed(2)}</td>
        <td>${statusBadge(s.status)}</td>
        <td>
          <div class="action-group">
            <a href="student-details.html?id=${s.id}" class="btn btn-secondary btn-sm">View</a>
            <a href="edit-student.html?id=${s.id}" class="btn btn-secondary btn-sm">Edit</a>
            <button class="btn btn-danger btn-sm delete-btn" data-id="${s.id}" data-name="${escapeHtml(s.first_name + ' ' + s.last_name)}">Delete</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  const { page, totalPages, total } = data.pagination;
  document.getElementById('paginationInfo').textContent = `Page ${page} of ${totalPages} (${total} students)`;
  document.getElementById('prevPageBtn').disabled = page <= 1;
  document.getElementById('nextPageBtn').disabled = page >= totalPages;

  document.querySelectorAll('.delete-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      deleteTargetId = btn.dataset.id;
      document.getElementById('deleteStudentName').textContent = btn.dataset.name;
      document.getElementById('deleteModal').classList.add('open');
    });
  });
}

async function init() {
  await initAppShell('Students');
  await loadCoursesFilter();
  await fetchStudents();

  let searchTimer;
  document.getElementById('searchInput').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      currentPage = 1;
      fetchStudents();
    }, 250);
  });

  document.getElementById('courseFilter').addEventListener('change', () => {
    currentPage = 1;
    fetchStudents();
  });

  document.getElementById('statusFilter').addEventListener('change', () => {
    currentPage = 1;
    fetchStudents();
  });

  document.getElementById('prevPageBtn').addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      fetchStudents();
    }
  });

  document.getElementById('nextPageBtn').addEventListener('click', () => {
    currentPage++;
    fetchStudents();
  });

  const modal = document.getElementById('deleteModal');
  document.getElementById('cancelDeleteBtn').addEventListener('click', () => {
    modal.classList.remove('open');
    deleteTargetId = null;
  });

  document.getElementById('confirmDeleteBtn').addEventListener('click', async () => {
    if (!deleteTargetId) return;
    try {
      await apiRequest(`/students/${deleteTargetId}`, { method: 'DELETE' });
      showToast('Student deleted successfully.', 'success');
      modal.classList.remove('open');
      deleteTargetId = null;
      await fetchStudents();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

init();
