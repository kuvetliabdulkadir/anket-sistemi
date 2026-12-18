// Çıktı akışı (tasarım 7.5.2): "Oluştur" → arka plan işi → "Hazırlanıyor, bitince bildirim alacaksınız" →
// iş bitince bildirim + "İndir" eylemli toast. Sayfadan çıkılsa da bildirimdeki bağlantı raporu ?cikti= ile açar.
// Tanıtımda dosya tarayıcıda üretilir: Excel buildWorkbook ile, PDF baskı görünümünden (tarayıcının yazdırma penceresi).
import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, reportsApi, type ExportFormat, type ExportJob, type ExportPart } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { onizleVeIndir } from '../../../lib/FilePreview';
import { gecerliGerekce } from '../../sensitive/accessStore';
import { useToast } from '../../../toast';
import { buildWorkbook } from './buildWorkbook';

export const printUrl = (job: Pick<ExportJob, 'surveyId' | 'waveId' | 'parts'> & { raw?: boolean }) => {
  const p = new URLSearchParams({ parcalar: job.parts.join(',') });
  if (job.raw) p.set('ham', '1'); // yorumlar maskesiz
  if (job.waveId) p.set('gonderim', job.waveId);
  return `/raporlar/${job.surveyId}/yazdir?${p}`;
};

export function useExport() {
  const { t } = useTranslation('panel');
  const toast = useToast();
  const qc = useQueryClient();
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);

  const download = useCallback(async (job: ExportJob) => {
    if (job.format === 'pdf') {
      window.open(printUrl(job), '_blank', 'noopener');
      return;
    }
    // Kişiler sayfası ya da ham metin: oluştururken alınan gerekçe (5 dk) gerekir
    const hassas = job.raw || job.parts.includes('respondents');
    const j = gecerliGerekce(job.surveyId);
    if (hassas && !j) {
      toast(t('reports.export.reasonExpired'));
      return;
    }
    try {
      onizleVeIndir(await buildWorkbook(job, t, j ?? undefined), job.fileName);
    } catch (e) {
      // "İndir"e geç basıldı, kod süresi (5 dk) doldu: genel hata yerine ne yapılacağını söyle
      toast(t(e instanceof ApiError && e.code === 'STEPUP_REQUIRED' ? 'reports.export.codeExpired' : 'reports.export.failed'));
    }
  }, [t, toast]);

  const start = useCallback(async (surveyId: string, format: ExportFormat, parts: ExportPart[], waveId: string | null, raw = false, justification?: string) => {
    const job = await reportsApi.createExport(surveyId, { format, parts, waveId, raw, justification });
    toast(t('reports.export.preparing'));
    if (timer.current) window.clearInterval(timer.current);
    timer.current = window.setInterval(async () => {
      try {
        const j = await reportsApi.getExport(job.id);
        if (j.status === 'running') return;
        window.clearInterval(timer.current!);
        timer.current = null;
        qc.invalidateQueries({ queryKey: ['notifications'] });
        if (j.status === 'ready') toast(t('reports.export.ready', { name: j.fileName }), { label: t('reports.export.download'), onClick: () => download(j) });
        else toast(t('reports.export.failed'));
      } catch {
        window.clearInterval(timer.current!);
        timer.current = null;
        toast(t('reports.export.failed'));
      }
    }, 1000);
  }, [download, qc, t, toast]);

  return { start, download };
}
