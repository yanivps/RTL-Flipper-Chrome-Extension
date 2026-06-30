const autoEl = document.getElementById('auto');
const wholeEl = document.getElementById('whole');
const pickEl = document.getElementById('pick');
const resetEl = document.getElementById('reset');
const hostEl = document.getElementById('host');
const selInfo = document.getElementById('selinfo');

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function send(type, extra) {
  const tab = await activeTab();
  if (!tab || !tab.id) return null;
  try {
    return await chrome.tabs.sendMessage(tab.id, Object.assign({ type }, extra));
  } catch (_e) {
    return null; // no content script on this page (chrome://, web store…)
  }
}

function render(state) {
  if (!state) {
    hostEl.textContent = 'Not available on this page';
    autoEl.disabled = wholeEl.disabled = pickEl.disabled = resetEl.disabled = true;
    return;
  }
  hostEl.textContent = state.host || '';
  autoEl.checked = !!state.auto;
  wholeEl.checked = !!state.whole;
  selInfo.textContent = state.selectors
    ? state.selectors + ' saved section' + (state.selectors > 1 ? 's' : '') + ' on this site'
    : 'No saved sections yet';
}

(async () => render(await send('getState')))();

autoEl.addEventListener('change', () => send('setAuto', { value: autoEl.checked }));
wholeEl.addEventListener('change', () => send('setWhole', { value: wholeEl.checked }));

pickEl.addEventListener('click', async () => {
  await send('pick');
  window.close(); // close popup so the user can click the page
});

resetEl.addEventListener('click', async () => {
  await send('reset');
  render(await send('getState'));
});
