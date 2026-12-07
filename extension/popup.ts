import { clearTeacherCache, loadFilterConfig, loadTeacherCache } from './storage';

async function init(): Promise<void> {
  const statsEl = document.getElementById('cache-stats');
  const clearBtn = document.getElementById('clear-cache-btn') as HTMLButtonElement | null;

  const renderStats = async () => {
    const [cache, config] = await Promise.all([loadTeacherCache(), loadFilterConfig()]);
    const count = Object.keys(cache).length;
    const durText =
      config.selectedDurations.length > 0
        ? config.selectedDurations.map((d) => `${d}m`).join(', ')
        : 'Any duration';

    if (statsEl) {
      statsEl.textContent = `Cached teacher profiles: ${count} · Active filter: ${durText}`;
    }
  };

  await renderStats();

  clearBtn?.addEventListener('click', async () => {
    await clearTeacherCache();
    await renderStats();
  });
}

void init();
