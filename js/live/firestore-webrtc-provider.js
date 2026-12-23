import {
  addDoc, collection, deleteDoc, doc, onSnapshot, query, setDoc,
  updateDoc, where
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];

export function createFirestoreLiveProvider({ db }) {
  async function startHost({ roomId, uid, stream, onViewerCount = () => {} }) {
    const viewersRef = collection(db, 'videoLives', roomId, 'viewers');
    const peers = new Map();
    const candidateUnsubs = new Map();
    let closed = false;

    const stopPeer = async viewerUid => {
      candidateUnsubs.get(viewerUid)?.();
      candidateUnsubs.delete(viewerUid);
      peers.get(viewerUid)?.close();
      peers.delete(viewerUid);
    };

    const viewersUnsub = onSnapshot(viewersRef, snap => {
      const connected = snap.docs.filter(d => d.data().status === 'connected').length;
      onViewerCount(connected);
      snap.docs.forEach(async viewerDoc => {
        const viewerUid = viewerDoc.id, data = viewerDoc.data();
        if (data.status !== 'joining' || peers.has(viewerUid) || closed) return;
        const pc = new RTCPeerConnection({ iceServers: ICE });
        let remoteReady = false; const pendingRemoteCandidates = [];
        pc.onconnectionstatechange = () => {
          const state = pc.connectionState;
          const status = state === 'connected' ? 'connected'
            : state === 'failed' ? 'failed'
            : state === 'disconnected' ? 'disconnected'
            : state === 'closed' ? 'closed' : 'connecting';
          updateDoc(doc(viewersRef, viewerUid), { status }).catch(() => {});
        };
        peers.set(viewerUid, pc);
        stream.getTracks().forEach(track => pc.addTrack(track, stream));
        pc.onicecandidate = e => {
          if (e.candidate) addDoc(collection(viewersRef, viewerUid, 'hostCandidates'), e.candidate.toJSON()).catch(() => {});
        };
        candidateUnsubs.set(viewerUid, onSnapshot(collection(viewersRef, viewerUid, 'viewerCandidates'), s => {
          s.docChanges().forEach(change => {
            if (change.type === 'added') { const candidate = new RTCIceCandidate(change.doc.data()); if (remoteReady) pc.addIceCandidate(candidate).catch(() => {}); else pendingRemoteCandidates.push(candidate); }
          });
        }));
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
          remoteReady = true; while (pendingRemoteCandidates.length) await pc.addIceCandidate(pendingRemoteCandidates.shift());
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await updateDoc(doc(viewersRef, viewerUid), { answer: { type: answer.type, sdp: answer.sdp }, status: 'connecting' });
        } catch (err) {
          await updateDoc(doc(viewersRef, viewerUid), { status: 'failed' }).catch(() => {});
          await stopPeer(viewerUid);
        }
      });
      peers.forEach((pc, viewerUid) => {
        if (!snap.docs.some(d => d.id === viewerUid)) stopPeer(viewerUid);
      });
    });

    return {
      close: async () => {
        closed = true;
        viewersUnsub();
        for (const uid of [...peers.keys()]) await stopPeer(uid);
      }
    };
  }

  async function joinViewer({ roomId, uid, stream, onConnectionState = () => {} }) {
    const viewerRef = doc(db, 'videoLives', roomId, 'viewers', uid);
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pc.oniceconnectionstatechange = () => onConnectionState(pc.iceConnectionState);
    pc.onconnectionstatechange = () => onConnectionState(pc.connectionState);
    onConnectionState('connecting');
    let answerUnsub = null, hostCandidatesUnsub = null, closed = false;
    const pendingCandidates = [];
    pc.ontrack = event => {
      const tracks = event.streams?.[0]?.getTracks?.() || [event.track];
      tracks.forEach(track => { if (!stream.getTracks().some(t => t.id === track.id)) stream.addTrack(track); });
    };
    pc.onicecandidate = event => {
      if (event.candidate) addDoc(collection(db, 'videoLives', roomId, 'viewers', uid, 'viewerCandidates'), event.candidate.toJSON()).catch(() => {});
    };
    try {
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await setDoc(viewerRef, { uid, status: 'joining', offer: { type: offer.type, sdp: offer.sdp }, createdAt: Date.now() });
      answerUnsub = onSnapshot(viewerRef, async snap => {
        const data = snap.data();
        if (!data || !data.answer || pc.currentRemoteDescription || closed) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          while (pendingCandidates.length) await pc.addIceCandidate(pendingCandidates.shift());
        } catch (e) { console.warn('Could not apply host answer', e); }
      });
      hostCandidatesUnsub = onSnapshot(collection(db, 'videoLives', roomId, 'viewers', uid, 'hostCandidates'), snap => {
        snap.docChanges().forEach(change => {
          if (change.type !== 'added') return;
          const candidate = new RTCIceCandidate(change.doc.data());
          if (pc.remoteDescription) pc.addIceCandidate(candidate).catch(() => {});
          else pendingCandidates.push(candidate);
        });
      });
      return {
        close: async () => {
          closed = true;
          answerUnsub?.(); hostCandidatesUnsub?.();
          pc.close();
          await deleteDoc(viewerRef).catch(() => {});
        }
      };
    } catch (error) {
      closed = true;
      answerUnsub?.(); hostCandidatesUnsub?.();
      pc.close();
      await deleteDoc(viewerRef).catch(() => {});
      throw error;
    }
  }
  return { startHost, joinViewer };
}
