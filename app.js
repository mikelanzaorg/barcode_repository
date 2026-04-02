// ============================================================
//  BARCODE SCANNER COMPARISON TOOL
//  Compares: ZXing-js | Quagga2 | BarcodeDetector API | html5-qrcode
// ============================================================

// ── State ─────────────────────────────────────────────────────
let activeScanner    = null;   // currently running scanner object
let activeScannerKey = null;   // key string, e.g. 'zxing'
let scanLog          = [];     // all scan results this session
let scanStartTime    = null;   // when the current scanner started (for timing)
let lastValue        = null;   // debounce: last detected barcode value
let lastValueTime    = 0;      // debounce: when it was detected

// ── Shortcuts ─────────────────────────────────────────────────
const $  = id => document.getElementById(id);
const container = () => $('scanner-container');

// ── Status badge ───────────────────────────────────────────────
function setStatus(state, text) {
  const badge = $('lib-status');
  badge.className = 'status-badge ' + state;
  badge.textContent = text;
}

// ── Debounced scan handler ─────────────────────────────────────
// Called by every scanner when a barcode is detected.
// Ignores the same value if detected within 1.5 seconds (avoids log spam).
function onDetected(value, format, libraryKey) {
  const now = Date.now();
  if (value === lastValue && now - lastValueTime < 1500) return;
  lastValue     = value;
  lastValueTime = now;

  const elapsed = scanStartTime ? now - scanStartTime : 0;
  scanStartTime = now;  // reset timer for next scan

  // Haptic feedback on phones that support it
  if (navigator.vibrate) navigator.vibrate(55);

  addToLog(value, String(format), libraryKey, elapsed);
}

// ── Log ───────────────────────────────────────────────────────
function addToLog(value, format, libraryKey, elapsedMs) {
  const entry = { value, format, libraryKey, elapsed: elapsedMs, time: new Date() };
  scanLog.unshift(entry);
  renderLastScan(entry);
  renderLog();
  renderStats();
}

function renderLastScan(entry) {
  $('last-scan').innerHTML = `
    <div class="scan-value">${entry.value}</div>
    <div class="scan-meta">${entry.format}&nbsp;&nbsp;·&nbsp;&nbsp;${entry.elapsed}&thinsp;ms</div>
  `;
}

function renderLog() {
  const el = $('scan-log');
  if (scanLog.length === 0) {
    el.innerHTML = '<div class="log-empty">No scans yet</div>';
    return;
  }
  el.innerHTML = scanLog.map(e => `
    <div class="log-entry">
      <span class="log-time">${fmtTime(e.time)}</span>
      <span class="log-lib ${e.libraryKey}">${SCANNERS[e.libraryKey].shortName}</span>
      <span class="log-value" title="${e.value}">${e.value}</span>
      <span class="log-format">${e.format}</span>
      <span class="log-ms">${e.elapsed}ms</span>
    </div>
  `).join('');
}

function renderStats() {
  $('stat-count').textContent = scanLog.length;
  if (scanLog.length > 0) {
    const avg = Math.round(scanLog.reduce((s, e) => s + e.elapsed, 0) / scanLog.length);
    $('stat-avg').textContent = avg + 'ms';
  } else {
    $('stat-avg').textContent = '—';
  }
}

function clearLog() {
  scanLog        = [];
  lastValue      = null;
  lastValueTime  = 0;
  scanStartTime  = Date.now();
  $('last-scan').innerHTML = '<div class="no-scan">Point camera at a barcode…</div>';
  renderLog();
  renderStats();
}

function exportCSV() {
  if (scanLog.length === 0) { alert('Nothing to export yet.'); return; }
  const header = 'Time,Library,Value,Format,Milliseconds\n';
  const rows   = scanLog.map(e =>
    `${fmtTime(e.time)},${SCANNERS[e.libraryKey].name},"${e.value}",${e.format},${e.elapsed}`
  ).join('\n');
  const blob = new Blob([header + rows], { type: 'text/csv' });
  const a    = document.createElement('a');
  a.href     = URL.createObjectURL(blob);
  a.download = `barcode-log-${Date.now()}.csv`;
  a.click();
}

function fmtTime(date) {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
}

// ── Helper: error message shown inside camera area ─────────────
function errBox(msg) {
  return `<div class="msg-box"><strong>Could not start scanner</strong>${msg ? '<br>' + msg : ''}</div>`;
}

