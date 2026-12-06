import api from './api';

/** Cache de blobs autenticados (URL de anexo -> object URL). */
const blobCache = new Map<string, Promise<string>>();

export function attachmentUrl(productId: string, attachmentId: string) {
  return `/products/${productId}/attachments/${attachmentId}`;
}

/** Busca um arquivo protegido por token e devolve um object URL (com cache). */
export function fetchBlobUrl(path: string): Promise<string> {
  let cached = blobCache.get(path);
  if (!cached) {
    cached = api.get(path, { responseType: 'blob' }).then((res) => URL.createObjectURL(res.data as Blob));
    cached.catch(() => blobCache.delete(path));
    blobCache.set(path, cached);
  }
  return cached;
}

export function invalidateBlob(path: string) {
  const cached = blobCache.get(path);
  if (cached) cached.then((url) => URL.revokeObjectURL(url)).catch(() => {});
  blobCache.delete(path);
}

/**
 * Abre um arquivo protegido (PDF, imagem) numa nova aba.
 * A aba é aberta antes da requisição para não ser bloqueada como pop-up.
 */
export async function openProtectedFile(path: string, fileName?: string, download = false) {
  const win = download ? null : window.open('', '_blank');
  try {
    const res = await api.get(path, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    if (download || !win) {
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || 'arquivo';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else {
      win.location.href = url;
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    win?.close();
    // Respostas de erro vêm como Blob: converte para ler a mensagem
    const data = (err as { response?: { data?: unknown } })?.response?.data;
    if (data instanceof Blob) {
      let json: unknown;
      try {
        json = JSON.parse(await data.text());
      } catch {
        throw err;
      }
      throw { response: { data: json } };
    }
    throw err;
  }
}

/** Reduz imagens grandes (máx. 1600px, JPEG) antes do envio. */
export async function compressImage(file: File, maxSize = 1600, quality = 0.85): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;

  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) return file;
  const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
  return new File([blob], name, { type: 'image/jpeg' });
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
