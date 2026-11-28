'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { X, Download, Upload, CheckCircle, AlertCircle } from 'lucide-react';
import { useTranslations } from 'use-intl';

interface ProductsCsvModalProps {
  open: boolean;
  csvType: 'categories' | 'products' | 'addons';
  onClose: () => void;
  onImported: () => void;
}

export function ProductsCsvModal({
  open,
  csvType,
  onClose,
  onImported,
}: ProductsCsvModalProps) {
  const t = useTranslations('products');
  const tCommon = useTranslations('common');

  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvResult, setCsvResult] = useState<Record<string, unknown> | null>(null);
  const [csvUploading, setCsvUploading] = useState(false);

  useEffect(() => {
    if (open) {
      setCsvFile(null);
      setCsvResult(null);
    }
  }, [open, csvType]);

  if (!open) return null;

  const downloadCsv = async (path: string, filename: string) => {
    try {
      const res = await api.get(path, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(tCommon('downloadFailed'));
    }
  };

  const handleCsvUpload = async () => {
    if (!csvFile) return;
    setCsvUploading(true);
    setCsvResult(null);
    try {
      const text = await csvFile.text();
      const res = await api.post(`/menu-csv/import/${csvType}`, { csv: text });
      setCsvResult(res.data);
      onImported();
    } catch {
      toast.error(tCommon('importFailed'));
    } finally {
      setCsvUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-card rounded-2xl p-6 w-full max-w-lg">
        <div className="flex justify-between items-center mb-5">
          <h2 className="text-lg font-bold">
            {t('csvModalTitle', { type: csvType === 'categories' ? t('tabCategories') : csvType === 'products' ? t('tabProducts') : t('tabAddonGroups') })}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-muted-foreground">
            <X size={20} />
          </button>
        </div>

        <div className="space-y-5">
          <div className="bg-muted rounded-xl p-4 space-y-3">
            <p className="text-sm font-medium text-foreground">{t('download')}</p>
            <div className="flex gap-3">
              <button
                onClick={() => downloadCsv(`/menu-csv/template/${csvType}`, `${csvType}-template.csv`)}
                className="flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg bg-card hover:bg-muted font-medium"
              >
                <Download size={14} /> {t('csvBlankTemplate')}
              </button>
              <button
                onClick={() => downloadCsv(`/menu-csv/export/${csvType}`, `${csvType}-export.csv`)}
                className="flex items-center gap-2 px-4 py-2 text-sm border border-border rounded-lg bg-card hover:bg-muted font-medium"
              >
                <Download size={14} /> {t('csvCurrentData')}
              </button>
            </div>
            {csvType === 'products' && <p className="text-xs text-muted-foreground">{t('csvProductsHelp')}</p>}
            {csvType === 'categories' && <p className="text-xs text-muted-foreground">{t('csvCategoriesHelp')}</p>}
            {csvType === 'addons' && <p className="text-xs text-muted-foreground">{t('csvAddonsHelp')}</p>}
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium text-foreground">{t('uploadCsv')}</p>
            <label className="flex flex-col items-center justify-center w-full h-28 border-2 border-dashed border-border rounded-xl cursor-pointer hover:bg-muted transition-colors">
              <Upload size={20} className="text-gray-400 mb-1" />
              <span className="text-sm text-muted-foreground">
                {csvFile ? csvFile.name : t('csvChooseFile')}
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => { setCsvFile(e.target.files?.[0] ?? null); setCsvResult(null); }}
              />
            </label>
            {csvFile && (
              <Button onClick={handleCsvUpload} disabled={csvUploading} className="w-full">
                {csvUploading ? t('csvImporting') : tCommon('import')}
              </Button>
            )}
          </div>

          {csvResult && (
            <div className="rounded-xl border border-border overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-3 bg-green-50 border-b border-border">
                <CheckCircle size={15} className="text-green-600" />
                <span className="text-sm font-medium text-green-800">{t('importComplete')}</span>
              </div>
              <div className="px-4 py-3 text-sm text-foreground space-y-1">
                {csvType === 'addons' ? (
                  <>
                    <p>{t('csvGroupsCreated')} <span className="font-medium">{String(csvResult.groups_created ?? 0)}</span></p>
                    <p>{t('csvAddonsCreated')} <span className="font-medium">{String(csvResult.addons_created ?? 0)}</span></p>
                  </>
                ) : (
                  <p>{tCommon('created')} <span className="font-medium">{String(csvResult.created ?? 0)}</span></p>
                )}
                <p>{tCommon('skipped')} <span className="font-medium">{String(csvResult.skipped ?? 0)}</span></p>
              </div>
              {Array.isArray(csvResult.warnings) && (csvResult.warnings as string[]).length > 0 && (
                <div className="px-4 py-3 border-t border-border bg-amber-50">
                  <div className="flex items-center gap-2 mb-2">
                    <AlertCircle size={14} className="text-amber-500" />
                    <span className="text-xs font-medium text-amber-700">{t('csvMissingFields')}</span>
                  </div>
                  <ul className="space-y-1">
                    {(csvResult.warnings as string[]).map((w, i) => (
                      <li key={i} className="text-xs text-amber-800">{w}</li>
                    ))}
                  </ul>
                </div>
              )}
              {Array.isArray(csvResult.errors) && (csvResult.errors as string[]).length > 0 && (
                <div className="px-4 py-3 border-t border-border">
                  <div className="flex items-center gap-2 mb-2">
                    <AlertCircle size={14} className="text-red-500" />
                    <span className="text-xs font-medium text-red-700">{t('csvSkippedErrors')}</span>
                  </div>
                  <ul className="space-y-1">
                    {(csvResult.errors as string[]).map((e, i) => (
                      <li key={i} className="text-xs text-muted-foreground">{e}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
