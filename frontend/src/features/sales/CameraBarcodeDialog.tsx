import { Camera, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'

interface CameraBarcodeDialogProps {
  open: boolean
  onDetected: (code: string) => void
  onClose: () => void
}

interface DetectedBarcode {
  rawValue?: string
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]>
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike

export function CameraBarcodeDialog({
  open,
  onDetected,
  onClose,
}: CameraBarcodeDialogProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [runtimeError, setRuntimeError] = useState<string | null>(null)
  const [statusMessage] = useState('Point camera at product barcode or internal SKU label...')

  const DetectorCtor =
    typeof window !== 'undefined'
      ? (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
      : undefined

  const capabilityError = !DetectorCtor
    ? 'Camera barcode detection (BarcodeDetector API) is not supported in this browser. ' +
      'Please use a USB barcode scanner or type the SKU/barcode in the POS search box.'
    : !navigator.mediaDevices?.getUserMedia
      ? 'Camera access is unavailable in this browser context (requires HTTPS or localhost).'
      : null

  const errorMessage = capabilityError ?? runtimeError

  useEffect(() => {
    if (!open || !DetectorCtor || !navigator.mediaDevices?.getUserMedia) return

    let active = true
    let stream: MediaStream | null = null
    let timerId: number | null = null

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (!active) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
        }
        const detector = new DetectorCtor({
          formats: ['code_128', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_39', 'qr_code'],
        })

        const scanFrame = async () => {
          if (!active || !videoRef.current) return
          try {
            if (videoRef.current.readyState >= 2) {
              const found = await detector.detect(videoRef.current)
              const firstCode = found.find((b) => Boolean(b.rawValue))?.rawValue?.trim()
              if (firstCode) {
                onDetected(firstCode)
                onClose()
                return
              }
            }
          } catch {
            // Continue scanning on frame decode error
          }
          if (active) {
            timerId = window.setTimeout(() => void scanFrame(), 250)
          }
        }
        timerId = window.setTimeout(() => void scanFrame(), 300)
      } catch (err) {
        if (active) {
          setRuntimeError(
            err instanceof Error
              ? `Camera permission or device error: ${err.message}`
              : 'Unable to open camera.',
          )
        }
      }
    }

    void startCamera()

    return () => {
      active = false
      if (timerId !== null) window.clearTimeout(timerId)
      if (stream) {
        stream.getTracks().forEach((track) => track.stop())
      }
    }
  }, [open, DetectorCtor, onDetected, onClose])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-scanner-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md rounded-[12px] border border-border bg-card p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-primary" />
            <h2 id="camera-scanner-title" className="text-base font-semibold">
              Camera Barcode Scanner
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera scanner"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMessage ? (
          <div className="rounded-[10px] border border-warning/40 bg-warning/10 p-4 text-xs text-foreground">
            {errorMessage}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-[10px] border border-border bg-black">
              <video ref={videoRef} playsInline muted className="h-56 w-full object-cover" />
            </div>
            <p className="text-center text-xs text-muted-foreground">{statusMessage}</p>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  )
}
