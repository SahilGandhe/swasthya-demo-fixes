import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  Image as ImageIcon,
  KeyRound,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';

interface DynamicQrModalProps {
  patientId: string;
  onClose: () => void;
}

export const DynamicQrModal: React.FC<DynamicQrModalProps> = ({ patientId, onClose }) => {
  const { pushToast } = useAuthStore();
  const [qrData, setQrData] = useState<{
    health_id: string;
    patient_name: string;
    blood_group: string;
    emergency_contact_phone: string;
    qr_data_url: string;
    expires_at: string;
    security_note: string;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(300);
  const [loading, setLoading] = useState(true);
  const [smsSending, setSmsSending] = useState(false);
  const [smsNotice, setSmsNotice] = useState<string | null>(null);

  const loadQr = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<NonNullable<typeof qrData>>(`/api/patients/${patientId}/qr`);
      setQrData(data);
      const diff = Math.max(0, Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to generate QR.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQr();
  }, [patientId]);

  useEffect(() => {
    if (!qrData) return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [qrData]);

  const handleSendSmsId = async () => {
    setSmsSending(true);
    try {
      // Dedicated Health-ID message endpoint (NOT the consent OTP endpoint).
      const res = await apiFetch<{
        provider_mode: string;
        masked_destination: string;
        message_preview?: string;
        note: string;
      }>(`/api/patients/${patientId}/health-id/sms`, { method: 'POST' });
      setSmsNotice(res.message_preview ? `${res.note} Message: "${res.message_preview}"` : res.note);
      pushToast(
        res.provider_mode === 'demo_mode' ? 'info' : 'success',
        `Health ID SMS (${res.provider_mode === 'demo_mode' ? 'simulated demo' : 'sent'}) for ${res.masked_destination}`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to dispatch SMS.');
    } finally {
      setSmsSending(false);
    }
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 no-print">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Dynamic Health ID & QR</h2>
            <p className="text-xs text-slate-500 mt-0.5">Identity matching token · Never embeds raw medical records</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg" aria-label="Close QR dialog">
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading || !qrData ? (
          <div className="h-64 bg-slate-100 rounded-lg animate-pulse flex items-center justify-center text-xs text-slate-500">
            Generating short-lived signed QR…
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl p-5 bg-slate-50 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs text-slate-500">SWASTHYA Health Card</p>
                <p className="text-base font-semibold text-slate-900">{qrData.patient_name}</p>
              </div>
              <div className="text-end">
                <p className="text-[11px] text-slate-500">Blood Group</p>
                <p className="text-sm font-mono font-semibold text-slate-900">{qrData.blood_group}</p>
              </div>
            </div>

            <div className="flex flex-col items-center py-2 bg-white border border-slate-200 rounded-lg">
              <img src={qrData.qr_data_url} alt={`Health ID QR for ${qrData.health_id}`} className="w-48 h-48" />
              <p className="font-mono text-base font-semibold tracking-wider text-slate-900 mt-1 pb-2">
                {qrData.health_id}
              </p>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
              <span>
                Token expires in{' '}
                <strong className={secondsLeft < 60 ? 'text-amber-700' : 'text-teal-800'}>
                  {mins}:{String(secs).padStart(2, '0')}
                </strong>
              </span>
              <button
                onClick={loadQr}
                className="inline-flex items-center gap-1 text-teal-800 hover:underline font-medium no-print"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Token
              </button>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">{qrData.security_note}</p>
          </div>
        )}

        {smsNotice && (
          <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900">
            {smsNotice}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 no-print">
          <button
            onClick={() => window.print()}
            className="flex items-center justify-center gap-2 px-3 py-2.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="w-4 h-4" />
            Print Card
          </button>
          <button
            onClick={handleSendSmsId}
            disabled={smsSending}
            className="flex items-center justify-center gap-2 px-3 py-2.5 bg-teal-700 text-white rounded-lg text-xs font-medium hover:bg-teal-800 disabled:opacity-60"
          >
            <Smartphone className="w-4 h-4" />
            {smsSending ? 'Sending…' : 'SMS Health ID'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface LookupResult {
  patient: {
    patient_id: string;
    health_id: string;
    full_name: string;
    date_of_birth: string;
    gender: string;
    blood_group: string;
    has_smartphone: boolean;
    phone_masked: string;
  };
  verification_method: string;
  authorized: boolean;
  access_mode: string;
  allowed_categories: string[];
  message: string;
}

interface QrScannerPanelProps {
  onAuthorizedPatient: (patient: LookupResult['patient'], accessMode: string) => void;
}

export const QrScannerPanel: React.FC<QrScannerPanelProps> = ({ onAuthorizedPatient }) => {
  const { pushToast } = useAuthStore();
  const [healthIdInput, setHealthIdInput] = useState('SW-8K29-X7P4');
  const [scanning, setScanning] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const cameraBusyRef = useRef(false);
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [loading, setLoading] = useState(false);

  // Consent escalation states
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [consentTab, setConsentTab] = useState<'otp' | 'assisted' | 'break_glass'>('otp');
  const [assistedWitness, setAssistedWitness] = useState('');
  const [assistedDocType, setAssistedDocType] = useState('Aadhaar / Govt Photo ID');
  const [assistedLastFour, setAssistedLastFour] = useState('');

  // Camera settings state: device picker, torch, photo-upload fallback
  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [activeCameraId, setActiveCameraId] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [photoScanning, setPhotoScanning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileScannerRef = useRef<Html5Qrcode | null>(null);

  const describeCameraError = (err: unknown): string => {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      return 'Camera scanning needs a secure HTTPS page. Open the demo over HTTPS, or use manual Health ID lookup / photo scan.';
    }
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (name === 'NotAllowedError' || /permission|denied/i.test(msg)) {
      return 'Camera permission denied. Tap the lock/permission icon in the browser address bar, allow camera, then retry.';
    }
    if (/HTML Element.*not found/i.test(msg)) {
      return 'Camera reader could not load. Reload this page and retry.';
    }
    if (name === 'NotFoundError' || /no.*camera|requested device not found/i.test(msg)) {
      return 'No camera found on this device. Use manual Health ID lookup or scan from a photo instead.';
    }
    if (name === 'NotReadableError' || /in use|busy|could not start/i.test(msg)) {
      return 'Camera is busy in another app or tab. Close it there, then retry.';
    }
    if (name === 'OverconstrainedError') {
      return 'The selected camera is unavailable. Pick a different camera from the list.';
    }
    return `Camera could not start (${msg || 'unknown error'}). You can still use manual lookup or photo scan.`;
  };

  const runLookup = async (payload: { qr_payload?: string; health_id?: string }) => {
    setLoading(true);
    try {
      const res = await apiFetch<LookupResult>('/api/patients/lookup', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setLookup(res);
      if (res.authorized) {
        onAuthorizedPatient(res.patient, res.access_mode);
        pushToast('success', `Authorized access active for ${res.patient.full_name}`);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Patient lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  const startCameraScan = async (cameraIdOverride?: string) => {
    if (cameraBusyRef.current) return;
    cameraBusyRef.current = true;
    setCameraStarting(true);
    setCameraError(null);
    setScanning(true);
    setTorchOn(false);
    setTorchSupported(false);
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera API unavailable. Open this HTTPS link in Chrome or Safari, not an in-app browser.');
      }
      // Reader stays mounted even while idle, so React batching cannot race this constructor.
      const scanner = new Html5Qrcode('swasthya-qr-reader');
      scannerRef.current = scanner;
      const cameraId = cameraIdOverride ?? activeCameraId;
      await scanner.start(
        cameraId ? { deviceId: { exact: cameraId } } : { facingMode: 'environment' },
        { fps: 10, qrbox: (width, height) => {
          const size = Math.min(220, Math.floor(Math.min(width, height) * 0.75));
          return { width: size, height: size };
        } },
        async (decodedText) => {
          await stopCameraScan();
          await runLookup({ qr_payload: decodedText });
        },
        () => {}
      );
      // Populate the camera picker once permission is granted (labels need it).
      try {
        const cams = await Html5Qrcode.getCameras();
        setCameras(cams.map((c) => ({ id: c.id, label: c.label || 'Camera' })));
      } catch {
        // Picker stays hidden; scanning still works.
      }
      // Torch is only offered when the active track actually supports it.
      try {
        const caps = scanner.getRunningTrackCapabilities() as MediaTrackCapabilities & { torch?: boolean };
        setTorchSupported(Boolean(caps && 'torch' in caps));
      } catch {
        setTorchSupported(false);
      }
    } catch (err) {
      setScanning(false);
      try {
        scannerRef.current?.clear();
      } catch {
        // ignore
      }
      scannerRef.current = null;
      const detail = describeCameraError(err);
      setCameraError(detail);
      pushToast('error', detail);
    } finally {
      cameraBusyRef.current = false;
      setCameraStarting(false);
    }
  };

  const stopCameraScan = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // ignore stop errors
      }
      scannerRef.current = null;
    }
    setScanning(false);
    setTorchOn(false);
  };

  const toggleTorch = async () => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    const next = !torchOn;
    try {
      await scanner.applyVideoConstraints({ advanced: [{ torch: next } as unknown as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      pushToast('info', 'Torch is not supported on this camera/browser.');
    }
  };

  const handleCameraSelect = async (id: string) => {
    setActiveCameraId(id);
    if (scanning) {
      await stopCameraScan();
      await startCameraScan(id);
    }
  };

  // Photo fallback: decode a QR from an uploaded image (keypad-phone users can
  // also hold a printed card photo taken earlier, no live camera needed).
  const handlePhotoScan = async (file: File) => {
    setPhotoScanning(true);
    try {
      if (!fileScannerRef.current) {
        fileScannerRef.current = new Html5Qrcode('swasthya-qr-file-scan', false);
      }
      const decoded = await fileScannerRef.current.scanFile(file, false);
      await runLookup({ qr_payload: decoded });
    } catch {
      pushToast('error', 'No QR code found in that photo. Use a clear, well-lit, full image of the QR card.');
    } finally {
      setPhotoScanning(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    return () => {
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const handleSendOtp = async () => {
    if (!lookup) return;
    try {
      const res = await apiFetch<{ demo_otp_preview?: string; masked_destination: string; note: string }>(
        '/api/patients/otp/send',
        {
          method: 'POST',
          body: JSON.stringify({
            patient_id: lookup.patient.patient_id,
            channel: 'sms',
            purpose: 'Clinical Consultation Record Access',
          }),
        }
      );
      setOtpPreview(res.demo_otp_preview || null);
      pushToast('info', `Consent OTP dispatched to ${res.masked_destination}`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to send OTP.');
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookup) return;
    try {
      await apiFetch('/api/patients/otp/verify', {
        method: 'POST',
        body: JSON.stringify({
          patient_id: lookup.patient.patient_id,
          otp_code: otpCode,
          purpose: 'Clinical Consultation Record Access',
        }),
      });
      await runLookup({ health_id: lookup.patient.health_id });
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Invalid OTP.');
    }
  };

  const handleAssistedConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookup) return;
    try {
      await apiFetch(`/api/patients/${lookup.patient.patient_id}/assisted-consent`, {
        method: 'POST',
        body: JSON.stringify({
          witness_name: assistedWitness,
          id_document_type: assistedDocType,
          id_last_four: assistedLastFour,
          purpose: 'Assisted in-person hospital intake (no smartphone/phone)',
        }),
      });
      await runLookup({ health_id: lookup.patient.health_id });
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Assisted consent failed.');
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Patient Identification & Consent Gate</h2>
          <p className="text-xs text-slate-500">
            Scan dynamic Health ID QR or enter alphanumeric ID · Health ID matches identity only; access requires consent
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!scanning ? (
            <button
              type="button"
              onClick={() => startCameraScan()}
              className="inline-flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Camera className="w-4 h-4 text-teal-700" />
              Scan QR Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCameraScan}
              disabled={cameraStarting}
              className="inline-flex items-center gap-2 px-3 py-2 border border-red-200 bg-red-50 rounded-lg text-xs font-medium text-red-700"
            >
              {cameraStarting ? 'Opening camera…' : 'Stop Camera'}
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={photoScanning}
            className="inline-flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <ImageIcon className="w-4 h-4 text-teal-700" />
            {photoScanning ? 'Reading photo…' : 'Scan from photo'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handlePhotoScan(file);
            }}
          />
        </div>
      </div>

      {/* Hidden reader used only for photo-file QR decoding */}
      <div id="swasthya-qr-file-scan" style={{ display: 'none' }} />

      {cameraError && (
        <div role="alert" className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-900">
          <p>{cameraError}</p>
          <p className="mt-1 text-xs">Samsung/Android Chrome: site controls beside the address → Permissions → Camera → Allow. Also check Android Settings → Apps → Chrome → Permissions → Camera. Then retry. You can still use photo scan or Health ID.</p>
        </div>
      )}
      {/* Always mounted: setState does not synchronously create DOM nodes. */}
      <div hidden={!scanning} className="space-y-2">
          <div id="swasthya-qr-reader" className="max-w-xs mx-auto rounded-lg overflow-hidden border border-slate-200" />
          <div className="flex flex-wrap items-center justify-center gap-2">
            {cameras.length > 1 && (
              <select
                value={activeCameraId ?? ''}
                onChange={(e) => void handleCameraSelect(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-700 bg-white max-w-[220px]"
                aria-label="Choose camera"
              >
                {!activeCameraId && <option value="">Default (back) camera</option>}
                {cameras.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 border rounded-lg text-xs font-medium ${
                  torchOn
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {torchOn ? <FlashlightOff className="w-3.5 h-3.5" /> : <Flashlight className="w-3.5 h-3.5" />}
                {torchOn ? 'Torch off' : 'Torch on'}
              </button>
            )}
          </div>
        </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runLookup({ health_id: healthIdInput });
        }}
        className="flex flex-wrap gap-2"
      >
        <div className="relative flex-1 min-w-[220px]">
          <QrCode className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={healthIdInput}
            onChange={(e) => setHealthIdInput(e.target.value.toUpperCase())}
            placeholder="Enter Health ID (e.g. SW-8K29-X7P4 or SW-3P91-K2M8)"
            className="w-full ps-9 pe-3 py-2 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 disabled:opacity-60"
        >
          <Search className="w-4 h-4" />
          {loading ? 'Matching…' : 'Lookup Health ID'}
        </button>
        <button
          type="button"
          onClick={() => {
            setHealthIdInput('SW-3P91-K2M8');
            runLookup({ health_id: 'SW-3P91-K2M8' });
          }}
          className="px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          Try Keypad Patient (SW-3P91-K2M8)
        </button>
      </form>

      {lookup && (
        <div className="border-t border-slate-200 pt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {lookup.patient.full_name} · <span className="font-mono">{lookup.patient.health_id}</span>
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {lookup.patient.gender} · DOB {lookup.patient.date_of_birth} · Blood {lookup.patient.blood_group} · Phone {lookup.patient.phone_masked}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium">
              {lookup.authorized ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-800">
                  <CheckCircle2 className="w-4 h-4" />
                  Consent Verified ({lookup.access_mode.replace('_', ' ')})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-amber-800">
                  <AlertTriangle className="w-4 h-4" />
                  Verification Required Before Record Access
                </span>
              )}
            </div>
          </div>

          {!lookup.authorized && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
                <button
                  type="button"
                  onClick={() => setConsentTab('otp')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                    consentTab === 'otp' ? 'bg-white border border-slate-200 text-slate-900' : 'text-slate-600'
                  }`}
                >
                  SMS / Keypad OTP Verification
                </button>
                <button
                  type="button"
                  onClick={() => setConsentTab('assisted')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                    consentTab === 'assisted' ? 'bg-white border border-slate-200 text-slate-900' : 'text-slate-600'
                  }`}
                >
                  Assisted In-Person Consent (No Phone)
                </button>
                <button
                  type="button"
                  onClick={() => setConsentTab('break_glass')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                    consentTab === 'break_glass' ? 'bg-slate-100 border border-slate-200 text-slate-700' : 'text-slate-500'
                  }`}
                >
                  Emergency Access (Disabled)
                </button>
              </div>

              {consentTab === 'otp' && (
                <form onSubmit={handleVerifyOtp} className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSendOtp}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send 6-Digit Consent OTP
                    </button>
                    {otpPreview && (
                      <span className="text-xs font-mono text-teal-800 bg-teal-50 border border-teal-200 rounded px-2.5 py-1.5">
                        Demo OTP: <strong>{otpPreview}</strong>
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="Enter 6-digit OTP"
                      className="px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono w-44 bg-white"
                      required
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-medium hover:bg-teal-800"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Verify & Unlock Records
                    </button>
                  </div>
                </form>
              )}

              {consentTab === 'assisted' && (
                <form onSubmit={handleAssistedConsent} className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={assistedWitness}
                    onChange={(e) => setAssistedWitness(e.target.value)}
                    placeholder="Desk Staff / Guardian Witness Name"
                    className="px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
                    required
                  />
                  <input
                    type="text"
                    value={assistedDocType}
                    onChange={(e) => setAssistedDocType(e.target.value)}
                    placeholder="Physical ID Type"
                    className="px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
                    required
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={assistedLastFour}
                      onChange={(e) => setAssistedLastFour(e.target.value)}
                      placeholder="Last 4 digits"
                      className="px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white w-28 font-mono"
                      required
                    />
                    <button
                      type="submit"
                      className="flex-1 px-3 py-2 bg-teal-700 text-white rounded-lg text-xs font-medium hover:bg-teal-800"
                    >
                      Record Consent
                    </button>
                  </div>
                </form>
              )}

              {consentTab === 'break_glass' && (
                <div className="flex items-start gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" />
                  <p>
                    <strong>Emergency break-glass access is disabled in this deployment.</strong> Whether a
                    reason-only emergency override is clinically and legally appropriate is pending qualified
                    clinical and legal policy review. Until then, no access is granted without patient permission -
                    use OTP verification or assisted in-person consent above.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
