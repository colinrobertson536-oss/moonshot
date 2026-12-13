// One host sends UI snapshots over encrypted WebRTC. Guests have no
// command channel and never receive credentials or the raw API response.
(() => {
  'use strict';
  const MAX_PACKET = 1400000;
  const MAX_GUESTS = 8;
  const CHUNK = 12000;
  const STALE = 30 * 60000;

  function create({ onChange, onSnapshot, onStop }, Peer = globalThis.Peer, codec = globalThis.RoomCodec) {
    let current;
    const active = room => current === room;
    const status = () => current ? {
      role: current.role, connected: current.connected, code: current.code,
      count: [...current.links].filter(l => l.open).length
    } : null;
    const change = () => onChange(status());

    function end(reason = '') {
      const room = current;
      if (!room) return;
      current = null;
      clearTimeout(room.joinTimer);
      clearTimeout(room.expireTimer);
      try { room.peer?.destroy(); } catch {}
      onStop(reason, room.role);
      change();
    }

    function expire(room, timestamp) {
      clearTimeout(room.expireTimer);
      room.expireTimer = setTimeout(() => {
        if (active(room)) end('Room expired after 30 minutes without fresh prices.');
      }, Math.max(1, timestamp + STALE - Date.now()));
    }

    function send(link, packet) {
      if (!link.open) return;
      try {
        for (let i = 0; i < packet.length; i += CHUNK) {
          link.send((i + CHUNK >= packet.length ? '!' : '+') + packet.slice(i, i + CHUNK));
        }
      } catch { link.close(); }
    }

    async function update(events, kind, updatedAt) {
      const room = current;
      if (room?.role !== 'host' || !room.key) return;
      if (room.kind && room.kind !== kind) throw new Error('Start a new room to change sources.');
      const packet = await codec.seal(room.key, events, kind, updatedAt);
      if (!active(room) || updatedAt <= room.latest) return;
      room.kind = kind;
      room.latest = updatedAt;
      room.packet = packet;
      expire(room, updatedAt);
      for (const link of room.links) send(link, packet);
    }

    function accept(room, link) {
      if (!active(room) || room.role !== 'host' || room.links.size >= MAX_GUESTS ||
          link.label !== 'moonshot-v1' || link.serialization !== 'json') {
        link.on('open', () => link.close());
        link.on('error', () => {});
        return;
      }
      room.links.add(link);
      const forget = () => {
        clearTimeout(timer);
        if (active(room) && room.links.delete(link)) change();
      };
      const timer = setTimeout(() => { forget(); link.close(); }, 20000);
      link.on('close', forget);
      link.on('error', forget);
      link.on('data', () => link.close());
      link.on('open', () => {
        clearTimeout(timer);
        if (!active(room) || !room.links.has(link)) return link.close();
        send(link, room.packet);
        change();
      });
    }

    function receive(room, link) {
      let partial = '';
      const fail = () => {
        if (active(room)) end('Room disconnected. Check that the host is online and rejoin.');
      };
      link.on('error', fail);
      link.on('close', fail);
      link.on('data', async part => {
        if (!active(room)) return;
        if (typeof part !== 'string' || !['+', '!'].includes(part[0]) || part.length > CHUNK + 1 ||
            partial.length + part.length > MAX_PACKET + 1) return fail();
        partial += part.slice(1);
        if (part[0] !== '!') return;
        const packet = partial;
        partial = '';
        try {
          const board = await codec.open(room.key, packet);
          if (!active(room) || board.updatedAt <= room.latest) return;
          if (room.kind && room.kind !== board.kind) return fail();
          room.kind = board.kind;
          room.latest = board.updatedAt;
          clearTimeout(room.joinTimer);
          expire(room, board.updatedAt);
          room.connected = true;
          onSnapshot(board);
          change();
        } catch {
          if (active(room)) end('Could not verify fresh room data. Ask the host to refresh and share the code again.');
        }
      });
    }

    async function start(role, code, board) {
      if (current) throw new Error('Leave the current room first.');
      const room = {role, code, links: new Set(), latest: 0, connected: false};
      current = room;
      change();
      try {
        const {id, key} = await codec.derive(code);
        if (!active(room)) return;
        room.key = key;
        if (role === 'host') await update(board.events, board.kind, board.updatedAt);
        if (!active(room)) return;
        room.joinTimer = setTimeout(() => {
          if (active(room)) end('Connection timed out. Check the host and try again on a network that supports WebRTC.');
        }, 25000);
        // Supplying a random guest ID avoids even an HTTP request for an ID.
        const peer = room.peer = new Peer(role === 'host' ? id : 'msg' + codec.code(), {
          host:'0.peerjs.com', port:443, secure:true, path:'/', debug:0
        });
        peer.on('error', error => {
          if (!active(room)) return;
          if (role === 'host' && room.connected && ['peer-unavailable','webrtc','negotiation-failed'].includes(error.type)) return;
          end(error.type === 'peer-unavailable' ? 'Room unavailable. Confirm the invite code and check the host is online.' :
            'Room network unavailable. Try again or use your own data source.');
        });
        peer.on('disconnected', () => { if (active(room)) end('Lost connection to the room service. Start or join again.'); });
        peer.on('call', call => call.close());
        peer.on('connection', link => accept(room, link));
        peer.on('open', () => {
          if (!active(room)) return;
          if (role === 'host') {
            clearTimeout(room.joinTimer);
            room.connected = true;
            change();
          } else {
            let link;
            try { link = peer.connect(id, { serialization:'json', reliable:true, label:'moonshot-v1' }); }
            catch { return end('Could not connect to this room.'); }
            if (!link) return end('Could not connect to this room.');
            receive(room, link);
          }
        });
      } catch (error) {
        if (active(room)) end(error.message || 'Unable to start the room.');
      }
    }

    return {
      host: board => start('host', codec.code(), board),
      join: code => start('guest', code.trim().toLowerCase()),
      end, status, update
    };
  }
  globalThis.MoonRooms = Object.freeze({create});
})();
