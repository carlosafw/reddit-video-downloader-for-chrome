# Reddit Video Downloader for Chrome

<img src="src/icon.png" alt="Extension icon" width="64" height="64">

Save the best available version of a Reddit video as an MP4 with one toolbar click. Chrome stays on the post while the extension selects the highest available resolution and combines separate audio and video tracks without re-encoding.

[Download the latest release for Chrome](https://github.com/carlosafw/reddit-video-downloader-for-chrome/releases/latest/download/reddit-video-downloader-for-chrome.zip)

## Install

1. Download and extract the release ZIP.
2. Open `chrome://extensions` in Chrome 116 or newer and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted `reddit-video-downloader-for-chrome` folder containing `manifest.json`.
4. Open Chrome’s **Extensions** menu and pin **Reddit Video Downloader for Chrome**.

## Download a video

Open a Reddit post with a video and click the toolbar icon. The icon shows `…` while the file is being prepared. Find the saved MP4 in Chrome’s downloads. If the icon shows `!`, hover over it for details.

The extension supports videos hosted by Reddit on `v.redd.it` and `packaged-media.redd.it`. On posts with multiple clips, it saves the first Reddit-hosted video it finds in the post.

## Privacy

The extension reads the active Reddit post when you click the icon. It requests media from Reddit and processes the MP4 on your device. It uses no third-party download service or analytics.

## Build from source

With Node.js 18 or newer, run the following from the project directory.

```sh
npm ci
npm run build
```

Select `dist` in Chrome’s **Load unpacked** dialog. After rebuilding, click **Reload** on the extension’s card in `chrome://extensions`.

The build bundles Mediabunny for assembling video and audio tracks. [Third-party license and source](THIRD_PARTY.md)
