import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = join(ROOT, 'src');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const bin of candidates) {
    if (existsSync(bin)) return bin;
  }
  throw new Error(`No Chrome/Chromium binary found. Checked: ${candidates.join(', ')}`);
}

function startStaticServer() {
  return new Promise((resolveServer) => {
    const server = createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const rel = reqPath === '/' ? 'rock_paper_scissor.html' : reqPath.replace(/^\/+/, '');
      const fullPath = resolve(SRC_DIR, rel);
      if (!fullPath.startsWith(SRC_DIR) || !existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(readFileSync(fullPath));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolveServer({ server, url: `http://127.0.0.1:${addr.port}/rock_paper_scissor.html` });
    });
  });
}

async function waitForDevTools(port, { getExitState, getStderr, retries = 100, intervalMs = 200 } = {}) {
  for (let i = 0; i < retries; i++) {
    const exitState = getExitState?.();
    if (exitState) {
      const stderr = getStderr?.().trim();
      throw new Error(
        `Chrome exited before DevTools responded (code=${exitState.code}, signal=${exitState.signal})${stderr ? `\n${stderr}` : ''}`
      );
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) return await res.json();
    } catch {}
    await new Promise(r => setTimeout(r, intervalMs));
  }
  const stderr = getStderr?.().trim();
  throw new Error(`Chrome DevTools failed to respond${stderr ? `\nChrome stderr:\n${stderr}` : ''}`);
}

function createCdpClient(wsUrl) {
  return new Promise((resolveClient, rejectClient) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();

    ws.addEventListener('open', () => resolveClient({
      send(method, params = {}) {
        const id = nextId++;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params }));
        });
      },
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
      },
      close() { ws.close(); }
    }));
    ws.addEventListener('error', rejectClient);
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method && listeners.has(msg.method)) {
        for (const fn of listeners.get(msg.method)) fn(msg.params);
      }
    });
  });
}

const VIEWPORTS = [
  { name: '4k-3840x2160', width: 3840, height: 2160, mobile: false },
  { name: 'qhd-2560x1440', width: 2560, height: 1440, mobile: false },
  { name: 'ultrawide-2560x1080', width: 2560, height: 1080, mobile: false },
  { name: 'desktop-1920x1080', width: 1920, height: 1080, mobile: false },
  { name: 'laptop-1536x864', width: 1536, height: 864, mobile: false },
  { name: 'laptop-1366x768', width: 1366, height: 768, mobile: false },
  { name: 'laptop-1280x720', width: 1280, height: 720, mobile: false },
  { name: 'laptop-1366x650-chrome', width: 1366, height: 650, mobile: false },
  { name: 'laptop-1280x610-chrome', width: 1280, height: 610, mobile: false },
  { name: 'tablet-landscape-1024x768', width: 1024, height: 768, mobile: false },
  { name: 'tablet-portrait-768x1024', width: 768, height: 1024, mobile: true },
  { name: 'mobile-large-412x915', width: 412, height: 915, mobile: true },
  { name: 'mobile-medium-375x667', width: 375, height: 667, mobile: true },
  { name: 'mobile-small-320x568', width: 320, height: 568, mobile: true },
  { name: 'mobile-landscape-667x375', width: 667, height: 375, mobile: true },
];

const { server, url } = await startStaticServer();
const chromeBin = findChromeBinary();
const userDataDir = mkdtempSync(join(tmpdir(), 'rps-e2e-'));
const debugPort = 9220 + Math.floor(Math.random() * 500);

