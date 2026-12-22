// Chrome serializes this function when injecting it into the current tab.
export async function readPost(id) {
  const fullId = `t3_${id}`;
  const post = document.querySelector(`shreddit-post[post-id="${fullId}"], [id="${fullId}"], .thing[data-fullname="${fullId}"]`);
  const sources = [];
  const add = (value) => {
    if (value) sources.push({ url: value });
  };

  let title = post?.getAttribute('post-title') || post?.querySelector('h1, a.title')?.textContent?.trim();
  title ||= document.querySelector('meta[property="og:title"]')?.content || document.title;
  title = title.replace(/\s*:\s*r\/[^\s]+\s*$/, '');

  if (post) {
    for (const name of ['content-href', 'data-url', 'data-mpd', 'data-hls']) add(post.getAttribute(name));

    const roots = [post];
    for (const root of roots) {
      if (root.shadowRoot) roots.push(root.shadowRoot);
      const players = root.querySelectorAll('shreddit-player, shreddit-player-2, reddit-video, video, source, [data-mpd], [data-hls]');
      for (const player of players) {
        if (player === root || player.closest('shreddit-comment, .comment, shreddit-post[post-id][slot="recommendation"]')) continue;
        add(player.currentSrc);
        for (const attribute of player.attributes) {
          const value = attribute.value.replaceAll('\\/', '/').replaceAll('\\u0026', '&').replaceAll('&amp;', '&');
          for (const [url] of value.matchAll(/https:\/\/(?:v\.redd\.it|packaged-media\.redd\.it)\/[^\s"'<>\\]+/gi)) add(url);
        }
        if (player.shadowRoot) roots.push(player.shadowRoot);
      }
    }
  }

  for (const meta of document.querySelectorAll('meta[property="og:video"], meta[property="og:video:url"], meta[property="og:video:secure_url"]')) add(meta.content);

  if (sources.some(({ url }) => /^https:\/\/(?:v\.redd\.it|packaged-media\.redd\.it)\//i.test(url))) {
    return { title, sources };
  }

  try {
    const endpoint = new URL(`/comments/${id}.json?raw_json=1&limit=1`, location.origin);
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(4500) });
    if (response.ok) {
      const [listing] = await response.json();
      const data = listing?.data?.children?.find(({ data }) => data?.id === id)?.data;
      for (const entry of [data, ...(data?.crosspost_parent_list ?? [])]) {
        if (!entry) continue;
        const video = entry.secure_media?.reddit_video || entry.media?.reddit_video || entry.preview?.reddit_video_preview;
        add(video?.dash_url);
        add(video?.hls_url);
        if (video?.fallback_url) sources.push({ url: video.fallback_url, width: video.width, height: video.height });
        add(entry.url_overridden_by_dest || entry.url);
      }
      title = data?.title || title;
    }
  } catch {
    // Some posts cannot be read through Reddit's JSON endpoint.
  }
  return { title, sources };
}
