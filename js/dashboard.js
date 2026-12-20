/**
 * dashboard.js
 * Logic for index.html: overview stat tiles + summary charts pulled from
 * all three tables plus targets.
 */
let dWeightChartInstance = null;
let dCalorieChartInstance = null;
let dMacroChartInstance = null;
let dMilestoneChartInstance = null;
const EXERCISE_CATEGORIES = ['cardio', 'lifting', 'core'];
const CATEGORY_LABELS = { cardio: 'Cardio', lifting: 'Lift', core: 'Core' };

const TARGET_LINE_COLOR = '#7A7672';
function targetLineDataset(label, count, value, hidden) {
  return {
    label,
    data: Array(count).fill(value),
    borderColor: TARGET_LINE_COLOR,
    borderDash: [6, 4],
    borderWidth: 1.5,
    pointRadius: 0,
    tension: 0,
    fill: false,
    hidden: !!hidden,
  };
}

document.addEventListener('trackro:signed-in', () => {
  initNav('dashboard');
  loadDashboard();
});

function weekStartISO(isoDate) {
  const d = new Date(isoDate + 'T00:00:00');
  const day = (d.getDay() + 6) % 7; // 0 = Monday
  d.setDate(d.getDate() - day);
  return d.toLocaleDateString('en-CA');
}

async function loadDashboard() {
  const [{ data: weights }, { data: exercises }, { data: macros }, { data: targets, error: targetsError }] = await Promise.all([
    supabaseClient.from('weight_entries').select('*').gte('logged_at', daysAgoISO(60)).order('logged_at', { ascending: true }),
    supabaseClient.from('exercise_entries').select('*').gte('logged_at', daysAgoISO(60)).order('logged_at', { ascending: true }),
    supabaseClient.from('macro_entries').select('*').gte('logged_at', daysAgoISO(30)).order('logged_at', { ascending: true }),
    supabaseClient.from('goals').select('*').maybeSingle(),
  ]);

  if (!targetsError) loadMilestone(targets);
  renderStats(weights || [], exercises || [], macros || [], targets);
  renderWeightChart(weights || []);
  renderTodayMacros(macros || [], targets);
  renderCalorieChart(macros || [], targets, exercises || []);
  renderMacroAverages(macros || []);
  renderMacroGramChart(macros || [], targets);
  renderExerciseCounts(exercises || []);
}

function renderMacroAverages(rows) {
  const avg = trailingMacroAverage(rows, 7);
  const tiles = [
    ['Calories', Math.round(avg.calories)],
    ['Protein', `${round1(avg.protein_g)}g`],
    ['Carbs', `${round1(avg.carbs_g)}g`],
    ['Fat', `${round1(avg.fat_g)}g`],
  ];
  document.getElementById('dMacroAvg').innerHTML = tiles.map(([label, value]) => `
    <div class="stat-chip"><span>${value}</span>${label}</div>
  `).join('');
}

function renderStats(weights, exercises, macros, targets) {
  const latestWeight = weights.length ? weights[weights.length - 1].weight_lbs : null;
  const monthAgoWeight = (() => {
    const cutoff = daysAgoISO(30);
    const candidates = weights.filter(w => w.logged_at <= cutoff);
    return candidates.length ? candidates[candidates.length - 1].weight_lbs : null;
  })();
  const weightChange = (latestWeight !== null && monthAgoWeight !== null)
    ? round1(latestWeight - monthAgoWeight)
    : null;

  const today = todayISO();
  const todaysCalories = macros
    .filter(m => m.logged_at === today)
    .reduce((sum, m) => sum + Number(m.calories || 0), 0);

  const weekStart = weekStartISO(today);
  const sessionsThisWeek = exercises.filter(e => e.logged_at >= weekStart).length;

  const tiles = [
    ['Current weight', latestWeight !== null ? `${latestWeight} lbs` : '—'],
    ['30-day change', weightChange !== null ? `${weightChange > 0 ? '+' : ''}${weightChange} lbs` : '—'],
    ['Today\'s calories', targets?.target_calories ? `${todaysCalories} / ${targets.target_calories}` : `${todaysCalories}`],
    ['Sessions this week', `${sessionsThisWeek}`],
  ];

  document.getElementById('dStats').innerHTML = tiles.map(([label, value]) => `
    <div class="stat-chip"><span>${value}</span>${label}</div>
  `).join('');
}

function renderWeightChart(rows) {
  const labels = rows.map(r => formatDateShort(r.logged_at));
  const values = rows.map(r => r.weight_lbs);

  const ctx = document.getElementById('dWeightChart').getContext('2d');
  if (dWeightChartInstance) dWeightChartInstance.destroy();
  dWeightChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Weight (lbs)',
        data: values,
        borderColor: '#0F7A6E',
        backgroundColor: 'rgba(15,122,110,0.1)',
        tension: 0.25,
        fill: true,
        pointRadius: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { ticks: { font: { size: 11 } } }, x: { ticks: { font: { size: 10 } } } },
    },
  });
}

