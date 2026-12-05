// Focused regressions for resource ownership and real keyboard operation.
// Run `npm run build` first, then `node tools/qa/resources.mjs`.
import { openGame, startAs, reporter, sleep } from './lib.mjs';

const { page, ev, errs, close } = await openGame({ width: 1280, height: 800 });
const R = reporter();

await page.keyboard.press('Tab');
const titleFocus = await ev(() => document.activeElement?.id);
R.report('Tab moves through title-screen buttons', titleFocus, titleFocus === 'b-bus');

await startAs(ev);
await sleep(500);

const recordingStarted = await ev(() => {
  const g = window.__game, C = g.capture;
  if (!g.renderer.domElement.captureStream || !window.MediaRecorder) return false;
  const stop = MediaStreamTrack.prototype.stop;
  MediaStreamTrack.prototype.__qaOriginalStop = stop;
  window.__qaTrackStops = 0;
  MediaStreamTrack.prototype.stop = function (...args) { window.__qaTrackStops++; return stop.apply(this, args); };
  C.toggleVideo();
  if (!C.rec) return false;
  const mr = C.rec, nativeStop = mr.stop.bind(mr);
  window.__qaRecorderStops = 0;
  mr.stop = () => { window.__qaRecorderStops++; nativeStop(); };
  C.recStart = performance.now() - 91000;
  C.update(); C.update();
  return true;
});
if (recordingStarted) {
  await page.waitForFunction(() => !window.__game.capture.rec, { timeout: Number(process.env.QA_RECORD_TIMEOUT) || 15000 });
  const recording = await ev(() => {
    MediaStreamTrack.prototype.stop = MediaStreamTrack.prototype.__qaOriginalStop || MediaStreamTrack.prototype.stop;
    const C = window.__game.capture;
    return { stopCalls: window.__qaRecorderStops, trackStops: window.__qaTrackStops, saved: C.session.at(-1)?.kind, mirrorReleased: !C.mirror };
  });
  R.report('90-second video limit stops once and releases media tracks', recording,
    recording.stopCalls === 1 && recording.trackStops >= 1 && recording.saved === 'video' && recording.mirrorReleased);
} else {
  R.report('Chrome starts captureStream / MediaRecorder for the cleanup test', { started: false }, false);
}

const avatar = await ev(() => {
  const a = window.__game.player.avatar;
  let mapsDisposed = 0, materialsDisposed = 0;
  for (let i = 0; i < 8; i++) {
    const map = a.texMat?.map, mat = a.plainMat;
    if (map) { const dispose = map.dispose.bind(map); map.dispose = () => { mapsDisposed++; dispose(); }; }
    if (mat) { const dispose = mat.dispose.bind(mat); mat.dispose = () => { materialsDisposed++; dispose(); }; }
    a.setLook({ ...a.look, topColor: i % 2 ? '#8d9091' : '#3f6fb0' });
  }
  const mesh = a.meshes[0];
  a.setLook({ ...a.look, height: a.look.height + 0.01 });
  return { mapsDisposed, materialsDisposed, stableGeometry: mesh === a.meshes[0], scale: a.root.scale.y, expectedScale: a.look.height / 1.75 };
});
R.report('avatar rebuilds dispose plaid textures and materials', avatar, avatar.mapsDisposed === 8 && avatar.materialsDisposed === 8);
R.report('height updates reuse avatar geometry', avatar, avatar.stableGeometry && avatar.scale === avatar.expectedScale);

const card = await ev(() => {
  const g = window.__game, mesh = g.player.avatar.meshes[0].clone(), poster = mesh.material;
  const c = { mesh, video: { id: 'GV1GPFLknvc', title: 'Test film', by: 'IITG' }, poster, w: 4, h: 2 };
  g.screens.cur = c;
  g.screens.card(c, 'Offline test');
  const mat = c.cardMat, tex = c.cardTex;
  let matDisposed = false, texDisposed = false;
  const dm = mat.dispose.bind(mat), dt = tex.dispose.bind(tex);
  mat.dispose = () => { matDisposed = true; dm(); }; tex.dispose = () => { texDisposed = true; dt(); };
  g.screens.detach();
  return { matDisposed, texDisposed, restored: mesh.material === poster, cleared: !c.cardMat && !c.cardTex };
});
R.report('offline screen cards release only their own GPU resources', card, card.matDisposed && card.texDisposed && card.restored && card.cleared);

const payment = await ev(() => {
  const g = window.__game, P = g.progress, saved = { coins: P.coins, bank: P.bank, debt: P.debt, lender: P.lender };
  Object.assign(P, { coins: 0, bank: 0, debt: 0, lender: 'A friend' });
  let oldRetries = 0, newRetries = 0;
  g.ui.payShort(100, 'the first test', () => oldRetries++);
  g.ui.payShort(100, 'the replacement test', () => newRetries++);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1' }));
  const out = { oldRetries, newRetries, listenersReleased: g.ui.payClose === null, dialogs: document.querySelectorAll('#paydlg').length };
  Object.assign(P, saved);
  return out;
});
R.report('a replacement payment dialog cannot fire its stale callback', payment,
  payment.oldRetries === 0 && payment.newRetries === 1 && payment.listenersReleased && payment.dialogs === 0);

await ev(() => { document.getElementById('c').focus(); window.__game.ui.openPause(); });
const pause = await ev(() => ({ visible: !document.getElementById('pause').hidden, tab: document.activeElement?.dataset?.tab }));
R.report('opening Pause gives its active tab keyboard focus', pause, pause.visible && pause.tab === 'game');
await page.keyboard.press('Tab');
await page.keyboard.press('Space');
const sound = await ev(() => ({ title: document.getElementById('pause-title').textContent, tab: document.activeElement?.dataset?.tab }));
R.report('Tab and Space operate Pause controls natively', sound, sound.title === 'Sound' && sound.tab === 'sound');
await page.keyboard.press('Escape');
const restored = await ev(() => ({ closed: document.getElementById('pause').hidden, focus: document.activeElement?.id }));
R.report('Escape closes Pause and restores game focus', restored, restored.closed && restored.focus === 'c');

await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
const calm = await ev(() => {
  const g = window.__game; g.ui.floatText('test'); const el = document.querySelector('#floats .float');
  const animation = getComputedStyle(el).animationName; el.remove(); return animation;
});
R.report('system reduced-motion preference disables reward animation', calm, calm === 'none');

R.report('no page errors', errs.slice(0, 4).join(' | '), errs.length === 0);
await close();
console.log(R.fails ? `\n${R.fails} of ${R.total} failed` : `\nall ${R.total} passed`);
process.exit(R.fails ? 1 : 0);
