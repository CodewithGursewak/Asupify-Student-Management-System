import { apiRequest, showToast } from './api.js';
import { initAppShell } from './main.js';

async function init() {
  await initAppShell('Edit Student');
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  if (!id) {
    window.location.href = 'students.html';
    return;
  }

  try {
    const [{ courses }, { student }] = await Promise.all([
      apiRequest('/courses'),
      apiRequest(`/students/${id}`)
    ]);

    const courseSelect = document.getElementById('course_id');
    courses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.code} - ${c.name}`;
      courseSelect.appendChild(opt);
    });

    const form = document.getElementById('editStudentForm');
    for (const el of form.elements) {
      if (el.name && student[el.name] !== undefined && student[el.name] !== null) {
        el.value = student[el.name];
      }
    }

    document.getElementById('cancelEditBtn').href = `student-details.html?id=${id}`;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(form).entries());
      try {
        await apiRequest(`/students/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        showToast('Student record updated!', 'success');
        window.location.href = `student-details.html?id=${id}`;
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
