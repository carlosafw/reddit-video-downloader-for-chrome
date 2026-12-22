import {
  BlobSource, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource,
  HLS_FORMATS, Input, MP4, Mp4OutputFormat, Output, UrlSource,
} from 'mediabunny';
import { parseDash } from './dash.js';
import { assetPath, mediaUrl } from './reddit.js';

async function fetchMedia(value, init) {
  const url = mediaUrl(value instanceof Request ? value.url : value);
  if (!url) throw new Error('The video URL is outside Reddit’s media hosts.');
  const response = await fetch(value, { ...init, credentials: 'omit' });
  if (!response.ok || !mediaUrl(response.url)) throw new Error(`Reddit media request failed (${response.status}).`);
  return response;
}

function networkInput(url, formats, fetchFn = fetchMedia) {
  return new Input({
    formats,
    source: new UrlSource(url, { fetchFn, getRetryDelay: () => null }),
  });
}

async function loadDash(urls) {
  for (const url of urls) {
    try {
      const response = await fetchMedia(url, { signal: AbortSignal.timeout(5000) });
      const streams = parseDash(await response.text(), new URL(response.url));
      if (streams.video.length) return streams;
    } catch {
      // A post can advertise an expired playlist alongside the public CDN URL.
    }
  }
  return { video: [], audio: [] };
}

async function loadHls(urls) {
  for (const url of urls) {
    const input = networkInput(url, HLS_FORMATS, async (resource, options) => {
      const timeout = AbortSignal.timeout(15000);
      const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
      const response = await fetchMedia(resource, { ...options, signal });
      if (new URL(response.url).pathname.endsWith('.m3u8')) {
        const playlist = await response.clone().text();
        const usesKeys = /^#EXT-X-(?:SESSION-)?KEY:(?![^\r\n]*\bMETHOD=NONE(?:,|\s|$))/mi.test(playlist);
        const isLive = /^#EXTINF:/m.test(playlist) && !/^#EXT-X-ENDLIST/m.test(playlist);
        if (usesKeys || isLive) throw new Error('Only unencrypted, complete Reddit videos are supported.');
      }
      return response;
    });
    try {
      const tracks = await input.getVideoTracks({ filter: async (track) => !await track.hasOnlyKeyPackets() });
      const candidates = await Promise.allSettled(tracks.map(async (track) => ({
        track,
        width: await track.getDisplayWidth(),
        height: await track.getDisplayHeight(),
        bandwidth: await track.getAverageBitrate() || await track.getBitrate(),
      })));
      const video = candidates.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      if (video.length) return { input, video };
    } catch {
      // A DASH playlist or a standalone MP4 may still be available.
    }
    input.dispose();
  }
  return { video: [] };
}

async function measureFile(candidate) {
  if (candidate.width && candidate.height) return candidate;
  const input = networkInput(candidate.url, [MP4], (url, options) => {
    const timeout = AbortSignal.timeout(5000);
    const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    return fetchMedia(url, { ...options, signal });
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (track) return {
      ...candidate,
      width: await track.getDisplayWidth(),
      height: await track.getDisplayHeight(),
      bandwidth: await track.getAverageBitrate() || await track.getBitrate(),
    };
  } catch {
    // A full-file request can still work if the server does not support probing.
  } finally {
    input.dispose();
  }
  return candidate;
}

function rankVideo(a, b) {
  return (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0)
    || (a.frameRate && b.frameRate ? b.frameRate - a.frameRate : 0)
    || (b.bandwidth || 0) - (a.bandwidth || 0);
}

async function readMp4(url) {
  const response = await fetchMedia(url);
  const blob = await response.blob();
  return { blob, input: new Input({ formats: [MP4], source: new BlobSource(blob) }) };
}

async function mux(video, audio) {
  const target = new BufferTarget();
  const format = new Mp4OutputFormat({ fastStart: false });
  const output = new Output({ target, format });
  const videoSource = new EncodedVideoPacketSource(await video.getCodec());
  const audioSource = audio && new EncodedAudioPacketSource(await audio.getCodec());
  output.addVideoTrack(videoSource, { rotation: await video.getRotation() });
  if (audioSource) output.addAudioTrack(audioSource);

  async function copyTrack(track, source) {
    const decoderConfig = await track.getDecoderConfig();
    for await (const packet of new EncodedPacketSink(track).packets()) {
      await source.add(packet, { decoderConfig });
    }
    source.close();
  }

  try {
    await output.start();
    await Promise.all([copyTrack(video, videoSource), audio && copyTrack(audio, audioSource)]);
    await output.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } catch (error) {
    await output.cancel();
    throw error;
  }
}

async function prepareFile(url, audioOptions) {
  const { blob, input } = await readMp4(url);
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('Reddit returned a file without a video track.');
    if (await input.getPrimaryAudioTrack() || !audioOptions.length) return blob.slice(0, blob.size, 'video/mp4');

    for (const audioOption of audioOptions) {
      let audioInput;
      try {
        ({ input: audioInput } = await readMp4(audioOption.url));
        const audio = await audioInput.getPrimaryAudioTrack();
        if (audio) return await mux(video, audio);
      } catch {
        // Try the next audio quality when the preferred track is unavailable.
      } finally {
        audioInput?.dispose();
      }
    }
    throw new Error('Reddit’s audio track could not be downloaded.');
  } finally {
    input.dispose();
  }
}