function renderTodayMacros(rows, targets) {
  const today = todayISO();
  const todays = rows.filter(r => r.logged_at === today);
  const totals = todays.reduce((acc, r) => ({
    calories: acc.calories + Number(r.calories || 0),
    protein_g: acc.protein_g + Number(r.protein_g || 0),
    carbs_g: acc.carbs_g + Number(r.carbs_g || 0),
    fat_g: acc.fat_g + Number(r.fat_g || 0),
  }), { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });

  const bars = [
    ['Calories', totals.calories, targets?.target_calories, ''],
    ['Protein', totals.protein_g, targets?.target_protein_g, 'g'],
    ['Carbs', totals.carbs_g, targets?.target_carbs_g, 'g'],
    ['Fat', totals.fat_g, targets?.target_fat_g, 'g'],
  ];

  const el = document.getElementById('dMacros');
  el.innerHTML = bars.map(([label, value, target, unit]) => {
    const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
    const over = target && value > target;
    const targetText = target ? ` / ${target}${unit}` : '';
    return `
      <div class="progress-row">
        <div class="progress-label"><span>${label}</span><b>${round1(value)}${unit}${targetText}</b></div>
        <div class="progress-track"><div class="progress-fill${over ? ' over' : ''}" style="width:${target ? pct : 0}%"></div></div>
      </div>
    `;
  }).join('') || '<div class="empty-note">Set targets on the Targets page.</div>';
}

function renderCalorieChart(rows, targets, exercises) {
  const byDay = {};
  rows.forEach(r => {
    byDay[r.logged_at] = (byDay[r.logged_at] || 0) + Number(r.calories || 0);
  });
  const days = Object.keys(byDay).sort();
  const labels = days.map(formatDateShort);
  const values = days.map(d => byDay[d]);
  const dayActivity = buildDayActivity(exercises);

  const CARDIO_COLOR = '#1B5EAB';
  const STRENGTH_COLOR = '#0F7A6E';

  const datasets = [
    {
      label: 'Calories',
      data: values,
      borderColor: '#A86300',
      backgroundColor: 'rgba(168,99,0,0.1)',
      tension: 0.25,
      fill: true,
      pointRadius: 2,
    },
    activityMarkerDataset(days, dayActivity, CARDIO_COLOR, STRENGTH_COLOR),
  ];
  const hasTarget = !!targets?.target_calories;
  if (hasTarget) {
    datasets.push(targetLineDataset('Target', days.length, targets.target_calories));
  }

  const ctx = document.getElementById('dCalorieChart').getContext('2d');
  if (dCalorieChartInstance) dCalorieChartInstance.destroy();
  dCalorieChartInstance = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: hasTarget, labels: { boxWidth: 12, font: { size: 11 }, filter: (item) => item.text !== 'Activity' } },
        tooltip: {
          filter: (item) => item.datasetIndex !== 1,
          callbacks: {
            afterLabel: (item) => {
              if (item.datasetIndex !== 0) return '';
              const activity = dayActivity[days[item.dataIndex]];
              if (activity?.cardio) return 'Cardio day';
              if (activity?.strength) return 'Lift/core day';
              return '';
            },
          },
        },
      },
      scales: {
        y: { beginAtZero: true, ticks: { font: { size: 11 } } },
        yActivity: { display: false, min: -0.2, max: 1 },
        x: { ticks: { font: { size: 10 } } },
      },
    },
  });
}

// A row of small "R"/"L" letter markers pinned to the bottom of the chart
// (via a hidden secondary axis) instead of replacing the calorie line's own
// points — keeps the actual data line uncluttered.
function activityMarkerDataset(days, dayActivity, cardioColor, strengthColor) {
  return {
    label: 'Activity',
    yAxisID: 'yActivity',
    data: days.map(() => 0),
    showLine: false,
    pointStyle: (pctx) => {
      const activity = dayActivity[days[pctx.dataIndex]];
      if (activity?.cardio) return letterIconCanvas('R', cardioColor);
      if (activity?.strength) return letterIconCanvas('L', strengthColor);
      return 'circle';
    },
    pointRadius: (pctx) => {
      const activity = dayActivity[days[pctx.dataIndex]];
      return (activity?.cardio || activity?.strength) ? 7 : 0;
    },
    pointHoverRadius: (pctx) => {
      const activity = dayActivity[days[pctx.dataIndex]];
      return (activity?.cardio || activity?.strength) ? 8 : 0;
    },
  };
}

