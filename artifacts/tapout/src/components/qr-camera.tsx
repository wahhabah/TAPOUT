import { useEffect, useRef, useState } from "react";
import { BrowserQRCodeReader } from "@zxing/browser";
import { NotFoundException } from "@zxing/library";

type QrCameraProps = {
  onScan: (value: string) => void;
};

export default function QrCamera({ onScan }: QrCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const scannedRef = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let disposed = false;
    const reader = new BrowserQRCodeReader();

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera scanning is not available in this browser. Use the store directory or paste QR data below.");
      return;
    }

    reader
      .decodeFromVideoDevice(undefined, video, (result, scanError, controls) => {
        controlsRef.current = controls;
        if (result && !scannedRef.current) {
          scannedRef.current = true;
          controls.stop();
          onScan(result.getText());
          return;
        }
        if (
          scanError &&
          !(scanError instanceof NotFoundException) &&
          !disposed
        ) {
          setError("The camera could not read that code. Adjust the lighting or use manual store selection.");
        }
      })
      .then((controls) => {
        controlsRef.current = controls;
        if (disposed) controls.stop();
      })
      .catch(() => {
        if (!disposed) {
          setError("Camera access was blocked or unavailable. Use the store directory or paste QR data below.");
        }
      });

    return () => {
      disposed = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [onScan]);

  return (
    <div className="overflow-hidden rounded-[24px] border border-border bg-slate-950">
      <video
        ref={videoRef}
        className="aspect-video w-full object-cover"
        muted
        playsInline
        aria-label="Live camera preview for scanning a store QR code"
        data-testid="video-qr-camera"
      />
      {error ? (
        <p
          className="border-t border-white/10 px-4 py-3 text-sm text-amber-200"
          role="status"
          data-testid="status-qr-camera"
        >
          {error}
        </p>
      ) : (
        <p className="border-t border-white/10 px-4 py-3 text-sm text-slate-200">
          Point your camera at a TAPOUT store QR code.
        </p>
      )}
    </div>
  );
}
