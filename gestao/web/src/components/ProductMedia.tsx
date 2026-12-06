import { useEffect, useState } from 'react';
import { FileText, ImageOff, Package } from 'lucide-react';
import { attachmentUrl, fetchBlobUrl, openProtectedFile } from '../lib/files';
import { cn } from '../lib/utils';
import { useToast } from '../context/ToastContext';
import { getErrorMessage } from '../lib/utils';
import type { ProductAttachment } from '../types';

/** Miniatura autenticada da imagem do produto. */
export function ProductThumb({
  productId,
  attachments,
  className,
  onClick,
}: {
  productId?: string | null;
  attachments?: ProductAttachment[];
  className?: string;
  onClick?: () => void;
}) {
  const image = attachments?.find((a) => a.kind === 'IMAGE');
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setSrc(null);
    setFailed(false);
    if (productId && image) {
      fetchBlobUrl(attachmentUrl(productId, image.id))
        .then((url) => alive && setSrc(url))
        .catch(() => alive && setFailed(true));
    }
    return () => { alive = false; };
  }, [productId, image?.id]);

  const base = cn('flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50', className || 'h-12 w-12');

  if (!image) return <div className={base}><Package className="h-5 w-5 text-slate-300" /></div>;
  if (failed) return <div className={base}><ImageOff className="h-5 w-5 text-slate-300" /></div>;
  if (!src) return <div className={cn(base, 'animate-pulse')} />;

  return (
    <button type="button" onClick={onClick} className={cn(base, onClick ? 'cursor-zoom-in' : 'cursor-default')} tabIndex={onClick ? 0 : -1}>
      <img src={src} alt={image.fileName} className="h-full w-full object-cover" />
    </button>
  );
}

/** Abre a imagem do produto em nova aba. */
export function useOpenAttachment() {
  const toast = useToast();
  return (productId: string, att: ProductAttachment, download = false) =>
    openProtectedFile(attachmentUrl(productId, att.id), att.fileName, download).catch((err) =>
      toast.error(getErrorMessage(err, 'Não foi possível abrir o arquivo'))
    );
}

/** Links para fichas técnicas (PDF) do produto. */
export function TechSheetLinks({ productId, attachments }: { productId?: string | null; attachments?: ProductAttachment[] }) {
  const open = useOpenAttachment();
  const pdfs = attachments?.filter((a) => a.kind === 'PDF') || [];
  if (!productId || pdfs.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1.5">
      {pdfs.map((pdf) => (
        <button
          key={pdf.id}
          type="button"
          onClick={() => open(productId, pdf)}
          className="inline-flex max-w-[200px] items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-100"
          title={pdf.fileName}
        >
          <FileText className="h-3 w-3 shrink-0" />
          <span className="truncate">{pdf.fileName}</span>
        </button>
      ))}
    </div>
  );
}