function renderMacroGramChart(rows, targets) {
  const byDay = {};
  rows.forEach(r => {
    if (!byDay[r.logged_at]) byDay[r.logged_at] = { protein_g: 0, carbs_g: 0, fat_g: 0 };
    byDay[r.logged_at].protein_g += Number(r.protein_g || 0);
    byDay[r.logged_at].carbs_g += Number(r.carbs_g || 0);
    byDay[r.logged_at].fat_g += Number(r.fat_g || 0);
  });
  const days = Object.keys(byDay).sort();
  const labels = days.map(formatDateShort);

  const series = [
    ['Protein (g)', 'protein_g', '#0F7A6E', 'target_protein_g'],
    ['Carbs (g)', 'carbs_g', '#1B5EAB', 'target_carbs_g'],
    ['Fat (g)', 'fat_g', '#A86300', 'target_fat_g'],
  ];

  const datasets = [];
  series.forEach(([label, key, color, targetKey]) => {
    datasets.push({
      label,
      data: days.map(d => byDay[d][key]),
      borderColor: color,
      backgroundColor: 'transparent',
      tension: 0.25,
      pointRadius: 2,
    });
    // Target lines start hidden (toggle via legend) — 6 lines at once was too busy.
    if (targets?.[targetKey]) {
      datasets.push(targetLineDataset(`${label} target`, days.length, targets[targetKey], true));
    }
  });

  const ctx = document.getElementById('dMacroChart').getContext('2d');
  if (dMacroChartInstance) dMacroChartInstance.destroy();
  dMacroChartInstance = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: true, position: 'top', labels: { boxWidth: 12, font: { size: 11 } } } },
      scales: {
        y: { beginAtZero: true, ticks: { font: { size: 11 } } },
        x: { ticks: { font: { size: 10 } } },
      },
    },
  });
}

function renderExerciseCounts(rows) {
  const counts = { cardio: 0, lifting: 0, core: 0 };
  rows.forEach(r => {
    if (counts[r.category] != null) counts[r.category]++;
  });

  const tiles = EXERCISE_CATEGORIES.map(cat => [CATEGORY_LABELS[cat], counts[cat]]);
  tiles.push(['Total', rows.length]);

  document.getElementById('dExerciseCounts').innerHTML = tiles.map(([label, value]) => `
    <div class="stat-chip"><span>${value}</span>${label}</div>
  `).join('');
}

// Progress wheel for the milestone set on the Targets page. Counts cardio
// miles logged between its start and end dates.
async function loadMilestone(targets) {
  const hasMilestone = !!(targets?.milestone_start && targets.milestone_end && targets.milestone_target_mi);
  document.getElementById('dMilestoneEmpty').style.display = hasMilestone ? 'none' : '';
  document.getElementById('dMilestoneBody').style.display = hasMilestone ? '' : 'none';
  if (!hasMilestone) return;

  const milestone = {
    title: targets.milestone_title || 'Milestone',
    start: targets.milestone_start,
    end: targets.milestone_end,
    miles: Number(targets.milestone_target_mi),
  };
  document.getElementById('dMilestoneTitle').textContent =
    `${milestone.title} (${formatDateRange(milestone.start, milestone.end)})`;

  const { data: runs, error } = await supabaseClient
    .from('exercise_entries')
    .select('logged_at, distance_mi')
    .eq('category', 'cardio')
    .gte('logged_at', milestone.start)
    .lte('logged_at', milestone.end);

  if (error) return;

  renderMilestone(milestone, runs || []);
}

// "Aug 1 – Dec 31, 2026", or with both years when they differ.
function formatDateRange(start, end) {
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  const from = formatDateShort(start) + (startYear === endYear ? '' : `, ${startYear}`);
  return `${from} – ${formatDateShort(end)}, ${endYear}`;
}

function renderMilestone(milestone, runs) {
  const milesSoFar = runs.reduce((sum, r) => sum + Number(r.distance_mi || 0), 0);
  const remaining = Math.max(milestone.miles - milesSoFar, 0);
  const pct = Math.min(100, (milesSoFar / milestone.miles) * 100);

  document.getElementById('dMilestoneMiles').textContent = `${round1(milesSoFar)} mi`;
  document.getElementById('dMilestonePct').textContent = `${Math.round(pct)}% of ${milestone.miles} mi`;

  const ctx = document.getElementById('dMilestoneChart').getContext('2d');
  if (dMilestoneChartInstance) dMilestoneChartInstance.destroy();
  dMilestoneChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      datasets: [{
        data: [milesSoFar, remaining],
        backgroundColor: ['#0F7A6E', '#E2DED7'],
        borderWidth: 0,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '78%',
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
    },
  });

  const today = todayISO();
  const weekStart = weekStartISO(today);
  const thisWeekMiles = runs
    .filter(r => r.logged_at >= weekStart && r.logged_at <= today)
    .reduce((sum, r) => sum + Number(r.distance_mi || 0), 0);

  // Before the start date, measure from the start rather than from today.
  const from = new Date((today > milestone.start ? today : milestone.start) + 'T00:00:00');
  const endDate = new Date(milestone.end + 'T00:00:00');
  const daysRemaining = Math.max(0, Math.round((endDate - from) / 86400000));
  const weeksRemaining = daysRemaining / 7;

  // With under a week left, the pace is simply the miles still to go.
  let pace = `${round1(remaining / Math.max(weeksRemaining, 1))} mi/wk`;
  if (remaining === 0) pace = 'Goal met';
  else if (today > milestone.end) pace = 'Ended';

  const tiles = [
    ['This week', `${round1(thisWeekMiles)} mi`],
    ['Pace needed', pace],
    ['Weeks left', `${Math.ceil(weeksRemaining)}`],
  ];

  document.getElementById('dMilestoneStats').innerHTML = tiles.map(([label, value]) => `
    <div class="stat-chip"><span>${value}</span>${label}</div>
  `).join('');
}
