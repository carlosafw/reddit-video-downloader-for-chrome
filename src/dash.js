import { mediaUrl } from './reddit.js';

const children = (element, name) => Array.from(element.children).filter((child) => child.localName === name);

function baseFor(element, parentBase) {
  const base = children(element, 'BaseURL')[0]?.textContent.trim();
  return base ? mediaUrl(base, parentBase) : parentBase;
}

function parseFrameRate(value) {
  const [numerator, denominator = 1] = value?.split('/').map(Number) ?? [];
  return numerator / denominator || 0;
}

export function parseDash(xml, manifestUrl) {
  const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
  const video = [];
  const audio = [];
  if (root.localName !== 'MPD' || root.getAttribute('type') === 'dynamic') return { video, audio };

  const rootBase = baseFor(root, manifestUrl);
  for (const period of children(root, 'Period')) {
    const periodBase = rootBase && baseFor(period, rootBase);
    for (const adaptation of children(period, 'AdaptationSet')) {
      const adaptationBase = periodBase && baseFor(adaptation, periodBase);
      if (!adaptationBase || adaptation.querySelector(':scope > ContentProtection, :scope > SegmentTemplate, :scope > SegmentList')) continue;

      for (const representation of children(adaptation, 'Representation')) {
        if (representation.querySelector(':scope > ContentProtection, :scope > SegmentTemplate, :scope > SegmentList')) continue;
        const url = baseFor(representation, adaptationBase);
        if (!url || url.href === manifestUrl.href || url.pathname.endsWith('/')) continue;

        const get = (name) => representation.getAttribute(name) ?? adaptation.getAttribute(name);
        const type = get('contentType') || get('mimeType')?.split('/')[0];
        const bandwidth = Number(get('bandwidth')) || 0;
        if (type === 'audio') audio.push({ url, bandwidth });
        if (type === 'video') {
          const width = Number(get('width')) || 0;
          const height = Number(get('height')) || 0;
          const frameRate = parseFrameRate(get('frameRate'));
          video.push({ url, width, height, bandwidth, frameRate });
        }
      }
    }
  }
  return { video, audio };
}
