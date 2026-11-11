import {initPlay, setJevAvailable} from './play.js';
import {initSim, refreshSavedRuns} from './sim.js';

const $ = s => document.querySelector(s);

function selectTab(name) {
  for (const tab of ['play', 'sim']) {
    const active = tab === name;
    $(`#tab-${tab}`).setAttribute('aria-selected', active);
    $(`#view-${tab}`).hidden = !active;
  }
  if (name === 'sim') refreshSavedRuns();
  history.replaceState(null, '', name === 'sim' ? '#sim' : '#');
}

async function loadStatus() {
  const pill = $('#jev-status');
  try {
    const status = await (await fetch('/api/status')).json();
    pill.textContent = status.jev ? `Jev · ${status.model}` : 'Jev · anahtar yok';
    pill.classList.toggle('on', status.jev);
    setJevAvailable(status.jev);
  } catch {
    pill.textContent = 'Jev · sunucu yok';
    setJevAvailable(false);
  }
}

initPlay();
initSim();
$('#tab-play').onclick = () => selectTab('play');
$('#tab-sim').onclick = () => selectTab('sim');
selectTab(location.hash === '#sim' ? 'sim' : 'play');
loadStatus();
