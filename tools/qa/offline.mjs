// The downloadable HTML must start without internet and keep its intended fonts.
// Run `npm run build` first, then `node tools/qa/offline.mjs`.
import { openGame, reporter } from './lib.mjs';

const { ev, errs, requests, close } = await openGame({ offline: true });
const R = reporter();
const fonts = await ev(async () => {
  const faces = [...document.fonts];
  await Promise.all(faces.map((face) => face.load()));
  return faces.map((face) => ({ family: face.family.replace(/["']/g, ''), weight: face.weight, status: face.status }));
});
R.report('offline startup makes no external requests', requests, requests.length === 0);
R.report('Hind and Teko are embedded and load offline', fonts,
  fonts.length === 4 && fonts.every((f) => f.status === 'loaded') &&
  fonts.filter((f) => f.family === 'Hind').length === 3 && fonts.some((f) => f.family === 'Teko'));
R.report('no page errors', errs.slice(0, 4).join(' | '), errs.length === 0);
await close();
console.log(R.fails ? `\n${R.fails} of ${R.total} failed` : `\nall ${R.total} passed`);
process.exit(R.fails ? 1 : 0);