const chrome = spawn(chromeBin, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--disable-extensions',
  '--remote-debugging-address=127.0.0.1',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userDataDir}`,
  'about:blank'
], { stdio: ['ignore', 'pipe', 'pipe'] });

let chromeStderr = '';
let chromeExitState = null;
chrome.stderr.on('data', (chunk) => {
  chromeStderr += chunk.toString();
  if (chromeStderr.length > 8192) chromeStderr = chromeStderr.slice(-8192);
});
chrome.on('exit', (code, signal) => {
  chromeExitState = { code, signal };
});

const failures = [];
function assert(cond, msg) {
  if (!cond) failures.push(msg);
}

try {
  const targets = await waitForDevTools(debugPort, {
    getExitState: () => chromeExitState,
    getStderr: () => chromeStderr,
  });
  const pageTarget = targets.find(t => t.type === 'page') || targets[0];
  const cdp = await createCdpClient(pageTarget.webSocketDebuggerUrl);

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const dialogs = [];

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');

  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') consoleErrors.push(p.args.map(a => a.value ?? a.description).join(' '));
  });
  cdp.on('Runtime.exceptionThrown', (p) => {
    pageErrors.push(p.exceptionDetails?.text || 'Uncaught exception');
  });
  cdp.on('Network.responseReceived', (p) => {
    if (p.response.status >= 400 && !p.response.url.endsWith('/favicon.ico')) {
      failedRequests.push(`${p.response.status} ${p.response.url}`);
    }
  });
  cdp.on('Page.javascriptDialogOpening', async (p) => {
    dialogs.push(p.message);
    await cdp.send('Page.handleJavaScriptDialog', { accept: true });
  });

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false
  });

  await new Promise(resolveLoad => {
    cdp.on('Page.loadEventFired', resolveLoad);
    cdp.send('Page.navigate', { url });
  });
  await new Promise(r => setTimeout(r, 150));

  // 1. Image and initial DOM verification
  const { result: initRes } = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const imgs = [...document.querySelectorAll('.circle img')].map(img => ({
        alt: img.alt,
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight
      }));
      return {
        title: document.title,
        liveText: document.querySelector('.live-score-text')?.textContent?.trim(),
        youScore: document.querySelector('.you-score-number')?.textContent?.trim(),
        compScore: document.querySelector('.computer-score-number')?.textContent?.trim(),
        imgs
      };
    })()`
  });

  const init = initRes.value;
  assert(init.title === 'Rock Paper & Scissor', `Unexpected title: ${init.title}`);
  assert(init.liveText === 'Start !!!', `Unexpected initial status: ${init.liveText}`);
  assert(init.youScore === '0' && init.compScore === '0', 'Initial scores must be 0');
  assert(init.imgs.length === 3, 'Expected 3 choice images');
  for (const img of init.imgs) {
    assert(img.complete && img.naturalWidth === 512 && img.naturalHeight === 512,
      `Image failed to load cleanly: ${JSON.stringify(img)}`);
  }

  // 2. Gameplay verification (click Rock, Paper, Scissor multiple rounds, Reset, Final Score)
  const { result: playRes } = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const circles = [...document.querySelectorAll('.circle')];
      const rounds = [];
      for (let i = 0; i < 6; i++) {
        circles[i % 3].click();
        const text = document.querySelector('.live-score-text').textContent.trim();
        const span = document.querySelector('.live-score-text span')?.className || '';
        const you = Number(document.querySelector('.you-score-number').textContent);
        const comp = Number(document.querySelector('.computer-score-number').textContent);
        rounds.push({ text, span, you, comp });
      }
      const beforeReset = {
        you: Number(document.querySelector('.you-score-number').textContent),
        comp: Number(document.querySelector('.computer-score-number').textContent)
      };
      document.querySelector('.reset').click();
      const afterReset = {
        liveText: document.querySelector('.live-score-text').textContent.trim(),
        you: document.querySelector('.you-score-number').textContent.trim(),
        comp: document.querySelector('.computer-score-number').textContent.trim()
      };
      circles[0].click();
      return { rounds, beforeReset, afterReset };
    })()`
  });

  const play = playRes.value;
  let expectedNonDraw = 0;
  for (const r of play.rounds) {
    assert(['draw', 'you-won', 'comp-won'].includes(r.span), `Missing outcome span class in round: ${JSON.stringify(r)}`);
    assert(/You chose (Rock|Paper|Scissor) and Computer chose (Rock|Paper|Scissor)/.test(r.text), `Unexpected round text: ${r.text}`);
    if (r.span !== 'draw') expectedNonDraw += 1;
  }
  assert(play.beforeReset.you + play.beforeReset.comp === expectedNonDraw,
    `Score sum mismatch: ${play.beforeReset.you}+${play.beforeReset.comp} vs ${expectedNonDraw}`);
  assert(play.afterReset.liveText === 'Start !!!' && play.afterReset.you === '0' && play.afterReset.comp === '0',
    `Reset did not clear board: ${JSON.stringify(play.afterReset)}`);

  // Trigger Final Score dialog
  await cdp.send('Runtime.evaluate', {
    expression: `document.querySelector('.Final-Score').click();`
  });
  await new Promise(r => setTimeout(r, 150));
  assert(dialogs.length === 1 && /Final Score:/i.test(dialogs[0]) && /You:/i.test(dialogs[0]) && /Computer:/i.test(dialogs[0]),
    `Final Score dialog unexpected: ${JSON.stringify(dialogs)}`);

  const { result: afterFinalRes } = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `({
      liveText: document.querySelector('.live-score-text').textContent.trim(),
      you: document.querySelector('.you-score-number').textContent.trim(),
      comp: document.querySelector('.computer-score-number').textContent.trim()
    })`
  });
  assert(afterFinalRes.value.liveText === 'Start !!!' && afterFinalRes.value.you === '0' && afterFinalRes.value.comp === '0',
    'Final Score did not reset game afterwards');

  // Force a long round outcome string in DOM so responsive checks verify worst-case text wrapping too
  await cdp.send('Runtime.evaluate', {
    expression: `document.querySelector('.live-score-text').innerHTML = '<span class="comp-won">Computer Won!!</span> , You chose Scissor and Computer chose Paper';`
  });

  // 3. Responsive layout verification across all 15 viewports
  console.log('\nResponsive Layout Matrix:');
  for (const vp of VIEWPORTS) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: 1,
      mobile: vp.mobile
    });
    await new Promise(r => setTimeout(r, 80));

    const { result: layoutRes } = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const doc = document.documentElement;
        const box = document.querySelector('.main-box');
        const boxR = box.getBoundingClientRect();
        const circles = [...document.querySelectorAll('.circle')].map(el => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
        });
        const buttons = [...document.querySelectorAll('.buttons button')].map(el => {
          const r = el.getBoundingClientRect();
          return { cls: el.className, left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
        });
        const containedEls = ['.title', '.circle-row', '.score', '.live-score-text', '.live-score', '.buttons'].map(sel => {
          const r = document.querySelector(sel).getBoundingClientRect();
          const inside = r.left >= boxR.left - 1 && r.right <= boxR.right + 1 && r.top >= boxR.top - 1 && r.bottom <= boxR.bottom + 1;
          return { sel, inside, r: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) } };
        });

        const circlesOverlap = circles[0].right > circles[1].left + 1 || circles[1].right > circles[2].left + 1;
        const buttonsOverlap = !(buttons[0].right <= buttons[1].left + 1 || buttons[1].right <= buttons[0].left + 1 || buttons[0].bottom <= buttons[1].top + 1 || buttons[1].bottom <= buttons[0].top + 1);

        return {
          docOverflowX: doc.scrollWidth > doc.clientWidth,
          docOverflowY: doc.scrollHeight > doc.clientHeight,
          docScrollW: doc.scrollWidth, docClientW: doc.clientWidth,
          docScrollH: doc.scrollHeight, docClientH: doc.clientHeight,
          boxW: Math.round(boxR.width), boxH: Math.round(boxR.height),
          boxInVpX: boxR.left >= -1 && boxR.right <= window.innerWidth + 1,
          boxInVpY: boxR.top >= -1 && boxR.bottom <= window.innerHeight + 1,
          boxClippedX: box.scrollWidth > box.clientWidth + 1,
          boxClippedY: box.scrollHeight > box.clientHeight + 1,
          containedEls,
          circlesOverlap,
          buttonsOverlap,
          circleSize: Math.round(circles[0].w)
        };
      })()`
    });

    const m = layoutRes.value;
    assert(!m.docOverflowX, `[${vp.name}] Horizontal page overflow: ${m.docScrollW} > ${m.docClientW}`);
    assert(!m.docOverflowY, `[${vp.name}] Vertical page overflow: ${m.docScrollH} > ${m.docClientH}`);
    assert(m.boxInVpX && m.boxInVpY, `[${vp.name}] .main-box outside viewport (${m.boxW}x${m.boxH})`);
    assert(!m.boxClippedX && !m.boxClippedY, `[${vp.name}] .main-box internal clipping detected`);
    assert(!m.circlesOverlap, `[${vp.name}] Choice circles overlap`);
    assert(!m.buttonsOverlap, `[${vp.name}] Action buttons overlap`);
    for (const el of m.containedEls) {
      assert(el.inside, `[${vp.name}] Element ${el.sel} escapes .main-box bounds`);
    }

    console.log(`  PASS ${vp.name.padEnd(26)} | card=${m.boxW}x${m.boxH} | circle=${m.circleSize}px | overflow=(X:${m.docOverflowX},Y:${m.docOverflowY})`);
  }

  assert(consoleErrors.length === 0, `Console errors observed: ${consoleErrors.join('; ')}`);
  assert(pageErrors.length === 0, `Uncaught page errors observed: ${pageErrors.join('; ')}`);
  assert(failedRequests.length === 0, `Failed HTTP requests observed: ${failedRequests.join('; ')}`);

  cdp.close();
} finally {
  chrome.kill('SIGKILL');
  server.close();
  rmSync(userDataDir, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error('\nE2E / Responsive test failures:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`\nAll gameplay, asset, and responsive checks passed across ${VIEWPORTS.length} viewports!`);
