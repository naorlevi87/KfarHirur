export const DANA_SLUG = 'moment-3243c52f-0623-4a85-b5b5-3fb30f927ba3';

// Move the approved photo set off the temporary preview host. All copy and
// visibility still come from the published blocks for the selected narrator.
const lab = 'https://kfar-hirur-memory-lab.naorlevi87.chatgpt.site/memory-media/';
const site = 'https://www.kfarhirur.com/memory-media/';
const stairs = '/memory-media/GOPR1027.webp';
const corner = '/memory-media/GOPR1032.webp';
const sign = '/memory-media/GOPR1033-detail.webp';
const localPhotos = [stairs, corner, sign, '/memory-media/GOPR0177.webp'];

export function publishedMoment(source) {
  const blocks = source.map((block) => {
    if (block.type !== 'image') return block;
    const prefix = [site, lab].find(base => block.url?.startsWith(base));
    if (!prefix) return block;
    const url = '/memory-media/' + block.url.slice(prefix.length);
    return localPhotos.includes(url) ? { ...block, url } : block;
  });
  const photos = blocks.filter((b) => b.type === 'image' && b.url);
  const cover = photos.find((photo) => photo.url === corner);
  const first = blocks[0];
  const stairsPhoto = photos.find((photo) => photo.url === stairs);
  if (!cover || !stairsPhoto || first?.type !== 'text') return { blocks, cover: photos[0] };

  // The published story is a single text block followed by its photos.
  // Place the photos between paragraphs without freezing an editorial snapshot.
  const paragraphs = first.text.trim().split(/\n\s*\n/);
  const quote = /^״.+״$/su.test(paragraphs.at(-1)) ? paragraphs.pop() : null;
  const intro = paragraphs.shift();
  const contents = [];
  if (intro) contents.push({ type: 'text', text: intro });
  contents.push({
    ...stairsPhoto,
    gallery: [
      stairsPhoto,
      { url: '/memory-media/GOPR0177.webp', caption: 'מבט נוסף על גרם המדרגות בעתלית' },
    ],
  });
  for (const text of paragraphs) contents.push({ type: 'text', text });
  contents.push(cover);
  if (quote) contents.push({ type: 'quote', text: quote });
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i],
      next = blocks[i + 1];
    if (block === stairsPhoto || block === cover) continue;
    if (block.url === sign && next?.type === 'text' && next.text.startsWith('השלט ליד הקופה')) {
      contents.push({ ...block, transcript: next.text });
      i++;
    } else contents.push(block);
  }
  return { blocks: contents, cover, quote };
}
