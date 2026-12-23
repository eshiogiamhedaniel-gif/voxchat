export async function createFaceBlur({ stream, videoElement }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.srcObject = stream;
  await video.play();
  canvas.width = video.videoWidth || 640; canvas.height = video.videoHeight || 480;
  const output = canvas.captureStream(24);
  stream.getAudioTracks().forEach(track => output.addTrack(track));
  let detector = null, stopped = false, raf = 0;
  try {
    const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14');
    const files = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
    detector = await vision.FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite' },
      runningMode: 'VIDEO', minDetectionConfidence: 0.45
    });
  } catch (error) {
    output.getTracks().forEach(track => track.stop());
    video.pause();
    throw new Error('Face Blur model could not load. Check internet access and retry. ' + error.message);
  }
  const draw = () => {
    if (stopped) return;
    if (video.readyState >= 2) {
      const w = canvas.width, h = canvas.height;
      ctx.filter = 'none'; ctx.drawImage(video, 0, 0, w, h);
      try {
        const result = detector.detectForVideo(video, performance.now());
        for (const face of result.detections || []) {
          const box = face.boundingBox;
          if (!box) continue;
          const x = Math.max(0, box.originX - box.width * 0.18);
          const y = Math.max(0, box.originY - box.height * 0.2);
          const bw = Math.min(w - x, box.width * 1.36), bh = Math.min(h - y, box.height * 1.4);
          const patch = document.createElement('canvas'); patch.width = Math.max(1, Math.round(bw)); patch.height = Math.max(1, Math.round(bh));
          const pctx = patch.getContext('2d'); pctx.filter = 'blur(18px)';
          pctx.drawImage(canvas, x, y, bw, bh, 0, 0, patch.width, patch.height);
          ctx.drawImage(patch, x, y, bw, bh);
        }
      } catch (e) { console.warn('Face blur frame skipped', e); }
    }
    raf = requestAnimationFrame(draw);
  };
  videoElement.srcObject = output; videoElement.muted = true;
  draw();
  return { stream: output, stop() { stopped = true; cancelAnimationFrame(raf); detector.close(); video.pause(); output.getTracks().forEach(track => track.stop()); } };
}
