/**
 * recipes.js
 * Logic for recipes.html: recipe preferences, email schedule, and generated
 * lists. Settings save straight to Supabase; generating goes through
 * /api/recipes, which holds the AI and email credentials.
 */
const RESTRICTIONS = ['Peanuts', 'Tree nuts', 'Shellfish', 'Fish', 'Eggs', 'Milk / dairy', 'Wheat', 'Gluten', 'Soy', 'Sesame'];
const PROTEINS = ['Beef', 'Pork', 'Chicken', 'Turkey', 'Lamb', 'Fish', 'Shellfish', 'Eggs', 'Tofu', 'Vegetarian', 'Vegan'];
const NUTRITION = ['High protein', 'High carb', 'Low carb', 'Low fat', 'High fiber', 'Low calorie', 'Low sodium'];
const NUTRITION_OPPOSITES = { 'High carb': 'Low carb', 'Low carb': 'High carb' };
const DAYS = [['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6], ['Sun', 0]];

const MAX_EXTRA_EMAILS = 5;
const POLL_MS = 4000;
// The server stops at 5 minutes, so anything still pending after that has died.
const PENDING_LIMIT_MS = 5.5 * 60 * 1000;

let recipePollTimer = null;
let recipeListsById = {};
// Read by macros.js to prefill an entry from a recipe's "Track" button.
const RECIPE_PREFILL_KEY = 'trackro_recipe_prefill';
let settingsLoaded = false;

document.addEventListener('trackro:signed-in', async () => {
  initNav('recipes');
  renderChips('rRestrictions', RESTRICTIONS.map(v => [v, v]));
  renderChips('rProteins', PROTEINS.map(v => [v, v]));
  renderChips('rNutrition', NUTRITION.map(v => [v, v]));
  renderChips('rDays', DAYS);

  document.getElementById('rNutrition').addEventListener('change', (e) => {
    const opposite = NUTRITION_OPPOSITES[e.target.value];
    if (e.target.checked && opposite) {
      document.querySelector(`#rNutrition input[value="${opposite}"]`).checked = false;
    }
  });
  document.getElementById('rSave').addEventListener('click', async () => {
    if (await saveRecipeSettings()) showRecipeMessage('Saved.');
  });
  document.getElementById('rGenerate').addEventListener('click', generateRecipes);
  document.getElementById('rLists').addEventListener('click', (e) => {
    const button = e.target.closest('.recipe-track');
    if (button) trackRecipe(button.dataset.list, Number(button.dataset.index));
  });

  const { data } = await supabaseClient.auth.getSession();
  document.getElementById('rUserEmail').textContent = data.session?.user.email || 'your email';

  loadRecipeSettings();
  loadRecipeLists();
});

function renderChips(id, options) {
  document.getElementById(id).innerHTML = options.map(([label, value]) => `
    <label class="chip"><input type="checkbox" value="${value}" /><span>${label}</span></label>
  `).join('');
}

function chipValues(id) {
  return [...document.querySelectorAll(`#${id} input:checked`)].map(el => el.value);
}

function setChips(id, values) {
  const selected = new Set(values.map(String));
  document.querySelectorAll(`#${id} input`).forEach(el => { el.checked = selected.has(el.value); });
}

function showRecipeMessage(text, isError = false) {
  document.getElementById('rError').textContent = isError ? text : '';
  document.getElementById('rSuccess').textContent = isError ? '' : text;
}

// Saving and generating stay off until settings have loaded, so a failed load
// can't overwrite saved allergies with a blank form.
function setRecipeButtons(enabled) {
  document.getElementById('rSave').disabled = !enabled;
  document.getElementById('rGenerate').disabled = !enabled || !!recipePollTimer;
}

async function loadRecipeSettings() {
  const { data, error } = await supabaseClient.from('recipe_settings').select('*').maybeSingle();
  if (error) {
    showRecipeMessage(`Couldn't load your settings: ${error.message}`, true);
    return;
  }
  if (data) {
    setChips('rRestrictions', data.restrictions);
    setChips('rProteins', data.proteins);
    setChips('rNutrition', data.nutrition);
    setChips('rDays', data.schedule_days);
    document.getElementById('rMode').value = data.restriction_mode;
    document.getElementById('rInstructions').value = data.instructions ?? '';
    document.getElementById('rCount').value = data.recipe_count;
    document.getElementById('rEmails').value = data.extra_emails.join(', ');
  }
  settingsLoaded = true;
  setRecipeButtons(true);
}

async function saveRecipeSettings() {
  showRecipeMessage('');
  const emails = [...new Set(document.getElementById('rEmails').value.split(/[\s,;]+/).filter(Boolean))];
  const invalid = emails.find(e => !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e));
  if (invalid) {
    showRecipeMessage(`"${invalid}" isn't a valid email address.`, true);
    return false;
  }
  if (emails.length > MAX_EXTRA_EMAILS) {
    showRecipeMessage(`You can add up to ${MAX_EXTRA_EMAILS} extra emails.`, true);
    return false;
  }

  const { error } = await supabaseClient.from('recipe_settings').upsert({
    restrictions: chipValues('rRestrictions'),
    restriction_mode: document.getElementById('rMode').value,
    proteins: chipValues('rProteins'),
    nutrition: chipValues('rNutrition'),
    instructions: document.getElementById('rInstructions').value.trim() || null,
    recipe_count: Number(document.getElementById('rCount').value),
    schedule_days: chipValues('rDays').map(Number),
    extra_emails: emails,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });

  if (error) {
    showRecipeMessage(error.message, true);
    return false;
  }
  return true;
}

async function generateRecipes() {
  setRecipeButtons(false);
  try {
    if (!await saveRecipeSettings()) return;
    const { data } = await supabaseClient.auth.getSession();
    const response = await fetch('/api/recipes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
      body: JSON.stringify({ email: document.getElementById('rEmailNow').checked }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      showRecipeMessage(result.error || "Couldn't generate recipes. Try again.", true);
      return;
    }
    await loadRecipeLists();
  } catch {
    showRecipeMessage("Couldn't reach the server. Check your connection and try again.", true);
  } finally {
    setRecipeButtons(settingsLoaded);
  }
}

async function loadRecipeLists() {
  clearTimeout(recipePollTimer);
  const wasPolling = !!recipePollTimer;
  recipePollTimer = null;

  const { data, error } = await supabaseClient.from('recipe_lists')
    .select('*').order('created_at', { ascending: false }).limit(10);
  const el = document.getElementById('rLists');
  if (error) {
    // A dropped connection mid-generation shouldn't end the wait.
    if (wasPolling) recipePollTimer = setTimeout(loadRecipeLists, POLL_MS);
    else el.innerHTML = `<div class="empty-note">${escapeHtml(error.message)}</div>`;
    return;
  }

  recipeListsById = Object.fromEntries(data.map(l => [l.id, l]));
  const isPending = l => l.status === 'pending' && Date.now() - new Date(l.created_at) < PENDING_LIMIT_MS;
  const pending = data.some(isPending);
  if (pending) recipePollTimer = setTimeout(loadRecipeLists, POLL_MS);
  setRecipeButtons(settingsLoaded);

  // Keep whatever the user has open while polling re-renders the list.
  const open = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.key));
  const firstDone = data.find(l => l.status === 'done');
  const newest = firstDone && !el.querySelector(`[data-key="${firstDone.id}"]`) ? firstDone.id : null;

  el.innerHTML = data.map(l => {
    if (isPending(l)) return '<div class="empty-note">Writing your recipes. This can take a couple of minutes, and you can leave this page.</div>';
    return recipeListHtml(l, key => key === newest || open.has(key));
  }).join('') || '<div class="empty-note">No recipes yet. Choose your options above, then generate a list.</div>';
}

