import { useQuery } from '@tanstack/react-query'
import { Download, Printer, Receipt, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useToast } from '@/components/shared/NotificationToast'
import { Button } from '@/components/ui/button'
import { downloadSaleInvoicePdf, fetchSaleInvoiceBlob } from '@/services/salesService'
import type { InvoicePdfLayout } from '@/types/sales'

interface InvoicePreviewModalProps {
  saleId: number
  invoiceNumber: string
  initialLayout?: InvoicePdfLayout
  onClose: () => void
}

export function InvoicePreviewModal({
  saleId,
  invoiceNumber,
  initialLayout = 'a4',
  onClose,
}: InvoicePreviewModalProps) {
  const [layout, setLayout] = useState<InvoicePdfLayout>(initialLayout)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const { notify } = useToast()

  const pdfQuery = useQuery({
    queryKey: ['sales', 'invoice-pdf', saleId, layout],
    queryFn: () => fetchSaleInvoiceBlob(saleId, layout),
  })

  const blobUrl = useMemo(() => {
    if (!pdfQuery.data) return null
    return URL.createObjectURL(pdfQuery.data)
  }, [pdfQuery.data])

  useEffect(() => {
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl)
      }
    }
  }, [blobUrl])

  const handlePrint = () => {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.focus()
      iframeRef.current.contentWindow.print()
      return
    }
    if (blobUrl) {
      window.open(blobUrl, '_blank', 'noopener,noreferrer')
    }
  }

  const handleDownload = async () => {
    try {
      await downloadSaleInvoicePdf(saleId, invoiceNumber, layout)
    } catch (err) {
      notify({
        variant: 'error',
        title: 'Download failed',
        description: err instanceof Error ? err.message : 'Unable to download PDF',
      })
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-preview-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[12px] border border-border bg-card shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-primary" />
            <h2 id="invoice-preview-title" className="text-base font-semibold">
              Invoice Preview — {invoiceNumber}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[8px] border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setLayout('a4')}
                className={`rounded-[6px] px-2.5 py-1 text-xs font-medium ${
                  layout === 'a4'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                A4 PDF
              </button>
              <button
                type="button"
                onClick={() => setLayout('thermal')}
                className={`rounded-[6px] px-2.5 py-1 text-xs font-medium ${
                  layout === 'thermal'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                80mm Receipt
              </button>
            </div>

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
              Rendering PDF invoice...
            </div>
          ) : pdfQuery.isError ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-destructive">
              <p>Unable to generate invoice PDF preview.</p>
              <Button size="sm" variant="outline" onClick={() => void pdfQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : blobUrl ? (
            <iframe
              ref={iframeRef}
              title={`Invoice ${invoiceNumber}`}
              src={blobUrl}
              className="h-full w-full rounded-[8px] border border-border bg-white"
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
