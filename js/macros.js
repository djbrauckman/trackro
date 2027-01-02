/**
 * macros.js
 * Logic for macros.html: log entries, today-vs-target progress bars,
 * history search, common foods dictionary.
 * Calorie/macro trend charts live on the dashboard only (index.html).
 */
let commonFoods = [];
let macroRows = [];
let editingMacroId = null;
let macroHistoryExpanded = false;
let commonFoodsExpanded = false;
let macroSearchQuery = '';

document.addEventListener('trackro:signed-in', () => {
  initNav('macros');
  document.getElementById('mDate').value = todayISO();
  resetIngredientRows();

  document.getElementById('mSubmit').addEventListener('click', submitMacro);
  document.getElementById('mCancelEdit').addEventListener('click', cancelMacroEdit);
  document.getElementById('mAddIngredient').addEventListener('click', addIngredientRow);
  document.getElementById('mClearIngredients').addEventListener('click', clearMacroIngredients);
  document.getElementById('mIngredients').addEventListener('click', (e) => {
    const row = e.target.closest('.repeatable-row');
    if (e.target.classList.contains('ing-remove')) removeIngredientRow(row);
    if (e.target.classList.contains('ing-search')) searchFoodForRow(row);
    if (e.target.classList.contains('ing-save')) saveRowToCommonFoods(row, e.target);
    const pick = e.target.closest('.food-result');
    if (pick) applyFoodResult(row, Number(pick.dataset.index));
    if (e.target.classList.contains('food-results-close')) row.querySelector('.food-results').innerHTML = '';
  });
  document.getElementById('mIngredients').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList.contains('ing-food')) {
      e.preventDefault();
      searchFoodForRow(e.target.closest('.repeatable-row'));
    }
  });
  document.getElementById('mIngredients').addEventListener('input', (e) => {
    // A typed name no longer matches the picked food's unit note.
    if (e.target.classList.contains('ing-food')) e.target.closest('.repeatable-row').querySelector('.ing-unit').textContent = '';
  });
  document.getElementById('mIngredients').addEventListener('change', (e) => {
    if (e.target.classList.contains('ing-food')) {
      autofillIngredientRow(e.target);
    }
  });
  document.getElementById('cfAdd').addEventListener('click', addCommonFood);
  document.getElementById('mHistorySearch').addEventListener('input', (e) => {
    macroSearchQuery = e.target.value.trim();
    renderMacroHistory(macroRows);
  });

  applyRecipePrefill();
  loadMacroData();
  loadCommonFoods();
});

function ingredientRowEl() {
  const div = document.createElement('div');
  div.className = 'repeatable-row';
  div.innerHTML = `
    <div class="repeatable-row-head">
      <span>Ingredient</span>
      <div class="row-actions">
        <button type="button" class="btn-tiny ing-save">Save to common foods</button>
        <button type="button" class="btn-danger ing-remove">Remove</button>
      </div>
    </div>
    <div class="input-row-food">
      <div>
        <div class="label">Food</div>
        <div class="food-search-row">
          <input type="text" class="ing-food" list="commonFoodsList" placeholder="e.g. Egg (per egg)" />
          <button type="button" class="btn-secondary ing-search" title="Search the USDA food database">Search</button>
        </div>
      </div>
      <div>
        <div class="label">Qty</div>
        <input type="number" class="ing-qty" step="any" min="0" value="1" />
      </div>
    </div>
    <div class="food-results"></div>
    <div class="cell-note ing-unit"></div>
    <div class="input-row-3">
      <div>
        <div class="label">Calories</div>
        <input type="number" class="ing-cal" step="1" />
      </div>
      <div>
        <div class="label">Protein (g)</div>
        <input type="number" class="ing-protein" step="1" />
      </div>
      <div>
        <div class="label">Carbs (g)</div>
        <input type="number" class="ing-carbs" step="1" />
      </div>
    </div>
    <div style="max-width: calc(33.33% - 10px); margin-bottom:16px">
      <div class="label">Fat (g)</div>
      <input type="number" class="ing-fat" step="1" />
    </div>
  `;
  return div;
}

function addIngredientRow() {
  document.getElementById('mIngredients').appendChild(ingredientRowEl());
  updateIngredientRemoveButtons();
}

function removeIngredientRow(rowEl) {
  rowEl.remove();
  updateIngredientRemoveButtons();
}