// ── Scanner definitions ────────────────────────────────────────
//
//  Each scanner exposes:
//    name / shortName / description  — display strings
//    colorClass                      — CSS class for log badge
//    start()                         — begins scanning, returns Promise
//    stop()                          — stops scanning, returns Promise
//
const SCANNERS = {

  // ── 1. ZXing-js ─────────────────────────────────────────────
  zxing: {
    name:        'ZXing-js',
    shortName:   'ZXing',
    description: 'Open source · zxing-team/zxing-js',
    colorClass:  'zxing',
    _reader:     null,

    async start() {
      setStatus('starting', 'Starting…');

      // Create a <video> element inside the container
      const video = document.createElement('video');
      video.id          = 'zxing-video';
      video.autoplay    = true;
      video.playsInline = true;
      video.muted       = true;
      Object.assign(video.style, { width:'100%', height:'100%', objectFit:'cover', display:'block' });
      container().appendChild(video);

      try {
        // Hint ZXing to only look for common supermarket barcode formats
        const hints = new Map();
        hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [
          ZXing.BarcodeFormat.EAN_13,
          ZXing.BarcodeFormat.EAN_8,
          ZXing.BarcodeFormat.UPC_A,
          ZXing.BarcodeFormat.UPC_E,
          ZXing.BarcodeFormat.CODE_128,
        ]);

        this._reader = new ZXing.BrowserMultiFormatReader(hints);
        scanStartTime    = Date.now();

        // decodeFromConstraints streams continuously until reset() is called
        await this._reader.decodeFromConstraints(
          { video: { facingMode: 'environment' } },
          video,
          (result, err) => {
            if (result) {
              const fmtName = ZXing.BarcodeFormat[result.getBarcodeFormat()] || result.getBarcodeFormat();
              onDetected(result.getText(), fmtName, 'zxing');
            }
            // err fires every frame that has no barcode — that's normal, we ignore it
          }
        );
        setStatus('ready', 'Ready');
      } catch (err) {
        setStatus('error', 'Error');
        container().innerHTML = errBox(err.message);
      }
    },

    async stop() {
      if (this._reader) {
        this._reader.reset();
        this._reader = null;
      }
    }
  },

  // ── 2. Quagga2 ──────────────────────────────────────────────
  quagga: {
    name:        'Quagga2',
    shortName:   'Quagga2',
    description: 'Open source · ericblade/quagga2',
    colorClass:  'quagga',
    _running:    false,
    _handler:    null,   // keeps a reference so we can remove the listener

    async start() {
      setStatus('starting', 'Starting…');

      // Register the detection handler before init
      this._handler = (result) => {
        if (result?.codeResult?.code) {
          const fmt = (result.codeResult.format || 'UNKNOWN').toUpperCase();
          onDetected(result.codeResult.code, fmt, 'quagga');
        }
      };
      Quagga.onDetected(this._handler);

      return new Promise((resolve) => {
        Quagga.init({
          inputStream: {
            name: 'Live',
            type: 'LiveStream',
            // Quagga2 creates its own <video> inside this container element
            target: container(),
            constraints: {
              facingMode: 'environment',
              width:  { ideal: 1280 },
              height: { ideal: 720  }
            }
          },
          locator: {
            patchSize:  'medium',
            halfSample: true
          },
          numOfWorkers: Math.min(navigator.hardwareConcurrency || 2, 4),
          frequency:    10,
          decoder: {
            readers: [
              'ean_reader',
              'ean_8_reader',
              'upc_reader',
              'upc_e_reader',
              'code_128_reader'
            ]
          },
          locate: true
        }, (err) => {
          if (err) {
            setStatus('error', 'Error');
            container().innerHTML = errBox(String(err));
            resolve();
            return;
          }
          this._running = true;
          scanStartTime = Date.now();
          Quagga.start();
          setStatus('ready', 'Ready');
          resolve();
        });
      });
    },

    async stop() {
      if (this._handler) {
        Quagga.offDetected(this._handler);
        this._handler = null;
      }
      if (this._running) {
        try { Quagga.stop(); } catch (_) {}
        this._running = false;
      }
    }
  },

  // ── 3. BarcodeDetector (Native browser API) ──────────────────
  native: {
    name:        'BarcodeDetector (Native)',
    shortName:   'Native',
    description: 'Native browser API · Chrome & Edge only',
    colorClass:  'native',
    _stream:     null,
    _rafId:      null,
    _detector:   null,

    async start() {
      const c = container();

      if (!('BarcodeDetector' in window)) {
        setStatus('unsupported', 'Not supported');
        c.innerHTML = `<div class="msg-box">
          <strong>BarcodeDetector API is not available</strong>
          This is a Chrome/Edge feature. Try opening the app in Chrome on Android.
        </div>`;
        return;
      }

      setStatus('starting', 'Starting…');

      const video       = document.createElement('video');
      video.autoplay    = true;
      video.playsInline = true;
      video.muted       = true;
      Object.assign(video.style, { width:'100%', height:'100%', objectFit:'cover', display:'block' });
      c.appendChild(video);

      try {
        // Only request formats the browser actually supports
        const supported = await BarcodeDetector.getSupportedFormats();
        const want      = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];
        const formats   = want.filter(f => supported.includes(f));
        this._detector  = new BarcodeDetector({ formats: formats.length ? formats : supported });

        this._stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
        });
        video.srcObject = this._stream;

        // Process each animation frame
        const tick = async () => {
          if (video.readyState >= 2) {
            try {
              const codes = await this._detector.detect(video);
              if (codes.length > 0) {
                const code = codes[0];
                onDetected(code.rawValue, (code.format || 'UNKNOWN').toUpperCase(), 'native');
              }
            } catch (_) { /* ignore per-frame errors */ }
          }
          this._rafId = requestAnimationFrame(tick);
        };

        video.addEventListener('play', () => {
          scanStartTime = Date.now();
          tick();
          setStatus('ready', 'Ready');
        }, { once: true });

      } catch (err) {
        setStatus('error', 'Camera error');
        c.innerHTML = errBox(err.message);
      }
    },

    async stop() {
      if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = null; }
      if (this._stream) { this._stream.getTracks().forEach(t => t.stop()); this._stream = null; }
    }
  },

  // ── 4. html5-qrcode ─────────────────────────────────────────
  html5qr: {
    name:        'html5-qrcode',
    shortName:   'html5qr',
    description: 'Open source · mebjas/html5-qrcode',
    colorClass:  'html5qr',
    _scanner:    null,

    async start() {
      setStatus('starting', 'Starting…');
      const c   = container();
      const div = document.createElement('div');
      div.id    = 'html5qr-div';
      // html5-qrcode needs a definite size on the container div
      Object.assign(div.style, { width: '100%', height: '100%' });
      c.appendChild(div);

      try {
        this._scanner = new Html5Qrcode('html5qr-div');

        const config = {
          fps:    10,
          qrbox:  { width: 260, height: 110 },  // wide box for 1-D barcodes
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
          ]
        };

        scanStartTime = Date.now();
        await this._scanner.start(
          { facingMode: 'environment' },
          config,
          (text, result) => {
            const fmt = result?.result?.format?.formatName || 'UNKNOWN';
            onDetected(text, fmt, 'html5qr');
          },
          () => {}  // per-frame scan errors are normal — ignore
        );
        setStatus('ready', 'Ready');
      } catch (err) {
        setStatus('error', 'Error');
        c.innerHTML = errBox(err.message || String(err));
      }
    },

    async stop() {
      if (this._scanner) {
        try { await this._scanner.stop(); } catch (_) {}
        this._scanner = null;
      }
    }
  }
};

