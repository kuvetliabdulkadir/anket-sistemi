// Sistemin ürettiği Excel / CSV dosyaları önce tarayıcıda gösterilir, "İndir" ile indirilir.
// Her yerden onizleVeIndir(blob, ad) çağrılır; pencere tek bir yerde (main.tsx) durur.
import { useEffect, useState } from 'react';
import { DocumentViewer, XLSX_MIME, canPreview } from '@anket/survey-renderer';
import { downloadBlob } from './xlsx';

interface Dosya { blob: Blob; name: string; mime: string }
let goster: ((d: Dosya) => void) | null = null;

const turu = (ad: string) => (/\.xlsx$/i.test(ad) ? XLSX_MIME : /\.csv$/i.test(ad) ? 'text/csv' : '');

/** Dosyayı önizleme penceresinde açar; gösterilemeyen türse (ya da pencere yoksa) doğrudan indirir. */
export function onizleVeIndir(blob: Blob, name: string) {
  const mime = turu(name);
  if (goster && canPreview(mime)) goster({ blob, name, mime });
  else downloadBlob(blob, name);
}

export function FilePreviewHost() {
  const [dosya, setDosya] = useState<Dosya | null>(null);
  useEffect(() => {
    goster = setDosya;
    return () => { goster = null; };
  }, []);
  if (!dosya) return null;
  return (
    <DocumentViewer key={dosya.name + dosya.blob.size} name={dosya.name} mime={dosya.mime} load={() => dosya.blob.arrayBuffer()}
      onClose={() => setDosya(null)} download={{ onClick: () => downloadBlob(dosya.blob, dosya.name) }} />
  );
}
