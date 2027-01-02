/**
 * nav.js
 * Injects shared navigation into every page.
 * Call initNav() with the current page key to highlight the active tab.
 * Icons are self-contained here (not utils.js) since not every page loads
 * utils.js before nav.js.
 */

const NAV_ICON_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

const NAV_ICONS = {
  dashboard: `<svg ${NAV_ICON_ATTRS}><line x1="4" y1="20" x2="4" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="20" y1="20" x2="20" y2="14"/></svg>`,
  weight: `<svg ${NAV_ICON_ATTRS}><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="12" cy="13" r="4"/><line x1="12" y1="13" x2="12" y2="10"/></svg>`,
  exercise: `<svg ${NAV_ICON_ATTRS}><rect x="1" y="8" width="4" height="8" rx="1"/><rect x="19" y="8" width="4" height="8" rx="1"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  running: `<svg ${NAV_ICON_ATTRS}><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
  macros: `<svg ${NAV_ICON_ATTRS}><line x1="4" y1="2" x2="4" y2="7"/><line x1="6" y1="2" x2="6" y2="7"/><line x1="8" y1="2" x2="8" y2="7"/><path d="M4 7v2a2 2 0 0 0 4 0V7"/><line x1="6" y1="9" x2="6" y2="22"/><path d="M17 2c-1.5 2.5-1.5 5.5 0 8v12"/></svg>`,
  recipes: `<svg ${NAV_ICON_ATTRS}><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
  goals: `<svg ${NAV_ICON_ATTRS}><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>`,
};

const NAV_LINKS = [
  { key: 'dashboard', label: 'Dashboard', href: 'index.html' },
  { key: 'weight',    label: 'Weight',    href: 'weight.html' },
  { key: 'exercise',  label: 'Exercise',  href: 'exercise.html' },
  { key: 'running',   label: 'Running',   href: 'running.html' },
  { key: 'macros',    label: 'Macros',    href: 'macros.html' },
  { key: 'recipes',   label: 'Recipes',   href: 'recipes.html' },
  { key: 'goals',     label: 'Targets',   href: 'goals.html' },
];

const NAV_CHEVRON = `<svg ${NAV_ICON_ATTRS}><polyline points="6 9 12 15 18 9"/></svg>`;
const NAV_CHECK = `<svg ${NAV_ICON_ATTRS}><polyline points="20 6 9 17 4 12"/></svg>`;

function initNav(activePage) {
  const nav = document.getElementById('main-nav');
  if (!nav) return;

  const current = NAV_LINKS.find(link => link.key === activePage) || NAV_LINKS[0];

  nav.classList.add('nav-menu');
  nav.innerHTML = `
    <button type="button" class="nav-toggle" id="nav-toggle" aria-haspopup="true" aria-expanded="false" aria-controls="nav-dropdown">
      <span class="nav-icon">${NAV_ICONS[current.key]}</span>
      <span class="nav-toggle-label">${current.label}</span>
      <span class="nav-chevron">${NAV_CHEVRON}</span>
    </button>
    <div class="nav-dropdown" id="nav-dropdown" hidden>
      ${NAV_LINKS.map(link => {
        const isActive = link.key === current.key;
        return `<a href="${link.href}" class="nav-link ${isActive ? 'nav-link--active' : ''}"${isActive ? ' aria-current="page"' : ''}><span class="nav-icon">${NAV_ICONS[link.key]}</span><span class="nav-link-label">${link.label}</span>${isActive ? `<span class="nav-check">${NAV_CHECK}</span>` : ''}</a>`;
      }).join('')}
    </div>`;

  const toggle = nav.querySelector('#nav-toggle');
  const menu = nav.querySelector('#nav-dropdown');

  function setOpen(open) {
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('nav-menu--open', open);
  }

  toggle.addEventListener('click', e => {
    e.stopPropagation();
    setOpen(menu.hidden);
  });
  document.addEventListener('click', e => {
    if (!menu.hidden && !nav.contains(e.target)) setOpen(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !menu.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  menu.addEventListener('click', e => {
    if (e.target.closest('a')) setOpen(false);
  });
}
