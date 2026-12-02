import {config, getStatus} from './data.js';
import {initTelemetry} from './telemetry.js';
import {initPlay, setJevAvailable} from './play.js';
import {initSim, refreshSavedRuns} from './sim.js';
import {initReplay, refreshReplayRuns} from './replay.js';

const $ = s => document.querySelector(s);
const TABS = ['play', 'sim', 'replay'];

function selectTab(name) {
  for (const tab of TABS) {
    const active = tab === name;
    $(`#tab-${tab}`).setAttribute('aria-selected', active);
    $(`#view-${tab}`).hidden = !active;
  }
  if (name === 'sim') refreshSavedRuns();
  if (name === 'replay') refreshReplayRuns();
  history.replaceState(null, '', name === 'play' ? '#' : `#${name}`);
}

async function loadStatus() {
  const pill = $('#jev-status');
  try {
    const status = await getStatus();
    pill.textContent = status.static ? 'Demo · canlı Jev kapalı' : status.jev ? `Jev · ${status.model}` : 'Jev · anahtar yok';
    pill.classList.toggle('on', status.jev);
    setJevAvailable(status.jev);
  } catch {
    pill.textContent = 'Jev · sunucu yok';
    setJevAvailable(false);
  }
}

initTelemetry(config);
initPlay();
initSim();
initReplay();
for (const tab of TABS) $(`#tab-${tab}`).onclick = () => selectTab(tab);
selectTab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'play');
loadStatus();
