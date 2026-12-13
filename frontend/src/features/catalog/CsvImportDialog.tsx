import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Loader2, Upload, X } from 'lucide-react'
import { useState } from 'react'

import { useToast } from '@/components/shared/NotificationToast'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/services/apiClient'
import { importProductsCsv } from '@/services/catalogService'

interface CsvImportDialogProps {
  open: boolean
  onClose: () => void
}

export function CsvImportDialog({ open, onClose }: CsvImportDialogProps) {
  const [file, setFile] = useState<File | null>(null)
  const { notify } = useToast()
  const queryClient = useQueryClient()

  const importMutation = useMutation({
    mutationFn: (selected: File) => importProductsCsv(selected),
    onSuccess: (data) => {
      notify({
        variant: 'success',
        title: `Imported ${data.created_count} products`,
      })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['categories'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      setFile(null)
      onClose()
    },
  })

  if (!open) return null

  const errorDetails =
    importMutation.error instanceof ApiError &&
    importMutation.error.details &&
    typeof importMutation.error.details === 'object'
      ? (importMutation.error.details as { rows?: Array<{ row: number; error: string }> })
      : null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-import-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-lg rounded-[12px] border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="csv-import-title" className="text-base font-semibold">
            Import Products from CSV
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          <div className="rounded-[8px] border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Required CSV headers:</p>
            <code className="mt-1 block font-mono">
              name,sku,category,selling_price
            </code>
            <p className="mt-2">
              Optional columns:{' '}
              <code className="font-mono">
                barcode,purchase_price,tax_rate,minimum_stock,opening_stock,description
              </code>
              . Any validation error rolls back the entire batch atomically.
            </p>
          </div>

          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Select CSV file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-[8px] file:border file:border-border file:bg-card file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground hover:file:bg-muted"
          />

          {importMutation.isError && (
            <div
              role="alert"
              className="space-y-2 rounded-[8px] border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <div className="flex items-center gap-2 font-medium">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  {importMutation.error instanceof Error
                    ? importMutation.error.message
                    : 'CSV import failed'}
                </span>
              </div>
              {errorDetails?.rows && (
                <ul className="max-h-32 list-disc space-y-0.5 overflow-y-auto pl-5">
                  {errorDetails.rows.map((r) => (
                    <li key={r.row}>
                      Row {r.row}: {r.error}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!file || importMutation.isPending}
              onClick={() => {
                if (file) importMutation.mutate(file)
              }}
            >
              {importMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Upload &amp; Import
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