function updateIngredientRemoveButtons() {
  const rows = document.querySelectorAll('#mIngredients .repeatable-row');
  rows.forEach(row => {
    row.querySelector('.ing-remove').style.display = rows.length > 1 ? '' : 'none';
  });
}

function resetIngredientRows() {
  const container = document.getElementById('mIngredients');
  container.innerHTML = '';
  container.appendChild(ingredientRowEl());
  updateIngredientRemoveButtons();
}

// Clears just the food/ingredient rows, leaving date, meal, and edit state untouched.
function clearMacroIngredients() {
  resetIngredientRows();
  document.getElementById('mError').textContent = '';
}

function autofillIngredientRow(foodInput) {
  const match = commonFoods.find(f => f.name.toLowerCase() === foodInput.value.trim().toLowerCase());
  if (!match) return;
  const row = foodInput.closest('.repeatable-row');
  row.querySelector('.ing-cal').value = match.calories;
  row.querySelector('.ing-protein').value = match.protein_g;
  row.querySelector('.ing-carbs').value = match.carbs_g;
  row.querySelector('.ing-fat').value = match.fat_g;
}

// Fills the first ingredient row from a recipe's "Track" button (see RECIPE_PREFILL_KEY in recipes.js).
function applyRecipePrefill() {
  const saved = sessionStorage.getItem('trackro_recipe_prefill');
  if (!saved) return;
  sessionStorage.removeItem('trackro_recipe_prefill');
  let r;
  try {
    r = JSON.parse(saved);
  } catch {
    return;
  }
  const row = document.querySelector('#mIngredients .repeatable-row');
  row.querySelector('.ing-food').value = r.food_name;
  row.querySelector('.ing-qty').value = 1;
  row.querySelector('.ing-cal').value = r.calories;
  row.querySelector('.ing-protein').value = r.protein_g;
  row.querySelector('.ing-carbs').value = r.carbs_g;
  row.querySelector('.ing-fat').value = r.fat_g;
  row.querySelector('.ing-unit').textContent =
    `From your recipe: macros are per serving${r.serving_grams ? ` (about ${r.serving_grams} g)` : ''}. Qty = number of servings. Pick the meal, then Save entry.`;
}

