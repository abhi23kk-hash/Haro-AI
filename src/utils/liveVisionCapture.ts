export type VisionShareKind = 'camera' | 'screen';

export interface ActiveVisionSession {
  kind: VisionShareKind;
  stream: MediaStream;
}

export async function startCameraVisionStream(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access is not supported in this browser.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: 'environment',
      },
      audio: false,
    });
  } catch (err: any) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error('Camera permission was denied. Allow camera access in browser settings and try again.');
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw new Error('No camera device was found on this device.');
    }
    throw new Error(err?.message || 'Unable to start camera preview.');
  }
}

export async function startScreenVisionStream(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    throw new Error('Screen sharing is not supported in this browser.');
  }
  try {
    return await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 15, max: 30 },
      },
      audio: false,
    });
  } catch (err: any) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error('Screen sharing was cancelled or blocked by browser permissions.');
    }
    throw new Error(err?.message || 'Unable to start screen sharing.');
  }
}

export function stopVisionStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {}
    });
  } catch {}
}

export function captureVideoFrameBase64(
  videoEl: HTMLVideoElement | null,
  maxWidth = 960,
  quality = 0.78
): { mimeType: 'image/jpeg'; base64: string; dataUrl: string } | null {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return null;
  }

  const scale = Math.min(1, maxWidth / videoEl.videoWidth);
  const width = Math.max(160, Math.round(videoEl.videoWidth * scale));
  const height = Math.max(90, Math.round(videoEl.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(videoEl, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;

  return {
    mimeType: 'image/jpeg',
    base64: dataUrl.slice(commaIdx + 1),
    dataUrl,
  };
}
