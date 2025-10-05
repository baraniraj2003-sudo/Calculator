/* Utility: parse a localized numeric string like 124,850.00 or 124.850,00 */
function parseNumeric(input) {
  if (input == null) return NaN;
  const s = String(input)
    .replace(/[\s\u00A0\u2007\u202F\u2212]/g, '') // remove spaces, thin/non‑breaking, unicode minus
    .replace(/[^0-9.,-]/g, '');

  // Heuristic: if both separators exist, last occurrence is decimal
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let normalized = s;
  if (lastDot !== -1 && lastComma !== -1) {
    const decimalIsDot = lastDot > lastComma;
    normalized = s.replace(decimalIsDot ? /,/g : /\./g, '');
    normalized = normalized.replace(decimalIsDot ? /\./ : /,/ , '.');
  } else {
    // only one of them or none
    if ((s.match(/,/g) || []).length > 1) {
      normalized = s.replace(/,/g, '');
    } else if ((s.match(/\./g) || []).length > 1) {
      normalized = s.replace(/\./g, '');
    } else {
      normalized = s.replace(',', '.');
    }
  }
  return Number(normalized);
}

function formatNumberWithDec(n, decimals) {
  if (!isFinite(n)) return '—';
  const d = Math.min(Math.max(decimals ?? 2, 0), 8);
  return n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
}

function countDecimalsFromString(s) {
  if (!s) return 0;
  const m = String(s).match(/\.(\d+)/);
  return m ? m[1].length : 0;
}

async function copyToClipboardReliable(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    throw new Error('Clipboard API not available in this context');
  } catch (_) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      console.error('Fallback copy failed', e);
      return false;
    }
  }
}

function extractFromOHLC(text) {
  if (!text) return {};
  const t = text.replace(/[\u00A0\u2007\u202F]/g, ' ').replace(/\s+/g, ' ').trim();

  // 1) Numeric-only extraction preserving commas/decimals (supports no/any decimals)
  const strictMatches = t.match(/[0-9,]*\.?\d+/g) || [];
  if (strictMatches.length >= 3) {
    return {
      H: parseNumeric(strictMatches[0]),
      L: parseNumeric(strictMatches[1]),
      C: parseNumeric(strictMatches[2]),
      Hs: strictMatches[0],
      Ls: strictMatches[1],
      Cs: strictMatches[2],
    };
  }

  // 2) Labeled fallback (handles odd OCR placements)
  const tryMatch = (patterns) => {
    for (const p of patterns) {
      const m = p.exec(t);
      if (m && m[1]) return m[1];
    }
    return undefined;
  };

  const numberPattern = '([0-9][0-9.,\-\u2212\s\u00A0\u2007\u202F]*)';
  const Hs = tryMatch([
    new RegExp(`\\bH\\s*[:=]?\\s*${numberPattern}`, 'i'),
    new RegExp(`\\bHigh\\s*[:=]?\\s*${numberPattern}`, 'i'),
    new RegExp(`\\bH${numberPattern}`, 'i'),
  ]);
  const Ls = tryMatch([
    new RegExp(`\\bL\\s*[:=]?\\s*${numberPattern}`, 'i'),
    new RegExp(`\\bLow\\s*[:=]?\\s*${numberPattern}`, 'i'),
    new RegExp(`\\bL${numberPattern}`, 'i'),
  ]);
  const Cs = tryMatch([
    new RegExp(`\\bC\\s*[:=]?\\s*${numberPattern}`, 'i'),
    new RegExp(`\\bClose\\s*[:=]?\\s*${numberPattern}`, 'i'),
    new RegExp(`\\bC${numberPattern}`, 'i'),
  ]);

  // 3) Unlabeled fallback: first three numeric-like tokens
  if (![Hs, Ls, Cs].some(Boolean)) {
    const tokens = (t.match(/[0-9,]*\.?\d+/g) || []);
    if (tokens.length >= 3) {
      return { H: parseNumeric(tokens[0]), L: parseNumeric(tokens[1]), C: parseNumeric(tokens[2]), Hs: tokens[0], Ls: tokens[1], Cs: tokens[2] };
    }
  }

  return {
    H: isFinite(parseNumeric(Hs)) ? parseNumeric(Hs) : undefined,
    L: isFinite(parseNumeric(Ls)) ? parseNumeric(Ls) : undefined,
    C: isFinite(parseNumeric(Cs)) ? parseNumeric(Cs) : undefined,
    Hs, Ls, Cs,
  };
}

function getValues() {
  const ohlcText = document.getElementById('ohlc').value;
  const fromText = extractFromOHLC(ohlcText);
  const H = isFinite(fromText.H) ? fromText.H : parseNumeric(document.getElementById('high').value);
  const L = isFinite(fromText.L) ? fromText.L : parseNumeric(document.getElementById('low').value);
  const C = isFinite(fromText.C) ? fromText.C : parseNumeric(document.getElementById('close').value);
  return { H, L, C };
}

