import { readPost } from './read-post.js';
import { assetPath, filenameFor, mediaUrl, parseUrl, postId } from './reddit.js';

const offscreenUrl = chrome.runtime.getURL('offscreen.html');
const toolbarTitle = 'Download Reddit video';
const readingTabs = new Set();
let creatingDocument;

async function showStatus(tabId, badge, title) {
  // A download can finish after its source tab has closed.
  await Promise.allSettled([
    chrome.action.setBadgeText({ tabId, text: badge }),
    chrome.action.setBadgeBackgroundColor({ tabId, color: badge === '!' ? '#b42318' : '#4054a0' }),
    chrome.action.setTitle({ tabId, title }),
  ]);
}

async function openOffscreen() {
  creatingDocument ??= (async () => {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [offscreenUrl],
    });
    if (!contexts.length) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['DOM_PARSER', 'BLOBS'],
        justification: 'Read Reddit media playlists and prepare a local video download.',
      });
    }
  })().finally(() => { creatingDocument = undefined; });
  await creatingDocument;
}

chrome.action.onClicked.addListener(async (tab) => {
  const tabId = tab.id;
  if (tabId === undefined || readingTabs.has(tabId)) return;
  readingTabs.add(tabId);

  try {
    const id = postId(parseUrl(tab.url));
    const media = mediaUrl(tab.url);
    const asset = media && assetPath(media);
    if (!id && !asset) throw new Error('Open a Reddit video post first.');
    await showStatus(tabId, '…', 'Preparing Reddit video…');

    let post = { sources: [{ url: media?.href }], title: 'Reddit video' };
    if (id) {
      const [injection] = await chrome.scripting.executeScript({ target: { tabId }, func: readPost, args: [id] });
      post = injection?.result;
    }
    const sources = post?.sources.filter(({ url }) => mediaUrl(url)) ?? [];
    if (!sources.length) throw new Error('No Reddit-hosted video found in this post.');

    await openOffscreen();
    await chrome.runtime.sendMessage({
      target: 'media', type: 'prepare', tabId, sources,
      filename: filenameFor(post.title, id || asset.split('/').at(-1).slice(0, 36)),
    });
  } catch (error) {
    await showStatus(tabId, '!', error.message || 'Could not read this Reddit post.');
  } finally {
    readingTabs.delete(tabId);
  }
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== 'background' || sender.url !== offscreenUrl) return;
  if (message.type === 'download') {
    if (!message.url.startsWith(`blob:${chrome.runtime.getURL('')}`)) {
      respond({ error: 'Invalid download URL.' });
      return;
    }
    chrome.downloads.download({ url: message.url, filename: message.filename, conflictAction: 'uniquify', saveAs: false })
      .then(() => respond({ ok: true }), (error) => respond({ error: error.message }));
    return true;
  }
  if (message.type === 'failed') {
    void showStatus(message.tabId, '!', message.error);
  }
});

chrome.downloads.onChanged.addListener(async ({ id, state }) => {
  if (!['complete', 'interrupted'].includes(state?.current)) return;
  const [item] = await chrome.downloads.search({ id });
  if (item?.byExtensionId !== chrome.runtime.id || !item.url.startsWith(`blob:${chrome.runtime.getURL('')}`)) return;

  try {
    const tabId = await chrome.runtime.sendMessage({ target: 'media', type: 'release', url: item.url });
    if (typeof tabId !== 'number') return;
    if (state.current === 'complete') await showStatus(tabId, '', toolbarTitle);
    else await showStatus(tabId, '!', 'Chrome could not finish the download. Click to retry.');
  } catch {
    // Chrome may have closed the document during browser shutdown.
  }
});
