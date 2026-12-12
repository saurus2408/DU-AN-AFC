/**
 * Nén ảnh chuyển khoản ngay trên trình duyệt khách hàng trước khi upload.
 * Mục tiêu: ~100-200 KB, vẫn đọc rõ nội dung giao dịch ngân hàng.
 */
export async function compressPaymentProof(file: File): Promise<File> {
  const maxDimension = 1200;
  const img = await loadImage(file);

  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.round((height * maxDimension) / width);
      width = maxDimension;
    } else {
      width = Math.round((width * maxDimension) / height);
      height = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  // Thử nén WebP (nhẹ nhất), fallback JPEG nếu trình duyệt không hỗ trợ WebP encode
  let blob = await canvasToBlob(canvas, 'image/webp', 0.72);
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', 0.75);
    ext = 'jpg';
  }

  // Nếu vẫn > 220KB, giảm quality thêm một nấc
  if (blob && blob.size > 220 * 1024) {
    const tighter = await canvasToBlob(canvas, blob.type, 0.55);
    if (tighter) blob = tighter;
  }

  if (!blob) return file;
  const baseName = file.name.replace(/\.[^.]+$/, '');
  return new File([blob], `${baseName}.${ext}`, { type: blob.type });
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}
