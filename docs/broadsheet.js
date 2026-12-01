// docs/broadsheet.js — Shared Masthead, Nav Highlight Fix & Chart.js Newsprint Ink Plugin
(() => {
  'use strict';

  const curPage = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();

  // 1. Fix active navigation pill across all pages (even if <nav> is missing id="main-nav")
  document.querySelectorAll('header nav a').forEach((a) => {
    const href = (a.getAttribute('href') || '').toLowerCase();
    const isMatch = href === curPage || (curPage === '' && href === 'index.html');
    if (isMatch) {
      a.classList.remove('text-slate-300', 'hover:text-white');
      a.classList.add('bg-orange-500', 'text-white', 'shadow');
    } else {
      a.classList.remove('bg-orange-500', 'text-white', 'shadow');
      a.classList.add('text-slate-300', 'hover:text-white');
    }
  });

  // 2. Inject interior "The Consensus" broadsheet section masthead at top of <main>
  const SECTION_META = {
    'ratings.html': {
      code: 'Section A • Power Ratings',
      title: 'Power Ratings & National Comparisons',
      sub: 'All 365 Division I programs across Consensus, Injury-Adjusted Live, AV Poll, NCAA NET & Human Polls.'
    },
    'models.html': {
      code: 'Section B • Model Performance',
      title: 'Simulation Models & Daily Slate Ledger',
      sub: '6 simulation engines audited across 10 confidence tiers, cross-model agreement cohorts & daily game grades.'
    },
    'climate.html': {
      code: 'Section C • Climate & Matchup Lab',
      title: 'National Landscape & Monte Carlo Lab',
      sub: 'Conference power hierarchy, rank stock watch, injury deltas & live custom head-to-head simulations.'
    },
    'bracket.html': {
      code: 'Section D • 2027 Bracketology',
      title: '76-Team NCAA Tournament Projection',
      sub: 'Interactive 4-region visual bracket, Dayton Opening Round, bubble cutline & national bracketologist comparison.'
    }
  };

  const mainEl = document.querySelector('body > main');
  const meta = SECTION_META[curPage];
  if (mainEl && meta && !document.getElementById('bs-section-masthead')) {
    const dateStr = new Date().toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    });

    const mast = document.createElement('section');
    mast.id = 'bs-section-masthead';
    mast.className = 'bs-masthead';
    mast.innerHTML = `
      <div class="bs-masthead-top">
        <span style="color:#9a3412;font-weight:700;">● ${meta.code}</span>
        <span>${dateStr}</span>
        <a href="index.html" style="color:#181512;font-weight:700;text-decoration:underline;text-underline-offset:2px;">← Return to Front Page</a>
      </div>
      <div class="bs-masthead-main">
        <a href="index.html" class="bs-masthead-brand" title="The Consensus Front Page">The Consensus</a>
        <div style="text-align:right;">
          <div class="bs-masthead-section">${meta.title}</div>
          <div class="bs-masthead-sub">${meta.sub}</div>
        </div>
      </div>
    `;

    const banner = document.getElementById('data-load-banner');
    if (banner && banner.parentElement === mainEl) {
      banner.insertAdjacentElement('afterend', mast);
    } else {
      mainEl.prepend(mast);
    }
  }

  // 3. Restyle all Chart.js charts (ratings, models, climate) to crisp print ink on newsprint
  const INK_REMAP = {
    '#f97316': '#c2410c', // orange -> burnt sienna
    '#38bdf8': '#0369a1', // sky -> print blue
    '#10b981': '#047857', // emerald -> forest ink
    '#a855f7': '#7e22ce', // purple -> deep plum
    '#2dd4bf': '#0f766e', // teal -> deep teal
    '#facc15': '#b45309', // yellow -> readable ochre
    '#64748b': '#6f675b'  // slate -> warm newsprint muted
  };

  const mapInkColor = (val) => {
    if (typeof val === 'string') return INK_REMAP[val.toLowerCase()] || val;
    if (Array.isArray(val)) return val.map((c) => INK_REMAP[String(c).toLowerCase()] || c);
    return val;
  };

  if (typeof window.Chart !== 'undefined') {
    window.Chart.register({
      id: 'consensusNewsprintInk',
      beforeUpdate(chart) {
        const scales = chart.options?.scales || {};
        Object.values(scales).forEach((axis) => {
          if (!axis) return;
          if (axis.grid && axis.grid.display !== false) {
            axis.grid.color = 'rgba(31, 27, 23, 0.14)';
          }
          if (axis.ticks) {
            axis.ticks.color = '#4a443b';
          }
          if (axis.title) {
            axis.title.color = '#4a443b';
          }
          axis.border = { ...(axis.border || {}), color: 'rgba(31, 27, 23, 0.35)' };
        });

        const legendLabels = chart.options?.plugins?.legend?.labels;
        if (legendLabels) legendLabels.color = '#181512';

        const tooltip = chart.options?.plugins?.tooltip;
        if (tooltip && tooltip.enabled !== false) {
          tooltip.backgroundColor = '#181512';
          tooltip.titleColor = '#f3ede0';
          tooltip.bodyColor = '#e8e0ce';
          tooltip.borderColor = '#9a3412';
          tooltip.borderWidth = 1;
        }

        const isScatter = chart.config?.type === 'scatter';
        (chart.data?.datasets || []).forEach((ds) => {
          if (ds.backgroundColor) ds.backgroundColor = mapInkColor(ds.backgroundColor);
          if (isScatter) {
            ds.borderColor = '#f3ede0';
          } else if (ds.borderColor) {
            ds.borderColor = mapInkColor(ds.borderColor);
          }
        });
      }
    });
  }
})();