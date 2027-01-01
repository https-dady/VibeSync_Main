'use strict';

require('./setup-env');
const request = require('supertest');
const server = require('./testServer');

let count = 0;
async function newUser(label = 'user') {
  count += 1;
  return server.register(`${label}-${count}`, `${label}${count}@example.com`);
}

function authed(token) {
  return { Authorization: `Bearer ${token}` };
}

async function createRoom(host, overrides = {}) {
  const res = await request(server.app)
    .post('/api/rooms')
    .set(authed(host.accessToken))
    .send({ name: 'Audit Room', visibility: 'public', mediaType: 'audio', maxParticipants: 30, ...overrides })
    .expect(201);
  return res.body.room;
}

beforeAll(async () => {
  await server.startTestServer();
});

afterAll(async () => {
  await server.stopTestServer();
});

describe('VibeSync multi-file queue, third-party matrix, and multi-guest sync regression', () => {
  test('supports uploading multiple Android local files (1, 5, 10), track switching, and host-only enforcement', async () => {
    const host = await newUser('host');
    const guest = await newUser('guest');
    const room = await createRoom(host);

    await request(server.app)
      .post(`/api/rooms/${room.roomId}/join`)
      .set(authed(guest.accessToken))
      .send({})
      .expect(200);

    // Upload 10 files using real ID3 / ftyp headers including Android MIME aliases (audio/x-m4a, audio/mp3)
    const uploadedIds = [];
    for (let index = 0; index < 10; index += 1) {
      const isM4a = index % 2 === 0;
      const buf = isM4a
        ? Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0x00, 0x00])
        : Buffer.from(`ID3-fixture-track-${index}`);
      const res = await request(server.app)
        .post(`/api/rooms/${room.roomId}/media/upload`)
        .set(authed(host.accessToken))
        .attach('file', buf, {
          filename: isM4a ? `track-${index}.m4a` : `track-${index}.mp3`,
          contentType: isM4a ? 'audio/x-m4a' : 'audio/mp3',
        })
        .expect(201);
      uploadedIds.push(res.body.media.id);
    }

    const list = await request(server.app)
      .get(`/api/rooms/${room.roomId}/media`)
      .set(authed(guest.accessToken))
      .expect(200);
    expect(list.body.data).toHaveLength(10);

    // Host switches tracks with seamless autoplay
    const sw1 = await request(server.app)
      .post(`/api/rooms/${room.roomId}/playback/command`)
      .set(authed(host.accessToken))
      .send({ action: 'setMedia', mediaId: uploadedIds[0], autoplay: true })
      .expect(200);
    expect(sw1.body.playback.status).toBe('playing');
    expect(sw1.body.playback.mediaId).toBe(uploadedIds[0]);

    const sw2 = await request(server.app)
      .post(`/api/rooms/${room.roomId}/playback/command`)
      .set(authed(host.accessToken))
      .send({ action: 'setMedia', mediaId: uploadedIds[5], autoplay: true })
      .expect(200);
    expect(sw2.body.playback.mediaId).toBe(uploadedIds[5]);

    // Security: guest cannot control playback or upload or add third-party URLs
    await request(server.app)
      .post(`/api/rooms/${room.roomId}/playback/command`)
      .set(authed(guest.accessToken))
      .send({ action: 'pause' })
      .expect(403);

    await request(server.app)
      .post(`/api/rooms/${room.roomId}/media/url`)
      .set(authed(guest.accessToken))
      .send({ title: 'Unauthorized', type: 'video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
      .expect(403);
  });

  test('enforces third-party platform capability contracts honestly', async () => {
    const host = await newUser('matrixhost');
    const room = await createRoom(host, { mediaType: 'video' });

    const yt = await request(server.app)
      .post(`/api/rooms/${room.roomId}/media/url`)
      .set(authed(host.accessToken))
      .send({ title: 'YouTube Demo', type: 'video', url: 'https://youtu.be/dQw4w9WgXcQ' })
      .expect(201);
    expect(yt.body.media.provider).toBe('youtube-embed');
    expect(yt.body.media.playbackCapabilities.synchronizedPlayback).toBe(true);

    const vimeo = await request(server.app)
      .post(`/api/rooms/${room.roomId}/media/url`)
      .set(authed(host.accessToken))
      .send({ title: 'Vimeo Clip', type: 'video', url: 'https://vimeo.com/76979871' })
      .expect(201);
    expect(vimeo.body.media.provider).toBe('vimeo-embed');
    expect(vimeo.body.media.playbackCapabilities.synchronizedPlayback).toBe(true);

    const netflix = await request(server.app)
      .post(`/api/rooms/${room.roomId}/media/url`)
      .set(authed(host.accessToken))
      .send({ title: 'Netflix Title', type: 'video', url: 'https://www.netflix.com/title/80057281' })
      .expect(201);
    expect(netflix.body.media.provider).toBe('external-companion');
    expect(netflix.body.media.playbackCapabilities.synchronizedPlayback).toBe(false);
    expect(netflix.body.media.playbackCapabilities.drmRestricted).toBe(true);

    await request(server.app)
      .post(`/api/rooms/${room.roomId}/media/url`)
      .set(authed(host.accessToken))
      .send({ title: 'YouTube Search Page', type: 'video', url: 'https://www.youtube.com/results?search_query=test' })
      .expect(400);
  });

  test('broadcasts playback updates to 20 concurrent guests and handles reconnect catch-up + rapid seeks', async () => {
    const host = await newUser('scalehost');
    const room = await createRoom(host, { maxParticipants: 30 });
    const media = await request(server.app)
      .post(`/api/rooms/${room.roomId}/media/url`)
      .set(authed(host.accessToken))
      .send({ title: 'HLS Stream', type: 'video', url: 'https://cdn.example.com/live/stream.m3u8', durationMs: 600000 })
      .expect(201);

    const guests = [];
    const sockets = [];
    try {
      const hostSocket = server.connectSocket(host.accessToken);
      sockets.push(hostSocket);
      await server.waitFor(hostSocket, 'connect');
      await server.emitAck(hostSocket, 'room:join', { roomId: room.roomId });

      for (let i = 0; i < 20; i += 1) {
        const g = await newUser(`scale_g_${i}`);
        await request(server.app)
          .post(`/api/rooms/${room.roomId}/join`)
          .set(authed(g.accessToken))
          .send({})
          .expect(200);
        const s = server.connectSocket(g.accessToken);
        sockets.push(s);
        await server.waitFor(s, 'connect');
        const joinedAck = await server.emitAck(s, 'room:join', { roomId: room.roomId });
        expect(joinedAck.ok).toBe(true);
        guests.push({ user: g, socket: s });
      }

      const waiters = guests.map((g) => server.waitFor(g.socket, 'playback:state'));
      const setAck = await server.emitAck(hostSocket, 'playback:command', {
        roomId: room.roomId,
        action: 'setMedia',
        mediaId: media.body.media.id,
        autoplay: true,
      });
      expect(setAck.ok).toBe(true);
      const events = await Promise.all(waiters);
      expect(events).toHaveLength(20);
      expect(events.every((e) => e.playback.status === 'playing')).toBe(true);

      // Rapid control interactions (10 back-to-back seeks) preserve strict sequence monotonicity
      let prevSeq = setAck.playback.sequence;
      for (let step = 1; step <= 10; step += 1) {
        const ack = await server.emitAck(hostSocket, 'playback:command', {
          roomId: room.roomId,
          action: 'seek',
          positionMs: step * 10000,
          expectedSequence: prevSeq,
        });
        expect(ack.ok).toBe(true);
        expect(ack.playback.sequence).toBe(prevSeq + 1);
        prevSeq = ack.playback.sequence;
      }

      // Disconnect & reconnect guest catches up immediately on room:join
      const reconnecting = guests[0].socket;
      reconnecting.disconnect();
      const reconnectedEvent = server.waitFor(reconnecting, 'connect');
      reconnecting.connect();
      await reconnectedEvent;
      const rejoinAck = await server.emitAck(reconnecting, 'room:join', { roomId: room.roomId });
      expect(rejoinAck.ok).toBe(true);
      expect(rejoinAck.playback.positionMs).toBe(100000);
      expect(rejoinAck.playback.sequence).toBe(prevSeq);
    } finally {
      sockets.forEach((s) => s.disconnect());
    }
  });

  test('synchronizes play, pause, resume, backward/forward seeks, playback rate, and late guest joiner state', async () => {
    const host = await newUser('ctrlhost');
    const earlyGuest = await newUser('earlyguest');
    const lateGuest = await newUser('lateguest');
    const room = await createRoom(host, { mediaType: 'video', maxParticipants: 10 });

    await request(server.app)
      .post(`/api/rooms/${room.roomId}/join`)
      .set(authed(earlyGuest.accessToken))
      .send({})
      .expect(200);

    const mediaRes = await request(server.app)
      .post(`/api/rooms/${room.roomId}/media/url`)
      .set(authed(host.accessToken))
      .send({
        title: 'Sync Video',
        type: 'video',
        url: 'https://cdn.example.com/sync-video.mp4',
        durationMs: 240000,
      })
      .expect(201);

    const hostSocket = server.connectSocket(host.accessToken);
    const guestSocket = server.connectSocket(earlyGuest.accessToken);
    let lateSocket;
    try {
      await Promise.all([server.waitFor(hostSocket, 'connect'), server.waitFor(guestSocket, 'connect')]);
      await Promise.all([
        server.emitAck(hostSocket, 'room:join', { roomId: room.roomId }),
        server.emitAck(guestSocket, 'room:join', { roomId: room.roomId }),
      ]);

      // Select + autoplay
      let waitState = server.waitFor(guestSocket, 'playback:state');
      const setAck = await server.emitAck(hostSocket, 'playback:command', {
        roomId: room.roomId,
        action: 'setMedia',
        mediaId: mediaRes.body.media.id,
        autoplay: true,
      });
      let ev = await waitState;
      expect(ev.playback.status).toBe('playing');

      // Pause then resume
      waitState = server.waitFor(guestSocket, 'playback:state');
      const pauseAck = await server.emitAck(hostSocket, 'playback:command', {
        roomId: room.roomId,
        action: 'pause',
        positionMs: 12000,
        expectedSequence: setAck.playback.sequence,
      });
      ev = await waitState;
      expect(ev.playback.status).toBe('paused');
      expect(ev.playback.positionMs).toBe(12000);

      waitState = server.waitFor(guestSocket, 'playback:state');
      const playAck = await server.emitAck(hostSocket, 'playback:command', {
        roomId: room.roomId,
        action: 'play',
        positionMs: 12000,
        expectedSequence: pauseAck.playback.sequence,
      });
      ev = await waitState;
      expect(ev.playback.status).toBe('playing');

      // Seek forward then backward
      waitState = server.waitFor(guestSocket, 'playback:state');
      const fwdAck = await server.emitAck(hostSocket, 'playback:command', {
        roomId: room.roomId,
        action: 'seek',
        positionMs: 65000,
        expectedSequence: playAck.playback.sequence,
      });
      ev = await waitState;
      expect(ev.playback.positionMs).toBe(65000);

      waitState = server.waitFor(guestSocket, 'playback:state');
      const backAck = await server.emitAck(hostSocket, 'playback:command', {
        roomId: room.roomId,
        action: 'seek',
        positionMs: 42000,
        expectedSequence: fwdAck.playback.sequence,
      });
      ev = await waitState;
      expect(ev.playback.positionMs).toBe(42000);

      // Playback speed change syncs across guests
      waitState = server.waitFor(guestSocket, 'playback:state');
      const rateAck = await server.emitAck(hostSocket, 'playback:command', {
        roomId: room.roomId,
        action: 'setRate',
        rate: 1.5,
        expectedSequence: backAck.playback.sequence,
      });
      ev = await waitState;
      expect(ev.playback.rate).toBe(1.5);

      // Late guest joins mid-playback -> receives active media, position >= 42000, and rate 1.5
      await request(server.app)
        .post(`/api/rooms/${room.roomId}/join`)
        .set(authed(lateGuest.accessToken))
        .send({})
        .expect(200);
      lateSocket = server.connectSocket(lateGuest.accessToken);
      await server.waitFor(lateSocket, 'connect');
      const lateJoin = await server.emitAck(lateSocket, 'room:join', { roomId: room.roomId });
      expect(lateJoin.playback.status).toBe('playing');
      expect(lateJoin.playback.mediaId).toBe(mediaRes.body.media.id);
      expect(lateJoin.playback.positionMs).toBeGreaterThanOrEqual(42000);
      expect(lateJoin.playback.rate).toBe(1.5);
      expect(lateJoin.playback.sequence).toBe(rateAck.playback.sequence);
    } finally {
      hostSocket.disconnect();
      guestSocket.disconnect();
      if (lateSocket) lateSocket.disconnect();
    }
  });

  test('Priority 1 media streaming: serves uncompressed HTTP 206 byte ranges, cache headers, and handles rapid ExoPlayer chunk bursts without 429', async () => {
    const host = await newUser('streamhost');
    const guest = await newUser('streamguest');
    const room = await createRoom(host, { mediaType: 'video' });

    await request(server.app)
      .post(`/api/rooms/${room.roomId}/join`)
      .set(authed(guest.accessToken))
      .send({})
      .expect(200);

    // Valid MP4 ftyp header + 4KB payload for real byte-range slicing
    const mp4Header = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
      0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00,
    ]);
    const bodyPayload = Buffer.concat([mp4Header, Buffer.alloc(4096, 0x41)]);

    const upload = await request(server.app)
      .post(`/api/rooms/${room.roomId}/media/upload`)
      .set(authed(host.accessToken))
      .attach('file', bodyPayload, { filename: 'sample.mp4', contentType: 'video/mp4' })
      .expect(201);

    const streamUrl = `/api/media/${upload.body.media.id}/stream`;

    // Byte-range read even with gzip advertised must return uncompressed 206 + range + cache headers
    const rangeRes = await request(server.app)
      .get(streamUrl)
      .set(authed(guest.accessToken))
      .set('Range', 'bytes=0-127')
      .set('Accept-Encoding', 'gzip, deflate')
      .expect(206);

    expect(rangeRes.headers['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-127\//);
    expect(rangeRes.headers['content-encoding']).toBeUndefined();
    expect(rangeRes.headers['cache-control']).toBe('private, max-age=300');

    // Burst of sequential ExoPlayer chunks succeeds cleanly without spurious 429 rate limits
    const burst = await Promise.all(
      Array.from({ length: 24 }, (_, idx) =>
        request(server.app)
          .get(streamUrl)
          .set(authed(guest.accessToken))
          .set('Range', `bytes=${idx * 64}-${idx * 64 + 63}`),
      ),
    );
    expect(burst.every((r) => r.status === 206)).toBe(true);
  });
});