// ── Switch to a different scanner ─────────────────────────────
async function switchTo(key) {
  if (key === activeScannerKey) return;  // already active

  // Tear down the current scanner
  setStatus('starting', 'Stopping…');
  if (activeScanner) {
    await activeScanner.stop();
    activeScanner = null;
  }

  // Clear the camera area
  container().innerHTML = '';
  activeScannerKey = key;
  activeScanner    = SCANNERS[key];

  // Update tabs
  document.querySelectorAll('.tab').forEach(t =>
    t.classList.toggle('active', t.dataset.scanner === key)
  );

  // Update library info bar
  $('lib-name').textContent = activeScanner.name;
  $('lib-desc').textContent = activeScanner.description;

  // Clear "last scan" display so it doesn't show stale data
  $('last-scan').innerHTML = '<div class="no-scan">Point camera at a barcode…</div>';
  lastValue     = null;
  lastValueTime = 0;

  await activeScanner.start();
}

// ── Wire up buttons & start ───────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.tab').forEach(tab =>
    tab.addEventListener('click', () => switchTo(tab.dataset.scanner))
  );

  $('btn-clear' ).addEventListener('click', clearLog);
  $('btn-export').addEventListener('click', exportCSV);

  // Start with ZXing selected
  switchTo('zxing');
});