function showOutput(values) {
  const out = document.getElementById('output');
  const { H, L, C } = values;
  if (![H, L, C].every(v => isFinite(v))) {
    out.innerHTML = '<span class="muted">Enter valid numbers for H, L, and C.</span>';
    return;
  }
  const sum = H + L + C;
  const avg = sum / 3;
  // Determine precision dynamically (2 for large prices; up to 4 for FX/crypto)
  const highStr = document.getElementById('high').value;
  const lowStr = document.getElementById('low').value;
  const closeStr = document.getElementById('close').value;
  const maxDec = Math.max(countDecimalsFromString(highStr), countDecimalsFromString(lowStr), countDecimalsFromString(closeStr));
  const decimals = Math.min(Math.max(maxDec || 2, 2), 4);

  // Typewriter-style reveal: append sections line-by-line
  out.innerHTML = '';
  const steps = [];
  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };

  steps.push(el(`<div class="title">Let's calculate <span class="chip">(H + L + C) / 3</span>:</div>`));
  steps.push(el(`<div class="math"><span class="line">H = ${formatNumberWithDec(H, decimals)}</span></div>`));
  steps.push(el(`<div class="math"><span class="line">L = ${formatNumberWithDec(L, decimals)}</span></div>`));
  steps.push(el(`<div class="math"><span class="line">C = ${formatNumberWithDec(C, decimals)}</span></div>`));
  steps.push(el(`<div class="math"><span class="line"><strong>Add them:</strong></span></div>`));
  steps.push(el(`<div class="math"><span class="line">${formatNumberWithDec(H, decimals)} + ${formatNumberWithDec(L, decimals)} + ${formatNumberWithDec(C, decimals)} = <strong>${formatNumberWithDec(sum, decimals)}</strong></span></div>`));
  steps.push(el(`<div class="math"><span class="line"><strong>Now divide by 3:</strong></span></div>`));
  steps.push(el(`<div class="math"><span class="line">${formatNumberWithDec(sum, decimals)} ÷ 3 = <strong>${formatNumberWithDec(avg, decimals)}</strong></span></div>`));
  steps.push(el(`
    <div class="answer">
      <span class="check">✅</span>
      <strong>Answer:</strong>
      <span id="finalValue">${formatNumberWithDec(avg, decimals)}</span>
      <button class="copy-btn" type="button" aria-label="Copy">📋</button>
    </div>
  `));

  let i = 0;
  const tick = () => {
    if (i >= steps.length) return;
    out.appendChild(steps[i]);
    i += 1;
    setTimeout(tick, i === 1 ? 200 : 120);
  };
  tick();

  // Wire copy after content is rendered
  setTimeout(() => {
    const btn = out.querySelector('.copy-btn');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      try {
        const val = document.getElementById('finalValue')?.textContent?.trim() || '';
        const ok = await copyToClipboardReliable(val);
        const old = btn.textContent;
        btn.textContent = ok ? '✅' : '❌';
        setTimeout(() => (btn.textContent = old), 900);
      } catch (e) {
        console.error('Copy failed', e);
      }
    });
  }, 80);
}

function fillInputsFromText() {
  const t = document.getElementById('ohlc').value;
  const { H, L, C, Hs, Ls, Cs } = extractFromOHLC(t);
  // Prefer original strings to preserve commas/decimals exactly
  if (Hs) document.getElementById('high').value = Hs;
  else if (isFinite(H)) document.getElementById('high').value = formatNumber(H);
  if (Ls) document.getElementById('low').value = Ls;
  else if (isFinite(L)) document.getElementById('low').value = formatNumber(L);
  if (Cs) document.getElementById('close').value = Cs;
  else if (isFinite(C)) document.getElementById('close').value = formatNumber(C);
}

document.getElementById('ohlc').addEventListener('input', () => {
  fillInputsFromText();
});

document.getElementById('calcBtn').addEventListener('click', () => {
  showOutput(getValues());
});

document.getElementById('clearBtn').addEventListener('click', () => {
  document.getElementById('ohlc').value = '';
  document.getElementById('high').value = '';
  document.getElementById('low').value = '';
  document.getElementById('close').value = '';
  document.getElementById('output').innerHTML = '';
});

// Prefill example for quick test
window.addEventListener('DOMContentLoaded', () => {
  // Start empty; rely on user input or OCR
  setupImageOCR();
});

function setupImageOCR() {
  const dz = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  const browseBtn = document.getElementById('browseBtn');
  const preview = document.getElementById('preview');
  const statusEl = document.getElementById('ocrStatus');

  function setStatus(text) { statusEl.textContent = text || ''; }

  function handleFiles(files) {
    const file = files && files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    preview.src = url;
    preview.style.display = 'block';
    runOCR(url);
  }

  function runOCR(imageUrl) {
    setStatus('Reading image...');
    Tesseract.recognize(imageUrl, 'eng', {
      logger: m => {
        if (m.status === 'recognizing text') {
          setStatus(`OCR: ${Math.round(m.progress * 100)}%`);
        }
      }
    }).then(res => {
      const text = res.data.text || '';
      document.getElementById('ohlc').value = text.trim();
      // Clear stale fields before applying fresh OCR values
      document.getElementById('high').value = '';
      document.getElementById('low').value = '';
      document.getElementById('close').value = '';
      fillInputsFromText();
      showOutput(getValues());
      setStatus('Done.');
      setTimeout(() => setStatus(''), 1200);
    }).catch(err => {
      console.error(err);
      setStatus('Could not read text. Try a clearer image.');
    });
  }

  dz.addEventListener('click', () => fileInput.click());
  browseBtn.addEventListener('click', (e) => { e.stopPropagation(); fileInput.click(); });
  fileInput.addEventListener('change', (e) => handleFiles(e.target.files));

  dz.addEventListener('dragover', (e) => { e.preventDefault(); });
  dz.addEventListener('drop', (e) => { e.preventDefault(); handleFiles(e.dataTransfer.files); });

  // Paste image from clipboard
  dz.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const it of items) {
      if (it.type.startsWith('image/')) {
        const file = it.getAsFile();
        handleFiles([file]);
        break;
      }
    }
  });
}


