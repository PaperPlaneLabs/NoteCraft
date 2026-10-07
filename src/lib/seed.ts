import { createNotebook, createPage, uid, type Page, type Library, type Point } from './model';

function text(page: Page, value: string, x: number, y: number, size: number, color = '#293444', handwritten = true) {
  page.texts.push({ id: uid(), text: value, x, y, size, color, handwritten });
}
function line(page: Page, points: number[][], color: string, size = 3, highlight = false) {
  page.strokes.push({ id: uid(), tool: highlight ? 'highlighter' : 'pen', points: points.map(p => [p[0], p[1], .55] as Point), color, size, pressure: false });
}
function curve(a: number[], b: number[], c: number[], d: number[]): number[][] {
  return Array.from({ length: 45 }, (_, i) => {
    const t = i / 44, u = 1 - t;
    return [u ** 3 * a[0] + 3 * u ** 2 * t * b[0] + 3 * u * t ** 2 * c[0] + t ** 3 * d[0], u ** 3 * a[1] + 3 * u ** 2 * t * b[1] + 3 * u * t ** 2 * c[1] + t ** 3 * d[1]];
  });
}
function ellipse(page: Page, a: number[], b: number[], color: string, size = 3) {
  page.strokes.push({ id: uid(), tool: 'ellipse', points: [[a[0], a[1], .5], [b[0], b[1], .5]], color, size, pressure: false });
}
export function seedLibrary(): Library {
  const botany = createNotebook('Botany · The living world', '#719c89', 'dotted', 'University');
  botany.favorite = true;
  const p = botany.pages[0];
  text(p, 'BIOLOGY / CHAPTER 04', 66, 59, 13, '#78958a', false);
  text(p, 'A closer look at plants', 62, 104, 58, '#3e6e57');
  line(p, [[66, 181], [246, 182], [540, 180], [753, 181]], '#9abd9e', 2);
  text(p, '01. Every leaf tells a story', 67, 207, 33);
  text(p, 'Little solar panels, made by nature.', 68, 251, 26, '#7a8b80');
  // Original editable leaf illustration, made from vector strokes.
  line(p, curve([276, 583], [93, 514], [114, 354], [388, 329]), '#5b9671', 4);
  line(p, curve([388, 329], [445, 480], [388, 598], [276, 583]), '#5b9671', 4);
  line(p, curve([246, 643], [285, 530], [326, 424], [388, 329]), '#5b9671', 4);
  for (let i = 0; i < 5; i++) {
    const x = 287 + i * 17, y = 552 - i * 39;
    line(p, curve([x, y], [x - 20, y - 5], [x - 76, y - 16], [x - 84 + i * 9, y - 42]), '#90b49a', 2);
    line(p, curve([x, y], [x + 40, y + 10], [x + 73, y - 11], [x + 88 - i * 11, y - 30]), '#90b49a', 2);
  }
  line(p, [[480, 391], [438, 389], [393, 364]], '#9aaba3', 2);
  text(p, 'leaf blade', 482, 359, 28, '#598269');
  text(p, 'absorbs sunlight', 482, 396, 22, '#7a8b80');
  line(p, [[452, 532], [414, 532], [336, 517]], '#9aaba3', 2);
  text(p, 'veins', 465, 507, 28, '#598269');
  text(p, 'water + nutrients', 465, 545, 22, '#7a8b80');
  text(p, 'Photosynthesis', 68, 689, 37, '#3e6e57');
  line(p, [[71, 738], [356, 738]], '#edc154', 18, true);
  text(p, 'sunlight + water + carbon dioxide', 83, 766, 29);
  text(p, '→ glucose + oxygen', 170, 815, 34, '#598269');
  text(p, 'Remember: chlorophyll gives leaves their green colour.', 69, 902, 25, '#7a8b80');
  line(p, [[70, 964], [750, 964]], '#c7d6cc', 1);
  text(p, 'observe. question. understand.', 249, 996, 25, '#95aaa0');
  const p2 = createPage('dotted');
  text(p2, 'What makes a plant cell?', 65, 77, 50, '#3e6e57');
  text(p2, 'Draw the parts and label what each one does.', 65, 153, 26, '#7a8b80');
  ellipse(p2, [150, 290], [652, 734], '#759e73', 6); ellipse(p2, [170, 310], [632, 714], '#adc79c', 3);
  ellipse(p2, [300, 410], [494, 600], '#a58bc0', 4); ellipse(p2, [361, 473], [423, 534], '#a58bc0', 3);
  text(p2, 'nucleus', 351, 638, 31, '#a58bc0');
  text(p2, 'Your turn ↓', 65, 837, 31, '#3e6e57');
  botany.pages.push(p2, createPage('dotted'));

  const math = createNotebook('Calculus · Notes & proofs', '#6b8fad', 'grid', 'University');
  math.favorite = true; const m = math.pages[0];
  text(m, 'MATH / WEEK 03', 65, 57, 14, '#6b8fad', false);
  text(m, 'The beauty of change', 63, 110, 56, '#416781');
  text(m, 'Derivatives', 66, 204, 37); text(m, 'A derivative tells us how fast a function changes.', 66, 267, 28);
  text(m, "f′(x) = lim    f(x + h) − f(x)", 101, 371, 40, '#416781');
  text(m, 'h → 0', 252, 417, 23); line(m, [[364, 422], [647, 422]], '#416781', 2); text(m, 'h', 492, 441, 34);
  line(m, [[141, 758], [141, 524]], '#718999', 2); line(m, [[104, 727], [675, 727]], '#718999', 2);
  line(m, curve([165, 689], [278, 637], [467, 693], [613, 532]), '#478bc2', 4);
  line(m, [[313, 711], [587, 590]], '#e59b64', 3);
  text(m, 'slope of the tangent', 357, 786, 28, '#e59b64');
  text(m, 'Power rule:  d/dx (xⁿ) = nxⁿ⁻¹', 67, 925, 34, '#416781');
  math.pages.push(createPage('grid'));

  const journal = createNotebook('A little space for myself', '#c99785', 'ruled', 'Personal'); const j = journal.pages[0];
  text(j, 'THE DAILY PAGES', 68, 57, 13, '#b38575', false);
  text(j, 'Slow mornings & small joys', 66, 109, 51, '#a27061');
  text(j, 'Things I want more of', 68, 229, 35);
  text(j, '•  A walk before the world gets busy\n\n•  Books that make me lose track of time\n\n•  Making things just because\n\n•  A little more room to breathe', 84, 310, 29);
  text(j, 'There is no rush. You are right on time.', 93, 805, 36, '#a27061');
  line(j, [[91, 863], [692, 863]], '#edb943', 20, true);

  const ideas = createNotebook('Ideas, in no particular order', '#a49bbd', 'blank', 'Personal'); const i = ideas.pages[0];
  text(i, 'THE IDEA BOOK', 67, 57, 13, '#9688b3', false);
  text(i, 'What if…', 67, 107, 66, '#837299');
  text(i, 'we made a little more time to create?', 68, 220, 32);
  ellipse(i, [248, 374], [570, 630], '#9b79cd', 3); text(i, 'a good idea', 316, 460, 40, '#837299');
  line(i, [[409, 372], [409, 292]], '#b6a6cd', 3); text(i, 'curiosity', 344, 260, 28);
  line(i, [[248, 494], [124, 494]], '#b6a6cd', 3); text(i, 'play', 68, 463, 30);
  line(i, [[570, 494], [694, 494]], '#b6a6cd', 3); text(i, 'a little courage', 571, 531, 24);
  line(i, [[409, 630], [409, 733]], '#b6a6cd', 3); text(i, 'room to grow', 333, 766, 29);
  text(i, 'Nothing has to be perfect to be worth starting.', 70, 937, 30, '#9688b3');
  const work = createNotebook('Studio · Project notebook', '#d8b969', 'dotted', 'Work'); const w = work.pages[0];
  text(w, 'STUDIO / PLANNING', 67, 57, 13, '#b39754', false);
  text(w, 'Make something meaningful.', 65, 106, 49, '#9c8245');
  text(w, 'The brief', 65, 240, 38); text(w, 'A quiet place to collect our messy ideas.\nMake it simple. Make it feel like paper.', 65, 310, 30);
  text(w, 'Next steps', 65, 490, 38);
  text(w, '□  Gather inspiration\n\n□  Explore a few directions\n\n□  Build the smallest useful thing\n\n□  Make it a little better, every day', 76, 565, 31);
  const sketch = createNotebook('The sketchbook', '#7e8f97', 'blank', 'Personal');
  text(sketch.pages[0], 'Leave room for the unexpected.', 69, 103, 49, '#637a86');
  text(sketch.pages[0], 'An empty page is a good place to begin.', 69, 206, 29, '#879ba5');
  const notebooks = [botany, math, journal, ideas, work, sketch];
  notebooks.forEach((n, index) => n.updated = Date.now() - index * 3_600_000);
  return { version: 1, notebooks, folders: ['University', 'Personal', 'Work'] };
}
