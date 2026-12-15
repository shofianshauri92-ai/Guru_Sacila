export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand below (e.g. iframe clipboard-write restriction)
    }
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';

  const activeEl = document.activeElement as HTMLElement | null;
  document.body.appendChild(textarea);

  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return typeof document.execCommand === 'function'
      ? document.execCommand('copy')
      : false;
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (activeEl && typeof activeEl.focus === 'function') {
      try {
        activeEl.focus({ preventScroll: true });
      } catch {
        // Ignore focus restoration failures
      }
    }
  }
}

export function buildAdiRegistrationTemplate(options?: {
  packageId?: string;
  sha256Fingerprint?: string | null;
}): string {
  const packageId = options?.packageId?.trim() || 'id.sch.guruadminpro.app';
  const sha256 = options?.sha256Fingerprint?.trim();

  const lines = [
    '# File Kepemilikan Google Play / Android Developer Verification (ADI)',
    `# Package Name : ${packageId}`,
    ...(sha256 ? [`# SHA-256      : ${sha256}`] : []),
    '# Petunjuk: Ganti nilai di bawah dengan isi asli dari Google Play Console / Android Developer Console bila sudah tersedia.',
    `# Target URL: https://<domain-anda>/.well-known/adi-registration.properties`,
    `${packageId}=VERIFIKASI_KEPEMILIKAN_GURU_ADMIN_PRO`,
  ];

  return `${lines.join('\n')}\n`;
}
