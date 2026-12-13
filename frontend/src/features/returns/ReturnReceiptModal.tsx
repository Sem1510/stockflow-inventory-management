import { useQuery } from '@tanstack/react-query'
import { Download, Printer, RotateCcw, X } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'

import { useToast } from '@/components/shared/NotificationToast'
import { Button } from '@/components/ui/button'
import { downloadReturnReceiptPdf, fetchReturnReceiptBlob } from '@/services/returnService'

interface ReturnReceiptModalProps {
  returnId: number
  returnNumber: string
  onClose: () => void
}

export function ReturnReceiptModal({
  returnId,
  returnNumber,
  onClose,
}: ReturnReceiptModalProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const { notify } = useToast()

  const pdfQuery = useQuery({
    queryKey: ['returns', 'receipt-pdf', returnId],
    queryFn: () => fetchReturnReceiptBlob(returnId),
  })

  const blobUrl = useMemo(() => {
    if (!pdfQuery.data) return null
    return URL.createObjectURL(pdfQuery.data)
  }, [pdfQuery.data])

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl)
    }
  }, [blobUrl])

  const handlePrint = () => {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.focus()
      iframeRef.current.contentWindow.print()
    } else if (blobUrl) {
      window.open(blobUrl, '_blank', 'noopener,noreferrer')
    }
  }

  const handleDownload = async () => {
    try {
      await downloadReturnReceiptPdf(returnId, returnNumber)
    } catch (err) {
      notify({
        variant: 'error',
        title: 'Download failed',
        description: err instanceof Error ? err.message : 'Unable to download receipt',
      })
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="return-receipt-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-[12px] border border-border bg-card shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-primary" />
            <h2 id="return-receipt-title" className="text-base font-semibold">
              Return Receipt / Credit Note — {returnNumber}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={handlePrint} disabled={!blobUrl}>
              <Printer className="h-3.5 w-3.5" />
              Print
            </Button>
            <Button size="sm" onClick={() => void handleDownload()}>
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="rounded p-1.5 text-muted-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-muted/30 p-4">
          {pdfQuery.isLoading ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Rendering return receipt PDF...
            </div>
          ) : pdfQuery.isError ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-destructive">
              <p>Unable to generate return receipt PDF.</p>
              <Button size="sm" variant="outline" onClick={() => void pdfQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : blobUrl ? (
            <iframe
              ref={iframeRef}
              title={`Return Receipt ${returnNumber}`}
              src={blobUrl}
              className="h-full w-full rounded-[8px] border border-border bg-white"
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
