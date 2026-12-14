// Additional peers are separate from the original two-person connection.
function createConferencePeers({ Peer, Stream, configuration, send, tracks, publish }) {
  const entries = new Map();
  const earlyIce = new Map();
  const emit = (target, payload) => send({ target, ...payload });
  const show = () => publish([...entries].filter(([, value]) => value.hasMedia)
    .map(([id, value]) => ({ id, stream: value.stream })));
  const connectTracks = async (entry) => {
    const current = tracks();
    for (const tx of entry.peer.getTransceivers()) {
      const kind = tx.receiver.track.kind;
      if (kind === 'audio' || kind === 'video') {
        const next = current[kind] || null;
        if (tx.sender.track?.id !== next?.id) await tx.sender.replaceTrack(next);
      }
    }
  };
  function create(id) {
    const peer = new Peer(configuration);
    const entry = { peer, stream: new Stream(), ice: earlyIce.get(id) || [], hasMedia: false, pending: Promise.resolve() };
    earlyIce.delete(id);
    entries.set(id, entry);
    peer.onicecandidate = event => {
      if (event.candidate) emit(id, { candidate: event.candidate.toJSON?.() || event.candidate });
    };
    peer.ontrack = event => {
      if (entries.get(id) !== entry || !event.track) return;
      if (!entry.stream.getTracks().some(track => track.id === event.track.id)) entry.stream.addTrack(event.track);
      entry.hasMedia = true;
      show();
    };
    return entry;
  }
  async function drain(entry) {
    while (entry.peer.remoteDescription && entry.ice.length) await entry.peer.addIceCandidate(entry.ice.shift()).catch(() => {});
  }
  function sequence(entry, fn) {
    const result = entry.pending.then(fn, fn);
    entry.pending = result.catch(() => {});
    return result;
  }
  function close(id) {
    const entry = entries.get(id);
    if (!entry) return;
    entries.delete(id);
    entry.peer.ontrack = null;
    entry.peer.onicecandidate = null;
    entry.peer.close();
    show();
  }
  async function sync(ids, myId) {
    for (const id of entries.keys()) if (!ids.includes(id)) close(id);
    for (const id of earlyIce.keys()) if (!ids.includes(id)) earlyIce.delete(id);
    await Promise.all(ids.map(async id => {
      if (entries.has(id) || Number(myId) > Number(id)) return;
      const entry = create(id);
      await sequence(entry, async () => {
        entry.peer.addTransceiver('audio', { direction: 'sendrecv' });
        entry.peer.addTransceiver('video', { direction: 'sendrecv' });
        await connectTracks(entry);
        await entry.peer.setLocalDescription(await entry.peer.createOffer());
        if (entries.get(id) === entry) emit(id, { description: entry.peer.localDescription.toJSON?.() || entry.peer.localDescription });
      });
    }));
  }
  async function signal(id, { description, candidate }) {
    let entry = entries.get(id);
    if (!entry && !description && candidate) {
      const buffered = earlyIce.get(id) || [];
      if (buffered.length < 64) buffered.push(candidate);
      earlyIce.set(id, buffered);
      return;
    }
    if (!entry && description?.type !== 'offer') return;
    entry ??= create(id);
    await sequence(entry, async () => {
      if (entries.get(id) !== entry) return;
      if (description) {
        await entry.peer.setRemoteDescription(description);
        await drain(entry);
        if (description.type === 'offer') {
          for (const tx of entry.peer.getTransceivers()) if (tx.direction !== 'stopped') tx.direction = 'sendrecv';
          await connectTracks(entry);
          await entry.peer.setLocalDescription(await entry.peer.createAnswer());
          if (entries.get(id) === entry) emit(id, { description: entry.peer.localDescription.toJSON?.() || entry.peer.localDescription });
        }
      } else if (candidate && entry.ice.length < 64) {
        entry.ice.push(candidate);
        await drain(entry);
      }
    });
  }
  return {
    sync, signal,
    updateTracks: () => Promise.all([...entries.values()].map(entry => sequence(entry, () => connectTracks(entry)))),
    close: () => { earlyIce.clear(); for (const id of entries.keys()) close(id); },
  };
}

function conferencePeerIds(state, userId) {
  const id = Number(userId);
  const ids = Array.isArray(state?.ready) ? state.ready.map(Number) : [];
  if (!ids.includes(id)) return [];
  const original = state.originalIds.map(Number);
  return ids.filter(other => other !== id && !(original.includes(id) && original.includes(other)));
}

module.exports = { createConferencePeers, conferencePeerIds };