// ── USDA food search ──
// Results are kept on the row so a click can fill it without another request.
async function searchFoodForRow(row) {
  const query = row.querySelector('.ing-food').value.trim();
  const box = row.querySelector('.food-results');
  if (query.length < 2) {
    box.innerHTML = '<div class="empty-note">Type a food name, then search.</div>';
    return;
  }
  box.innerHTML = '<div class="empty-note">Searching...</div>';

  try {
    const { data } = await supabaseClient.auth.getSession();
    const response = await fetch(`/api/food-search?q=${encodeURIComponent(query)}`, {
      headers: { Authorization: `Bearer ${data.session?.access_token}` },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Couldn't search foods. Try again.");
    row.foodResults = result.results;
  } catch (err) {
    box.innerHTML = `<div class="empty-note">${escapeHtml(err.message === 'Failed to fetch' ? "Couldn't reach the server. Check your connection." : err.message)}</div>`;
    return;
  }

  const macroText = p => `${Math.round(p.calories)} cal · ${round1(p.protein_g)}p / ${round1(p.carbs_g)}c / ${round1(p.fat_g)}f`;
  const items = row.foodResults.map((f, i) => {
    const per = f.basis === 'serving' ? f.per : Object.fromEntries(Object.entries(f.per).map(([k, v]) => [k, v * 100]));
    return `
      <button type="button" class="food-result" data-index="${i}">
        <span class="food-result-name">${escapeHtml(f.name)}${f.brand ? ` <span class="food-result-brand">${escapeHtml(f.brand)}</span>` : ''}</span>
        <span class="food-result-macros">${f.basis === 'serving' ? `per serving (${escapeHtml(f.serving)})` : 'per 100 g'}: ${macroText(per)}</span>
      </button>`;
  }).join('');

  box.innerHTML = `
    ${items || '<div class="empty-note">No matches. Try fewer or different words.</div>'}
    <div class="food-results-foot">
      <span>Data: USDA FoodData Central</span>
      <button type="button" class="btn-tiny food-results-close">Close</button>
    </div>`;
}

function applyFoodResult(row, index) {
  const f = row.foodResults?.[index];
  if (!f) return;
  const name = f.brand ? `${f.name} (${f.brand})` : f.name;
  row.querySelector('.ing-food').value = f.basis === 'serving' ? `${name}, per serving` : `${name}, per g`;
  row.querySelector('.ing-qty').value = f.basis === 'serving' ? 1 : 100;
  row.querySelector('.ing-cal').value = f.per.calories;
  row.querySelector('.ing-protein').value = f.per.protein_g;
  row.querySelector('.ing-carbs').value = f.per.carbs_g;
  row.querySelector('.ing-fat').value = f.per.fat_g;
  row.querySelector('.ing-unit').textContent = f.basis === 'serving'
    ? `Macros are per serving (${f.serving}). Qty = number of servings.`
    : 'Macros are per gram. Set Qty to the amount in grams.';
  row.querySelector('.food-results').innerHTML = '';
}

// Saves a row's per-unit values under its name, so it autocompletes next time.
async function saveRowToCommonFoods(row, button) {
  const name = row.querySelector('.ing-food').value.trim();
  const errorEl = document.getElementById('mError');
  if (!name) {
    errorEl.textContent = 'Enter a food name before saving it.';
    return;
  }
  const num = sel => {
    const v = row.querySelector(sel).value;
    return v === '' ? 0 : parseFloat(v);
  };
  const { error } = await supabaseClient.from('common_foods').upsert({
    name,
    calories: num('.ing-cal'),
    protein_g: num('.ing-protein'),
    carbs_g: num('.ing-carbs'),
    fat_g: num('.ing-fat'),
  }, { onConflict: 'user_id,name' });
  if (error) {
    errorEl.textContent = error.message;
    return;
  }
  errorEl.textContent = '';
  button.textContent = 'Saved';
  setTimeout(() => { button.textContent = 'Save to common foods'; }, 2000);
  loadCommonFoods();
}

async function submitMacro() {
  const errorEl = document.getElementById('mError');
  errorEl.textContent = '';

  const logged_at = document.getElementById('mDate').value;
  const meal_name = document.getElementById('mMeal').value;

  if (!logged_at) {
    errorEl.textContent = 'Enter a date.';
    return;
  }

  const numOrZero = (el) => (el.value === '' ? 0 : parseFloat(el.value));

  const names = [];
  const totals = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };

  document.querySelectorAll('#mIngredients .repeatable-row').forEach(row => {
    const foodName = row.querySelector('.ing-food').value.trim();
    if (!foodName) return;
    const qtyVal = row.querySelector('.ing-qty').value;
    const qty = qtyVal === '' ? 1 : parseFloat(qtyVal);
    names.push(foodName);
    totals.calories += numOrZero(row.querySelector('.ing-cal')) * qty;
    totals.protein_g += numOrZero(row.querySelector('.ing-protein')) * qty;
    totals.carbs_g += numOrZero(row.querySelector('.ing-carbs')) * qty;
    totals.fat_g += numOrZero(row.querySelector('.ing-fat')) * qty;
  });

  if (!names.length) {
    errorEl.textContent = 'Enter at least one food.';
    return;
  }

  // Round away floating-point noise from qty × per-unit values (e.g. 180.20000000000002).
  const entry = {
    logged_at,
    meal_name,
    food_name: names.join(' + '),
    ...Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, round1(v)])),
  };

  const { error } = editingMacroId
    ? await supabaseClient.from('macro_entries').update(entry).eq('id', editingMacroId)
    : await supabaseClient.from('macro_entries').insert(entry);
  if (error) {
    errorEl.textContent = error.message;
    return;
  }

  editingMacroId = null;
  setMacroFormMode('add');
  resetIngredientRows();
  loadMacroData();
}

function setMacroFormMode(mode) {
  document.getElementById('mSubmit').textContent = mode === 'edit' ? 'Update entry' : 'Save entry';
  document.getElementById('mCancelEdit').style.display = mode === 'edit' ? '' : 'none';
}

