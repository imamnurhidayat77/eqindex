// Show files: the label on a file's tile and its size in words.
const KINDS = {
  'application/pdf': 'PDF',
  'image/png': 'IMG', 'image/jpeg': 'IMG', 'image/webp': 'IMG',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOC',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLS',
};

export const docKind = (mime) => KINDS[mime] || 'FILE';

export function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
