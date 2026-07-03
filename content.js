(() => {
  if (window.__rtlExtLoaded) return;
  window.__rtlExtLoaded = true;

  const HEBREW_RE = /[֐-׿]/;            // Hebrew block (letters + nikud)
  const BLOCK_SEL = 'p, div, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, dd, dt, figcaption, pre';
  const NESTED_BLOCK = 'p, div, ul, ol, table, li, h1, h2, h3, h4, h5, h6, blockquote, pre';
  const RTL_CLASS = 'rtl-ext-on';
  const HOST = location.hostname || location.origin;
  const KEY = 'site:' + HOST;

  // Per-site, persisted config. Re-applied on every visit.
  let cfg = { auto: false, whole: false, selectors: [] };
  let observer = null;
  let pickerOn = false;
  let scanScheduled = false;

  // --- injected styles ---
  const style = document.createElement('style');
  style.id = 'rtl-ext-style';
  const M = '.' + RTL_CLASS + ' ';
  style.textContent =
    // Force RTL base direction (not `plaintext`, which would derive base from the
    // first strong char — a leading Latin word like "pH" would wrongly flip the
    // whole line to LTR). Embedded Latin runs stay readable via the bidi algorithm.
    '.' + RTL_CLASS + '{direction:rtl !important;text-align:right !important;}' +
    // Keep formulas / code / sub-sup as LTR runs so e.g. H⁺ doesn't reorder into
    // ⁺H inside an RTL block. `embed` (not `isolate`): a superscript sits right
    // after a bare Latin letter (H<sup>+</sup>) — isolate would treat the sup as a
    // standalone neutral object and float it to the RTL (left) side, splitting it
    // from the H. embed keeps both at the same LTR level, contiguous.
    [M + '.katex', M + '.katex-display', M + 'code', M + 'kbd', M + 'samp',
     M + 'var', M + 'sub', M + 'sup', M + 'mjx-container', M + '.MathJax'].join(',') +
    '{direction:ltr !important;unicode-bidi:embed !important;}' +
    // Wrapper for plain-text scientific clusters (H⁺, HCO₃⁻, CO₂). isolate here is
    // correct: the whole cluster is inside the span, so it renders as one self-
    // contained LTR unit positioned at its logical spot in the RTL line.
    '.rtl-ext-ltr{direction:ltr !important;unicode-bidi:isolate !important;}' +
    '.rtl-ext-pick-hover{outline:2px solid #4f8cff !important;outline-offset:1px !important;cursor:crosshair !important;background:rgba(79,140,255,.08) !important;}';
  (document.head || document.documentElement).appendChild(style);

  // --- helpers ---
  const hasText = (el) => (el.textContent || '').trim().length > 0;
  const hasHebrew = (el) => HEBREW_RE.test(el.textContent || '');
  // Innermost text block only: skip wrappers that contain other blocks, so we
  // flip the actual paragraph and not its giant container.
  const isLeafBlock = (el) => !el.querySelector(NESTED_BLOCK);
  const flip = (el) => { if (el && el.classList && !el.classList.contains(RTL_CLASS)) el.classList.add(RTL_CLASS); };

  // Latin clusters that carry a super/subscript sign (H⁺, HCO₃⁻, CO₂, H₂CO₃) are
  // plain text — the sign char is bidi-neutral, so in an RTL block it floats to the
  // wrong side. CSS can't target characters, so wrap each such cluster in an
  // isolated-LTR span. Plain words (pH, ppm) already read fine and are left alone.
  const SUP = '°²³¹⁰-₟'; // ° ² ³ ¹ + super/subscript block
  const CLUSTER = new RegExp('[A-Za-z][A-Za-z0-9' + SUP + ']*', 'g');
  const HAS_SUP = new RegExp('[' + SUP + ']');
  const SKIP_WRAP = '.rtl-ext-ltr, code, kbd, samp, .katex, mjx-container, .MathJax, script, style';

  function wrapLatin(block) {
    if (!block || !block.textContent || !HAS_SUP.test(block.textContent)) return;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !HAS_SUP.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (p && p.closest && p.closest(SKIP_WRAP)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const targets = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) targets.push(n);
    targets.forEach((node) => {
      const text = node.nodeValue;
      const frag = document.createDocumentFragment();
      let last = 0, m, wrapped = false;
      CLUSTER.lastIndex = 0;
      while ((m = CLUSTER.exec(text))) {
        if (!HAS_SUP.test(m[0])) continue; // plain word — leave in place
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const span = document.createElement('span');
        span.className = 'rtl-ext-ltr';
        span.textContent = m[0];
        frag.appendChild(span);
        last = m.index + m[0].length;
        wrapped = true;
      }
      if (!wrapped) return;
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      try { node.parentNode.replaceChild(frag, node); } catch (_e) { /* node detached mid-stream */ }
    });
  }

  // Flip the element, plus its list ancestors so the marker (1. 2. 3.) moves to
  // the right side too — markers follow the <li>/<ol> direction, not the inner block.
  const flipWithContext = (el) => {
    flip(el);
    if (el && el.closest) {
      flip(el.closest('li'));
      flip(el.closest('ol, ul'));
    }
    wrapLatin(el);
  };

  // Structural, content-independent selector so the same section can be found
  // again on a later visit even though its text changed.
  function cssPath(el) {
    if (!el || el.nodeType !== 1) return null;
    const parts = [];
    while (el && el.nodeType === 1 && el !== document.documentElement) {
      let sel = el.tagName.toLowerCase();
      const parent = el.parentElement;
      if (parent) {
        const sibs = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
        if (sibs.length > 1) sel += ':nth-of-type(' + (sibs.indexOf(el) + 1) + ')';
      }
      parts.unshift(sel);
      if (el.tagName.toLowerCase() === 'body') break;
      el = parent;
    }
    return parts.join(' > ');
  }

  // --- appliers ---
  function applyHebrew(root) {
    root = root || document.body;
    if (!root || !root.querySelectorAll) return;
    if (root.nodeType === 1 && root.matches && root.matches(BLOCK_SEL) && hasHebrew(root) && isLeafBlock(root)) flipWithContext(root);
    root.querySelectorAll(BLOCK_SEL).forEach((el) => { if (hasHebrew(el) && isLeafBlock(el)) flipWithContext(el); });
  }
  function applyWhole() {
    document.querySelectorAll(BLOCK_SEL).forEach((el) => { if (hasText(el) && isLeafBlock(el)) flipWithContext(el); });
  }
  function applySelectors() {
    cfg.selectors.forEach((sel) => {
      try { document.querySelectorAll(sel).forEach(flipWithContext); } catch (_e) { /* stale/invalid selector */ }
    });
  }
  function applyAll() {
    if (cfg.auto) applyHebrew();
    if (cfg.selectors.length) applySelectors();
    if (cfg.whole) applyWhole();
  }
  function clearAll() {
    document.querySelectorAll('.' + RTL_CLASS).forEach((el) => el.classList.remove(RTL_CLASS));
  }

  const active = () => cfg.auto || cfg.whole || cfg.selectors.length > 0;

  function ensureObserver() {
    if (active() && !observer && document.body) {
      observer = new MutationObserver(() => {
        if (scanScheduled) return;
        scanScheduled = true;
        requestAnimationFrame(() => { scanScheduled = false; applyAll(); });
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    } else if (!active() && observer) {
      observer.disconnect();
      observer = null;
    }
  }

  // Recompute the whole visual state from cfg (RTL classes are derived state).
  function refresh() {
    clearAll();
    applyAll();
    ensureObserver();
  }

  function save() {
    chrome.storage.local.set({ [KEY]: cfg });
  }

  // --- element picker ---
  let hoverEl = null;
  const onMove = (e) => {
    if (hoverEl && hoverEl !== e.target) hoverEl.classList.remove('rtl-ext-pick-hover');
    hoverEl = e.target;
    if (hoverEl && hoverEl.classList) hoverEl.classList.add('rtl-ext-pick-hover');
  };
  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.target;
    if (el && el.classList) {
      el.classList.remove('rtl-ext-pick-hover');
      const sel = cssPath(el);
      const i = cfg.selectors.indexOf(sel);
      if (i >= 0 || el.classList.contains(RTL_CLASS)) {
        // already flipped → unselect
        if (i >= 0) cfg.selectors.splice(i, 1);
        el.classList.remove(RTL_CLASS);
      } else if (sel) {
        cfg.selectors.push(sel);
        flipWithContext(el);
      }
      save();
      ensureObserver();
    }
    stopPicker();
  };
  const onEsc = (e) => { if (e.key === 'Escape') stopPicker(); };

  function startPicker() {
    if (pickerOn) return;
    pickerOn = true;
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onEsc, true);
  }
  function stopPicker() {
    pickerOn = false;
    if (hoverEl && hoverEl.classList) hoverEl.classList.remove('rtl-ext-pick-hover');
    hoverEl = null;
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onEsc, true);
  }

  // --- messaging from popup / shortcuts ---
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg && msg.type) {
      case 'getState':
        sendResponse({ host: HOST, auto: cfg.auto, whole: cfg.whole, selectors: cfg.selectors.length, pickerOn });
        break;
      case 'setAuto':
        cfg.auto = !!msg.value; save(); refresh();
        sendResponse({ auto: cfg.auto });
        break;
      case 'toggleAuto':
        cfg.auto = !cfg.auto; save(); refresh();
        sendResponse({ auto: cfg.auto });
        break;
      case 'setWhole':
        cfg.whole = !!msg.value; save(); refresh();
        sendResponse({ whole: cfg.whole });
        break;
      case 'pick':
        startPicker(); sendResponse({ ok: true });
        break;
      case 'reset':
        cfg = { auto: false, whole: false, selectors: [] };
        stopPicker();
        chrome.storage.local.remove(KEY);
        clearAll(); ensureObserver();
        sendResponse({ ok: true });
        break;
    }
    return true; // async sendResponse
  });

  // --- restore persisted state for this site on load ---
  chrome.storage.local.get([KEY], (res) => {
    const saved = res && res[KEY];
    if (saved) cfg = { auto: !!saved.auto, whole: !!saved.whole, selectors: Array.isArray(saved.selectors) ? saved.selectors : [] };
    const start = () => { applyAll(); ensureObserver(); };
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
  });
})();