// Only the combined totals are stored (not the original ingredient breakdown),
// so editing repopulates a single row with the entry's aggregate values.
function editMacro(id) {
  const r = macroRows.find(x => x.id === id);
  if (!r) return;

  editingMacroId = id;

  document.getElementById('mDate').value = r.logged_at;
  document.getElementById('mMeal').value = r.meal_name;

  const container = document.getElementById('mIngredients');
  container.innerHTML = '';
  const row = ingredientRowEl();
  row.querySelector('.ing-food').value = r.food_name;
  row.querySelector('.ing-qty').value = 1;
  row.querySelector('.ing-cal').value = r.calories;
  row.querySelector('.ing-protein').value = r.protein_g;
  row.querySelector('.ing-carbs').value = r.carbs_g;
  row.querySelector('.ing-fat').value = r.fat_g;
  container.appendChild(row);
  updateIngredientRemoveButtons();

  setMacroFormMode('edit');
  document.getElementById('mDate').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function cancelMacroEdit() {
  editingMacroId = null;
  document.getElementById('mDate').value = todayISO();
  document.getElementById('mMeal').value = 'Breakfast';
  resetIngredientRows();
  setMacroFormMode('add');
}

// Repopulates the form from a past entry as a new (not edited) entry, logged today.
// Does not touch the common foods dictionary — this is just a form shortcut.
function copyMacro(id) {
  const r = macroRows.find(x => x.id === id);
  if (!r) return;

  editingMacroId = null;
  setMacroFormMode('add');

  document.getElementById('mDate').value = todayISO();
  document.getElementById('mMeal').value = r.meal_name;

  const container = document.getElementById('mIngredients');
  container.innerHTML = '';
  const row = ingredientRowEl();
  row.querySelector('.ing-food').value = r.food_name;
  row.querySelector('.ing-qty').value = 1;
  row.querySelector('.ing-cal').value = r.calories;
  row.querySelector('.ing-protein').value = r.protein_g;
  row.querySelector('.ing-carbs').value = r.carbs_g;
  row.querySelector('.ing-fat').value = r.fat_g;
  container.appendChild(row);
  updateIngredientRemoveButtons();

  document.getElementById('mDate').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function deleteMacro(id) {
  await supabaseClient.from('macro_entries').delete().eq('id', id);
  loadMacroData();
}

// Saves a history row's stored totals straight into the common foods dictionary
// under its existing name (upsert, so re-adding the same name just updates it).
async function addHistoryToCommonFoods(id) {
  const r = macroRows.find(x => x.id === id);
  if (!r) return;

  const { error } = await supabaseClient.from('common_foods').upsert({
    name: r.food_name,
    calories: r.calories,
    protein_g: r.protein_g,
    carbs_g: r.carbs_g,
    fat_g: r.fat_g,
  }, { onConflict: 'user_id,name' });

  if (error) {
    document.getElementById('mError').textContent = error.message;
    return;
  }
  loadCommonFoods();
}

async function loadCommonFoods() {
  const { data, error } = await supabaseClient.from('common_foods').select('*').order('name');
  const listEl = document.getElementById('cfList');
  if (error) {
    listEl.innerHTML = `<div class="empty-note">${escapeHtml(error.message)}</div>`;
    return;
  }
  commonFoods = data || [];

  document.getElementById('commonFoodsList').innerHTML = commonFoods
    .map(f => `<option value="${escapeHtml(f.name)}"></option>`)
    .join('');

  renderCommonFoodsList();
}

const COMMON_FOODS_PAGE_SIZE = 10;

function toggleCommonFoods() {
  commonFoodsExpanded = !commonFoodsExpanded;
  renderCommonFoodsList();
}

// Collapses the whole card (add form + list), not just the list pagination.
function toggleCommonFoodsCard() {
  document.getElementById('cfCardChevron').classList.toggle('open');
  document.getElementById('cfCardBody').classList.toggle('open');
}

function renderCommonFoodsList() {
  const listEl = document.getElementById('cfList');
  if (!commonFoods.length) {
    listEl.innerHTML = '<div class="empty-note">No common foods saved yet.</div>';
    return;
  }

  const visible = commonFoodsExpanded ? commonFoods : commonFoods.slice(0, COMMON_FOODS_PAGE_SIZE);

  const toggleHtml = commonFoods.length > COMMON_FOODS_PAGE_SIZE
    ? `<div class="btn-row" style="margin-top:12px">
         <button class="btn-tiny" onclick="toggleCommonFoods()">
           ${commonFoodsExpanded ? 'Show fewer' : `Show all ${commonFoods.length}`}
         </button>
       </div>`
    : '';

  listEl.innerHTML = `
    <table class="history-table">
      <thead><tr><th>Name</th><th>Macros (per unit)</th><th></th></tr></thead>
      <tbody>
        ${visible.map(f => `
          <tr>
            <td>${escapeHtml(f.name)}</td>
            <td>${f.calories} cal · ${f.protein_g}p / ${f.carbs_g}c / ${f.fat_g}f</td>
            <td>
              <button class="icon-btn icon-btn-danger" title="Delete" onclick="deleteCommonFood('${f.id}')">${ICON_TRASH}</button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
    ${toggleHtml}
  `;
}

async function addCommonFood() {
  const errorEl = document.getElementById('cfError');
  errorEl.textContent = '';

  const name = document.getElementById('cfName').value.trim();
  if (!name) {
    errorEl.textContent = 'Enter a name.';
    return;
  }

  const numOrZero = (id) => {
    const v = document.getElementById(id).value;
    return v === '' ? 0 : parseFloat(v);
  };

  const entry = {
    name,
    calories: numOrZero('cfCalories'),
    protein_g: numOrZero('cfProtein'),
    carbs_g: numOrZero('cfCarbs'),
    fat_g: numOrZero('cfFat'),
  };

  const { error } = await supabaseClient.from('common_foods').upsert(entry, { onConflict: 'user_id,name' });
  if (error) {
    errorEl.textContent = error.message;
    return;
  }

  ['cfName', 'cfCalories', 'cfProtein', 'cfCarbs', 'cfFat'].forEach(id => {
    document.getElementById(id).value = '';
  });
  loadCommonFoods();
}

async function deleteCommonFood(id) {
  await supabaseClient.from('common_foods').delete().eq('id', id);
  loadCommonFoods();
}

async function loadMacroData() {
  const [{ data: targets }, { data: recent, error }] = await Promise.all([
    supabaseClient.from('goals').select('*').maybeSingle(),
    supabaseClient
      .from('macro_entries')
      .select('*')
      .gte('logged_at', daysAgoISO(30))
      .order('logged_at', { ascending: false }),
  ]);

  const historyEl = document.getElementById('mHistory');
  if (error) {
    historyEl.innerHTML = `<div class="empty-note">${escapeHtml(error.message)}</div>`;
    return;
  }

  macroRows = recent;

  renderMacroBars('mToday', recent, targets);
  renderTodayDrinks(recent);
  renderMacroHistory(recent);
}

const DRINKS_MEAL = 'Drinks';

function drinkTotals(rows) {
  return rows.filter(r => r.meal_name === DRINKS_MEAL).reduce((acc, r) => ({
    count: acc.count + 1,
    calories: acc.calories + Number(r.calories || 0),
    protein_g: acc.protein_g + Number(r.protein_g || 0),
    carbs_g: acc.carbs_g + Number(r.carbs_g || 0),
    fat_g: acc.fat_g + Number(r.fat_g || 0),
  }), { count: 0, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
}

// Drinks count toward the daily totals above; this line breaks them out.
function renderTodayDrinks(rows) {
  const d = drinkTotals(rows.filter(r => r.logged_at === todayISO()));
  document.getElementById('mTodayDrinks').innerHTML = d.count
    ? `<span class="drinks-summary-label">Drinks</span> ${d.count} · ${round1(d.calories)} cal · ${round1(d.protein_g)}p / ${round1(d.carbs_g)}c / ${round1(d.fat_g)}f <span class="drinks-summary-note">(included above)</span>`
    : '<span class="drinks-summary-label">Drinks</span> none logged today';
}

const MACRO_DAYS_PAGE_SIZE = 7;
let openMacroDays = new Set();

function toggleMacroHistory() {
  macroHistoryExpanded = !macroHistoryExpanded;
  renderMacroHistory(macroRows);
}

function toggleMacroDay(day) {
  if (openMacroDays.has(day)) openMacroDays.delete(day);
  else openMacroDays.add(day);
  renderMacroHistory(macroRows);
}

function renderMacroHistory(rows) {
  const historyEl = document.getElementById('mHistory');
  if (!rows.length) {
    historyEl.innerHTML = '<div class="empty-note">No entries yet.</div>';
    return;
  }

  if (macroSearchQuery) {
    renderMacroSearchResults(rows, macroSearchQuery);
    return;
  }

  const byDay = {};
  rows.forEach(r => {
    (byDay[r.logged_at] = byDay[r.logged_at] || []).push(r);
  });
  const days = Object.keys(byDay).sort((a, b) => b.localeCompare(a));
  const visibleDays = macroHistoryExpanded ? days : days.slice(0, MACRO_DAYS_PAGE_SIZE);

  const dayHtml = visibleDays.map(day => {
    const dayRows = byDay[day];
    const dayCalories = dayRows.reduce((sum, r) => sum + Number(r.calories || 0), 0);
    const dayDrinks = drinkTotals(dayRows);
    const drinksMeta = dayDrinks.count ? ` · ${round1(dayDrinks.calories)} cal drinks` : '';
    const isOpen = openMacroDays.has(day);

    const rowsHtml = dayRows.map(r => `
      <tr>
        <td>${escapeHtml(r.meal_name)}</td>
        <td>${escapeHtml(r.food_name)}</td>
        <td>${r.calories} cal · ${r.protein_g}p / ${r.carbs_g}c / ${r.fat_g}f</td>
        <td>
          <div class="row-actions">
            <button class="icon-btn" title="Add to common foods" onclick="addHistoryToCommonFoods('${r.id}')">${ICON_PLUS}</button>
            <button class="icon-btn" title="Copy as new entry" onclick="copyMacro('${r.id}')">${ICON_COPY}</button>
            <button class="icon-btn" title="Edit" onclick="editMacro('${r.id}')">${ICON_EDIT}</button>
            <button class="icon-btn icon-btn-danger" title="Delete" onclick="deleteMacro('${r.id}')">${ICON_TRASH}</button>
          </div>
        </td>
      </tr>
    `).join('');

    return `
      <div class="history-subhead-row" onclick="toggleMacroDay('${day}')">
        <h3 class="history-subhead">
          <span class="collapsible-chevron${isOpen ? ' open' : ''}">${ICON_CHEVRON}</span>
          ${formatDateShort(day)} <span class="history-subhead-meta">(${dayRows.length} · ${dayCalories} cal${drinksMeta})</span>
        </h3>
      </div>
      <div class="collapsible-body${isOpen ? ' open' : ''}">
        <table class="history-table">
          <thead><tr><th>Meal</th><th>Food</th><th>Macros</th><th></th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }).join('');

  const toggleHtml = days.length > MACRO_DAYS_PAGE_SIZE
    ? `<div class="btn-row" style="margin-top:12px">
         <button class="btn-tiny" onclick="toggleMacroHistory()">
           ${macroHistoryExpanded ? 'Show fewer days' : `Show all ${days.length} days`}
         </button>
       </div>`
    : '';

  historyEl.innerHTML = dayHtml + toggleHtml;
}