// Lists made before serving weights were added have no serving_grams.
function servingText(r) {
  return r.serving_grams ? `${r.serving_grams} g serving` : 'serving';
}

// Opens the Macros page with one serving of this recipe filled in.
function trackRecipe(listId, index) {
  const r = recipeListsById[listId]?.recipes?.[index];
  if (!r) return;
  sessionStorage.setItem(RECIPE_PREFILL_KEY, JSON.stringify({
    food_name: `${r.title}, per ${servingText(r)}`,
    serving_grams: r.serving_grams || null,
    calories: r.calories,
    protein_g: r.protein_g,
    carbs_g: r.carbs_g,
    fat_g: r.fat_g,
  }));
  window.location.href = 'macros.html';
}

function recipeListHtml(list, isOpen) {
  const when = new Date(list.created_at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  if (list.status !== 'done') return `<div class="empty-note">${when}: this list couldn't be generated. Try again.</div>`;

  const meta = [`${list.recipes.length} recipes`];
  if (list.email_status === 'sent') meta.push('emailed');
  if (list.email_status === 'failed') meta.push("email couldn't be sent");

  const recipes = list.recipes.map((r, i) => {
    const key = `${list.id}-${i}`;
    const items = rows => rows.map(x => `<li>${escapeHtml(x)}</li>`).join('');
    return `
      <details class="recipe" data-key="${key}"${isOpen(key) ? ' open' : ''}>
        <summary>${escapeHtml(r.title)}
          <div class="cell-note">${r.total_minutes} min · ${r.calories} cal · ${r.protein_g}p / ${r.carbs_g}c / ${r.fat_g}f per ${servingText(r)}</div>
        </summary>
        <p>${escapeHtml(r.summary)} Serves ${r.servings}${r.serving_grams ? ` (about ${r.serving_grams} g each)` : ''}.</p>
        <button type="button" class="btn-secondary recipe-track" data-list="${list.id}" data-index="${i}">Track</button>
        ${r.swaps.length ? `<p><b>Swaps:</b> ${escapeHtml(r.swaps.join('; '))}</p>` : ''}
        <div class="label">Ingredients</div><ul>${items(r.ingredients)}</ul>
        <div class="label">Steps</div><ol>${items(r.steps)}</ol>
      </details>`;
  }).join('');

  return `
    <details class="recipe-list" data-key="${list.id}"${isOpen(list.id) ? ' open' : ''}>
      <summary class="history-subhead">${when} <span class="history-subhead-meta">(${meta.join(' · ')})</span></summary>
      ${recipes}
    </details>`;
}
