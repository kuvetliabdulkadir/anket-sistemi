// Hassas rapor verisi (ham yorum, kişi/soru dökümü, hassas çıktı) açılmadan önce gerekçe soran pencere.
// Telefon açmadaki pencerenin (people/list/RevealReasonDialog) aynısı; fark: gerekçe bu rapor için
// 5 dakika geçerli, pencere içindeki her açılış o gerekçeyle ayrı kayda yazılır (K6).
import { useEffect, useState } from "react";
import { useTranslation } from "@anket/i18n";
import { Button, Field, Modal } from "@anket/ui";

/** En az bu kadar harf: "a" yazıp geçmek gerekçe sayılmaz. */
const EN_AZ = 3;

interface Props {
  open: boolean;
  onClose: () => void;
  onSubmit: (justification: string) => void;
}

export function AccessReasonDialog({ open, onClose, onSubmit }: Props) {
  const { t } = useTranslation("panel");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const eksik = reason.trim().length < EN_AZ;

  return (
    <Modal
      open={open}
      width={480}
      title={t("reports.access.title")}
      onClose={onClose}
      closeLabel={t("reports.access.close")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("reports.access.cancel")}
          </Button>
          <Button disabled={eksik} onClick={() => onSubmit(reason.trim())}>
            {t("reports.access.submit")}
          </Button>
        </>
      }
    >
      <div className="access-reason">
        <p className="authp__hint">{t("reports.access.text")}</p>
        <Field
          label={t("reports.access.label")}
          htmlFor="access-reason"
          hint={t("reports.access.hint")}
        >
          <input
            id="access-reason"
            className="ui-input"
            type="text"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !eksik) onSubmit(reason.trim());
            }}
          />
        </Field>
      </div>
    </Modal>
  );
}