// Flat (not day-grouped) results across all loaded history, for quickly
// finding and copying a past entry regardless of which day it was on.
function renderMacroSearchResults(rows, query) {
  const historyEl = document.getElementById('mHistory');
  const matches = rows
    .filter(r => fuzzyMatch(query, r.food_name) || fuzzyMatch(query, r.meal_name))
    .sort((a, b) => b.logged_at.localeCompare(a.logged_at));

  if (!matches.length) {
    historyEl.innerHTML = '<div class="empty-note">No matches.</div>';
    return;
  }

  const rowsHtml = matches.slice(0, 50).map(r => `
    <tr>
      <td>${formatDateShort(r.logged_at)}</td>
      <td>${escapeHtml(r.meal_name)}</td>
      <td>${escapeHtml(r.food_name)}</td>
      <td>${r.calories} cal · ${r.protein_g}p / ${r.carbs_g}c / ${r.fat_g}f</td>
      <td>
        <div class="row-actions">
          <button class="icon-btn" title="Add to common foods" onclick="addHistoryToCommonFoods('${r.id}')">${ICON_PLUS}</button>
          <button class="icon-btn" title="Copy as new entry" onclick="copyMacro('${r.id}')">${ICON_COPY}</button>
          <button class="icon-btn" title="Edit" onclick="editMacro('${r.id}')">${ICON_EDIT}</button>
          <button class="icon-btn icon-btn-danger" title="Delete" onclick="deleteMacro('${r.id}')">${ICON_TRASH}</button>
        </div>
      </td>
    </tr>
  `).join('');

  historyEl.innerHTML = `
    <table class="history-table">
      <thead><tr><th>Date</th><th>Meal</th><th>Food</th><th>Macros</th><th></th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}
