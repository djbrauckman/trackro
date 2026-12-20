/**
 * goals.js
 * Logic for goals.html: read/write the signed-in user's `goals` row.
 */
document.addEventListener('trackro:signed-in', () => {
  initNav('goals');
  document.getElementById('gSubmit').addEventListener('click', saveGoals);
  loadGoals();
});

async function loadGoals() {
  const { data, error } = await supabaseClient.from('goals').select('*').maybeSingle();
  const errorEl = document.getElementById('gError');
  if (error) {
    errorEl.textContent = error.message;
    return;
  }
  if (!data) return; // no targets saved yet
  document.getElementById('gWeight').value = data.target_weight_lbs ?? '';
  document.getElementById('gCalories').value = data.target_calories ?? '';
  document.getElementById('gProtein').value = data.target_protein_g ?? '';
  document.getElementById('gCarbs').value = data.target_carbs_g ?? '';
  document.getElementById('gFat').value = data.target_fat_g ?? '';
  document.getElementById('gMilestoneTitle').value = data.milestone_title ?? '';
  document.getElementById('gMilestoneStart').value = data.milestone_start ?? '';
  document.getElementById('gMilestoneEnd').value = data.milestone_end ?? '';
  document.getElementById('gMilestoneTarget').value = data.milestone_target_mi ?? '';
}

async function saveGoals() {
  const errorEl = document.getElementById('gError');
  const successEl = document.getElementById('gSuccess');
  errorEl.textContent = '';
  successEl.textContent = '';

  const numOrNull = (id) => {
    const v = document.getElementById(id).value;
    return v === '' ? null : parseFloat(v);
  };

  const milestone = {
    milestone_title: document.getElementById('gMilestoneTitle').value.trim() || null,
    milestone_start: document.getElementById('gMilestoneStart').value || null,
    milestone_end: document.getElementById('gMilestoneEnd').value || null,
    milestone_target_mi: numOrNull('gMilestoneTarget'),
  };
  // All four or none: clearing every field removes the milestone.
  const values = Object.values(milestone);
  if (values.some(v => v !== null)) {
    if (values.some(v => v === null)) {
      errorEl.textContent = 'Fill in every milestone field, or clear them all.';
      return;
    }
    if (milestone.milestone_end < milestone.milestone_start) {
      errorEl.textContent = 'The milestone end date must be on or after its start date.';
      return;
    }
    if (milestone.milestone_target_mi <= 0) {
      errorEl.textContent = 'The milestone target must be more than 0 miles.';
      return;
    }
  }

  const { error } = await supabaseClient.from('goals').upsert({
    target_weight_lbs: numOrNull('gWeight'),
    target_calories: numOrNull('gCalories'),
    target_protein_g: numOrNull('gProtein'),
    target_carbs_g: numOrNull('gCarbs'),
    target_fat_g: numOrNull('gFat'),
    ...milestone,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });

  if (error) {
    errorEl.textContent = error.message;
    return;
  }
  successEl.textContent = 'Saved.';
}
