import { apiRequest, showToast } from './api.js';
import { initAppShell } from './main.js';

async function init() {
  await initAppShell('Add Student');

  const { courses } = await apiRequest('/courses');
  const courseSelect = document.getElementById('course_id');
  courses.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = `${c.code} - ${c.name}`;
    courseSelect.appendChild(opt);
  });

  document.getElementById('enrollment_date').value = new Date().toISOString().slice(0, 10);

  const form = document.getElementById('addStudentForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());

    try {
      const { student } = await apiRequest('/students', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      showToast('Student added successfully!', 'success');
      window.location.href = `student-details.html?id=${student.id}`;
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

init();
