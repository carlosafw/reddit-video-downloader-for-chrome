export function mediaUrl(value, base) {
  if (!value) return null;
  const url = parseUrl(value, base);
  if (!url || !['https://v.redd.it', 'https://packaged-media.redd.it'].includes(url.origin)) return null;
  if (url.username || url.password) return null;
  url.hash = '';
  return url;
}

export function parseUrl(value, base) {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

export function assetPath(url) {
  return url.pathname.match(/^\/(?:link\/[\w-]+\/asset\/)?[\w-]+(?=\/|$)/i)?.[0];
}

export function postId(url) {
  if (url?.protocol !== 'https:' || !/(^|\.)reddit\.com$/i.test(url.hostname)) return null;
  return url.pathname.match(/^\/(?:r\/[^/]+\/|user\/[^/]+\/)?comments\/([a-z0-9]+)(?=\/|$)/i)?.[1];
}

export function filenameFor(title, id) {
  const cleanTitle = (title ?? '')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Leave space for the post ID and limit bytes as well as characters on UTF-8 file systems.
  let name = '';
  const encoder = new TextEncoder();
  for (const character of cleanTitle) {
    if (encoder.encode(name + character).length > 170) break;
    name += character;
  }
  return `${name || 'Reddit video'} - ${id}.mp4`;
}
