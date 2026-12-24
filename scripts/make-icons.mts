// `npm run make:icons`: draws every icon in assets/images from the one shape below. Run it after
// changing the shape or its colours, then commit the pictures.
import sharp from 'sharp';

const INDIGO = '#17255A';
const DANFO = '#FFC21A';
const OUT = new URL('../assets/images/', import.meta.url).pathname;

/** A house that is also a speech bubble: say what you want. The last line is the app's marker. */
const HOUSE =
  '<path fill="#fff" stroke="#fff" stroke-width="44" stroke-linejoin="round" d="M512 206L806 430V726H470L330 846V726H218V430Z"/>';
const LINES = [
  '<rect x="330" y="470" width="364" height="60"',
  '<rect x="330" y="592" width="236" height="60"',
];
const inColour = `${HOUSE}${LINES[0]} fill="${INDIGO}"/>${LINES[1]} fill="${DANFO}"/>`;
/** One colour, with the lines cut out, for where the phone does the colouring. */
const cutOut = `<mask id="m"><rect width="1024" height="1024" fill="#fff"/>${LINES.map((l) => `${l} fill="#000"/>`).join('')}</mask><g mask="url(#m)">${HOUSE}</g>`;

/** `scale` leaves room around the shape. Its middle is a little below the picture's. */
const draw = (art: string, scale: number, background = '') =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${background}<g transform="translate(512 512) scale(${scale}) translate(-512 -526)">${art}</g></svg>`,
  );
const plain = `<rect width="1024" height="1024" fill="${INDIGO}"/>`;

const icon = draw(inColour, 1, plain);
// The App Store refuses an icon with see-through parts.
await sharp(icon).flatten({ background: INDIGO }).removeAlpha().png().toFile(`${OUT}icon.png`);
await sharp(icon).resize(48, 48).png().toFile(`${OUT}favicon.png`);
// Android cuts its icons to a circle or other shape: only the middle 61% is always seen.
await sharp(draw(inColour, 0.68)).png().toFile(`${OUT}android-icon-foreground.png`);
await sharp(draw(cutOut, 0.68)).png().toFile(`${OUT}android-icon-monochrome.png`);
await sharp(draw(inColour, 1.4)).png().toFile(`${OUT}splash-icon.png`);
await sharp(draw(cutOut, 1.35)).resize(96, 96).png().toFile(`${OUT}notification-icon.png`);
// The web version's, for a phone's home screen. Android cuts the maskable one to its own shape.
const WEB = new URL('../public/', import.meta.url).pathname;
for (const size of [192, 512]) {
  await sharp(icon).resize(size, size).png().toFile(`${WEB}icon-${size}.png`);
}
await sharp(draw(inColour, 0.8, plain))
  .resize(512, 512)
  .png()
  .toFile(`${WEB}icon-maskable-512.png`);
// The readme's, with round corners.
const round = Buffer.from(
  '<svg width="256" height="256"><rect width="256" height="256" rx="58"/></svg>',
);
await sharp(icon)
  .resize(256, 256)
  .composite([{ input: round, blend: 'dest-in' }])
  .png()
  .toFile(new URL('../docs/design/icon.png', import.meta.url).pathname);
console.log('Icons made in assets/images and public');
