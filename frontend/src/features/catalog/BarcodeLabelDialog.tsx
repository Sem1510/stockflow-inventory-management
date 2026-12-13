import { Barcode, Download, Printer, X } from 'lucide-react'
import { useState } from 'react'

import { FormField } from '@/components/shared/FormField'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { getProductBarcodeLabelUrl } from '@/services/catalogService'
import type { Product } from '@/types/catalog'
import { formatINR } from '@/utils/formatters'

interface BarcodeLabelDialogProps {
  product: Product | null
  onClose: () => void
}

export function BarcodeLabelDialog({ product, onClose }: BarcodeLabelDialogProps) {
  const [copies, setCopies] = useState('6')

  if (!product) return null

  const numericCopies = Math.max(1, Math.min(48, Number(copies) || 1))
  const codeValue = (product.barcode || product.sku).trim()
  const isInternalSku = !product.barcode
  const previewUrl = getProductBarcodeLabelUrl(product.id, {
    copies: numericCopies,
    download: false,
  })
  const downloadUrl = getProductBarcodeLabelUrl(product.id, {
    copies: numericCopies,
    download: true,
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="barcode-label-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <h2 id="barcode-label-dialog-title" className="text-base font-semibold">
              Print Barcode Label
            </h2>
            <p className="text-xs text-muted-foreground">
              {product.name} · {formatINR(product.selling_price)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close barcode label dialog"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          <div className="rounded-[10px] border border-border bg-muted/30 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <Barcode className="h-4 w-4 text-primary" />
                {isInternalSku ? 'Internal SKU Code128 Label' : 'Product Barcode (Code128)'}
              </span>
              <span className="font-mono font-semibold text-foreground">{codeValue}</span>
            </div>
            {isInternalSku ? (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                No external barcode is set on this item. Labels encode your internal SKU without
                fabricating registered retail barcode numbers.
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                SKU: <span className="font-mono">{product.sku}</span>
              </p>
            )}
          </div>

          <FormField
            htmlFor="label-copies-input"
            label="Label Copies (A4 Sheet, up to 48)"
            hint="Generates crisp Code128 labels (3x7 grid per A4 page)."
          >
            <Input
              id="label-copies-input"
              type="number"
              min={1}
              max={48}
              value={copies}
              onChange={(e) => setCopies(e.target.value)}
            />
          </FormField>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button asChild variant="outline">
              <a href={downloadUrl} download={`label-${product.sku}.pdf`}>
                <Download className="h-4 w-4" />
                Download PDF
              </a>
            </Button>
            <Button asChild>
              <a href={previewUrl} target="_blank" rel="noopener noreferrer">
                <Printer className="h-4 w-4" />
                Open Print PDF
              </a>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