async function prepareHls(video) {
  const tracks = await video.getPairableAudioTracks();
  if (!tracks.length) return mux(video, null);

  const audioOptions = await Promise.allSettled(tracks.map(async (track) => {
    let bandwidth = await track.getAverageBitrate() || await track.getBitrate();
    if (!bandwidth && tracks.length > 1) {
      const { averageBitrate } = await track.computePacketStats(32);
      bandwidth = averageBitrate;
    }
    return { track, bandwidth: bandwidth || 0 };
  }));
  const available = audioOptions.flatMap((item) => item.status === 'fulfilled' ? [item.value] : []);
  available.sort((a, b) => b.bandwidth - a.bandwidth);
  for (const { track } of available) {
    try {
      return await mux(video, track);
    } catch {
      // Try the next matching audio rendition if this one fails.
    }
  }
  throw new Error('Reddit’s audio track could not be downloaded.');
}

export async function prepareVideo(sources) {
  const seen = new Set();
  const urls = sources.flatMap((source) => {
    const url = mediaUrl(source.url);
    if (!url || !assetPath(url) || seen.has(url.href)) return [];
    seen.add(url.href);
    return [{ ...source, url }];
  });
  if (!urls.length) throw new Error('No Reddit-hosted video found in this post.');

  const asset = assetPath(urls[0].url);
  const primary = urls.filter(({ url }) => assetPath(url) === asset);
  const dashUrls = primary.filter(({ url }) => url.pathname.endsWith('.mpd')).map(({ url }) => url.href);
  const hlsUrls = primary.filter(({ url }) => url.pathname.endsWith('.m3u8')).map(({ url }) => url.href);
  const unique = (list) => [...new Set(list)];
  const [dash, hls] = await Promise.all([
    loadDash(unique([...dashUrls, `https://v.redd.it${asset}/DASHPlaylist.mpd`])),
    loadHls(unique([...hlsUrls, `https://v.redd.it${asset}/HLSPlaylist.m3u8`])),
  ]);
  const files = primary.filter(({ url }) => /\.(?:mp4|m4v)$|\/DASH_\d+$/i.test(url.pathname)
    && !/\b(?:CMAF|DASH)_audio/i.test(url.pathname)
    && !dash.video.some((item) => item.url.href === url.href));
  try {
    const direct = await Promise.all(files.map(measureFile));
    dash.audio.sort((a, b) => b.bandwidth - a.bandwidth);
    let lastError;
    for (const candidate of [...dash.video, ...direct, ...hls.video].sort(rankVideo)) {
      try {
        if (candidate.track) return await prepareHls(candidate.track);
        return await prepareFile(candidate.url, dash.audio);
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError) console.warn('Could not prepare Reddit video:', lastError.message);
    throw new Error('Reddit’s video could not be downloaded. Click to retry.');
  } finally {
    hls.input?.dispose();
  }
}
