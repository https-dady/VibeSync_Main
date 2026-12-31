function escapeAttr(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildYouTubeHtml(videoId) {
  const safeId = escapeAttr(videoId);
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body, #player { width: 100%; height: 100%; background: #000; overflow: hidden; }
  </style>
</head>
<body>
  <div id="player"></div>
  <script src="https://www.youtube.com/iframe_api"></script>
  <script>
    var player = null;
    var ready = false;
    var progressTimer = null;

    function send(payload) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    }

    function onYouTubeIframeAPIReady() {
      player = new YT.Player('player', {
        videoId: '${safeId}',
        playerVars: {
          playsinline: 1,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          enablejsapi: 1,
          origin: 'https://www.youtube.com'
        },
        events: {
          onReady: function() {
            ready = true;
            var dur = 0;
            try { dur = player.getDuration() || 0; } catch (e) {}
            send({ type: 'loaded', duration: dur });
            if (progressTimer) clearInterval(progressTimer);
            progressTimer = setInterval(function() {
              if (!ready || !player) return;
              try {
                send({
                  type: 'progress',
                  currentTime: player.getCurrentTime() || 0,
                  duration: player.getDuration() || 0
                });
              } catch (e) {}
            }, 400);
          },
          onStateChange: function(event) {
            if (event.data === 3) send({ type: 'buffer', isBuffering: true });
            else if (event.data === 1) send({ type: 'buffer', isBuffering: false });
            else if (event.data === 0) send({ type: 'ended' });
          },
          onError: function(event) {
            send({
              type: 'error',
              provider: 'youtube-embed',
              errorCode: event && event.data,
              message: 'YouTube playback error (' + (event && event.data) + ')'
            });
          }
        }
      });
    }

    window.__vibesyncCmd = function(cmd, val) {
      if (!ready || !player) return;
      try {
        if (cmd === 'play') player.playVideo();
        else if (cmd === 'pause') player.pauseVideo();
        else if (cmd === 'seek') player.seekTo(Number(val) || 0, true);
        else if (cmd === 'rate') player.setPlaybackRate(Number(val) || 1);
      } catch (e) {}
    };
  </script>
</body>
</html>`;
}

export function buildVimeoHtml(videoId) {
  const safeId = escapeAttr(videoId);
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body, iframe { width: 100%; height: 100%; background: #000; border: 0; overflow: hidden; }
  </style>
</head>
<body>
  <iframe id="vimeo-player" src="https://player.vimeo.com/video/${safeId}?playsinline=1&title=0&byline=0" allow="autoplay; fullscreen; picture-in-picture"></iframe>
  <script src="https://player.vimeo.com/api/player.js"></script>
  <script>
    function send(payload) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    }
    var iframe = document.getElementById('vimeo-player');
    var player = new Vimeo.Player(iframe);
    var ready = false;
    player.ready().then(function() {
      ready = true;
      player.getDuration().then(function(dur) {
        send({ type: 'loaded', duration: Number(dur) || 0 });
      }).catch(function() { send({ type: 'loaded', duration: 0 }); });
    }).catch(function() {
      send({ type: 'error', provider: 'vimeo-embed', message: 'This Vimeo video cannot be embedded.' });
    });
    player.on('timeupdate', function(data) {
      send({ type: 'progress', currentTime: Number(data.seconds) || 0, duration: Number(data.duration) || 0 });
    });
    player.on('bufferstart', function() { send({ type: 'buffer', isBuffering: true }); });
    player.on('bufferend', function() { send({ type: 'buffer', isBuffering: false }); });
    player.on('ended', function() { send({ type: 'ended' }); });
    player.on('error', function(err) {
      send({ type: 'error', provider: 'vimeo-embed', message: (err && err.message) || 'Vimeo playback failed.' });
    });
    window.__vibesyncCmd = function(cmd, val) {
      if (!ready) return;
      if (cmd === 'play') player.play().catch(function(){});
      else if (cmd === 'pause') player.pause().catch(function(){});
      else if (cmd === 'seek') player.setCurrentTime(Number(val) || 0).catch(function(){});
      else if (cmd === 'rate') player.setPlaybackRate(Number(val) || 1).catch(function(){});
    };
  </script>
</body>
</html>`;
}

export function buildSoundCloudHtml(trackUrl) {
  const encoded = encodeURIComponent(String(trackUrl || ''));
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body, iframe { width: 100%; height: 100%; background: #0D0E10; border: 0; overflow: hidden; }
  </style>
</head>
<body>
  <iframe id="sc-widget" allow="autoplay" src="https://w.soundcloud.com/player/?url=${encoded}&color=%23FD8549&auto_play=false&show_teaser=false&visual=true"></iframe>
  <script src="https://w.soundcloud.com/player/api.js"></script>
  <script>
    function send(payload) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      }
    }
    var widget = SC.Widget(document.getElementById('sc-widget'));
    var ready = false;
    var cachedDurationSec = 0;
    widget.bind(SC.Widget.Events.READY, function() {
      ready = true;
      widget.getDuration(function(ms) {
        cachedDurationSec = (Number(ms) || 0) / 1000;
        send({ type: 'loaded', duration: cachedDurationSec });
      });
    });
    widget.bind(SC.Widget.Events.PLAY_PROGRESS, function(data) {
      send({ type: 'progress', currentTime: (Number(data.currentPosition) || 0) / 1000, duration: cachedDurationSec });
    });
    widget.bind(SC.Widget.Events.FINISH, function() { send({ type: 'ended' }); });
    widget.bind(SC.Widget.Events.ERROR, function() {
      send({ type: 'error', provider: 'soundcloud-embed', message: 'SoundCloud widget could not play this track.' });
    });
    window.__vibesyncCmd = function(cmd, val) {
      if (!ready) return;
      if (cmd === 'play') widget.play();
      else if (cmd === 'pause') widget.pause();
      else if (cmd === 'seek') widget.seekTo((Number(val) || 0) * 1000);
    };
  </script>
</body>
</html>`;
}
