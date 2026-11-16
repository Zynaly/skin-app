import { Directory, File, Paths } from 'expo-file-system';

const SAMPLE_PREFIX = 'sample:';

function scansDir() {
  const dir = new Directory(Paths.document, 'scans');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/** Copy a camera/gallery photo from the temporary cache into permanent app storage. */
export async function persistImage(uri: string, id: string): Promise<string> {
  if (uri.startsWith(SAMPLE_PREFIX)) return uri;
  const ext = uri.split('?')[0].split('.').pop()?.toLowerCase() || 'jpg';
  const dest = new File(scansDir(), `${id}.${ext}`);
  if (dest.exists) dest.delete();
  await new File(uri).copy(dest);
  return dest.uri;
}

export function deleteImage(uri: string) {
  if (uri.startsWith(SAMPLE_PREFIX)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // already gone
  }
}

export const isSample = (uri: string) => uri.startsWith(SAMPLE_PREFIX);
export const sampleName = (uri: string) => uri.slice(SAMPLE_PREFIX.length);
