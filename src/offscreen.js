import { prepareVideo } from './media.js';

const preparing = new Set();
const downloads = new Map();

async function prepare({ tabId, sources, filename }) {
  if (preparing.has(tabId) || Array.from(downloads.values()).includes(tabId)) return;
  preparing.add(tabId);
  let url;

  try {
    const blob = await prepareVideo(sources);
    url = URL.createObjectURL(blob);
    downloads.set(url, tabId);
    const result = await chrome.runtime.sendMessage({ target: 'background', type: 'download', url, filename });
    if (!result?.ok) throw new Error(result?.error || 'Chrome could not start the download.');
  } catch (error) {
    if (url) release(url);
    await chrome.runtime.sendMessage({ target: 'background', type: 'failed', tabId, error: error.message });
  } finally {
    preparing.delete(tabId);
  }
}

function release(url) {
  const tabId = downloads.get(url);
  if (downloads.delete(url)) URL.revokeObjectURL(url);
  return tabId;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== 'media' || sender.url !== chrome.runtime.getURL('background.js')) return;
  if (message.type === 'prepare') {
    void prepare(message).catch(console.error);
    respond(true);
  } else if (message.type === 'release') {
    respond(release(message.url));
  }
});
