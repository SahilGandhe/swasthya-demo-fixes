import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Eye, FileText, Search, Upload, Clock, X, CheckCircle2, Settings2, Pause, Play } from 'lucide-react';
import { ChunkedUpload, type UploadProgress } from '../lib/chunkedUpload';
import { DocumentManageModal } from '../components/DocumentManageModal';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { formatRegionalDate } from '../i18n';
import { useTranslation } from 'react-i18next';

interface VaultDocument {
  id: string;
  title: string;
  category: string;
  facility_name: string;
  document_date: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_hash: string;
  page_count: number;
  verification_status: string;
  raw_extracted_text: string;
  signed_preview_url: string;
  provider_issued?: number;
  scan_status?: string;
  created_at?: string;
}
const sourceLabel = (d: { provider_issued?: number; facility_name: string }) => (d.provider_issued ? `Added by ${d.facility_name}` : 'Uploaded by you');
const SourceChip: React.FC<{ d: VaultDocument }> = ({ d }) => (
  <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${d.provider_issued ? 'border-teal-200 bg-teal-50 text-teal-800' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>{sourceLabel(d)}</span>
);

const fmtBytes = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const CATNAME: Record<string, string> = { lab_report: 'Lab report', prescription: 'Prescription', discharge_summary: 'Discharge summary', radiology_dicom: 'Radiology', consultation_note: 'Consultation note' };

export const VaultPage: React.FC<{ presetCategory?: string; title?: string }> = ({ presetCategory, title: pageTitle }) => {
  const { i18n } = useTranslation();
  const { activePatientId, pushToast } = useAuthStore();
  const [searchParams] = useSearchParams();

  const [viewMode, setViewMode] = useState<'vault' | 'timeline'>('vault');
  const [allDocuments, setDocuments] = useState<VaultDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [storage, setStorage] = useState<{ used_bytes: number; quota_bytes: number; saved_bytes?: number; compressed_files?: number } | null>(null);
  useEffect(() => { apiFetch<{ used_bytes: number; quota_bytes: number; saved_bytes?: number; compressed_files?: number }>('/api/me/storage').then(setStorage).catch(() => {}); }, [allDocuments.length]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(presetCategory ?? 'all');
  const [source, setSource] = useState<'all' | 'you' | 'provider'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const documents = allDocuments.filter((d) => (source === 'all' || (source === 'you' ? !d.provider_issued : !!d.provider_issued)) && (!from || d.document_date >= from) && (!to || d.document_date <= to));
  const [previewDoc, setPreviewDoc] = useState<VaultDocument | null>(null);
  const [showUpload, setShowUpload] = useState(searchParams.get('upload') === '1');

  // Upload form
  const [title, setTitle] = useState('');
  const [uploadCat, setUploadCat] = useState(presetCategory ?? 'lab_report');
  const [facility, setFacility] = useState('');
  const [docDate, setDocDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [manageDoc, setManageDoc] = useState<VaultDocument | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const uploaderRef = React.useRef<ChunkedUpload | null>(null);

  const loadDocs = async () => {
    if (!activePatientId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ patient_id: activePatientId, category, search });
      const res = await apiFetch<{ documents: VaultDocument[] }>(`/api/records?${qs.toString()}`);
      setDocuments(res.documents);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to load vault.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, [activePatientId, category]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePatientId) return;
    setUploading(true);
    try {
      if (file) {
        // Real files go through the resumable chunked path (up to 2 GB); notes-only entries use the simple form post.
        const up = new ChunkedUpload(file, { patientId: activePatientId, title, category: uploadCat, facility: facility || undefined, documentDate: docDate }, setProgress);
        uploaderRef.current = up;
        await up.run();
        pushToast('success', 'Document checked, encrypted and stored in your vault.');
        setTitle(''); setNotes(''); setFile(null); setShowUpload(false); setProgress(null);
        await loadDocs();
        return;
      }
      const formData = new FormData();
      formData.append('patient_id', activePatientId);
      formData.append('title', title);
      formData.append('category', uploadCat);
      formData.append('facility_name', facility || 'Patient Direct Upload');
      formData.append('document_date', docDate);
      formData.append('notes', notes);
      if (file) formData.append('file', file);

      await apiFetch('/api/records/upload', {
        method: 'POST',
        body: formData,
        isFormData: true,
      });
      pushToast('success', 'Document securely hashed and stored in vault.');
      setTitle('');
      setNotes('');
      setFile(null);
      setShowUpload(false);
      await loadDocs();
    } catch (err) {
      if (!(err instanceof Error && err.message === 'Upload cancelled.')) pushToast('error', err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      uploaderRef.current = null;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{pageTitle ?? "Medical Record Vault & Timeline"}</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Encrypted at rest · Duplicate detection · Every access is logged
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              onClick={() => setViewMode('vault')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                viewMode === 'vault' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              List
            </button>
            <button
              onClick={() => setViewMode('timeline')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                viewMode === 'timeline' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Timeline
            </button>
          </div>
          <button
            onClick={() => setShowUpload((s) => !s)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800"
          >
            <Upload className="w-4 h-4" />
            Upload Document
          </button>
        </div>
      </div>

      {storage && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex justify-between text-xs text-slate-600"><span>Storage used</span><span>{fmtBytes(storage.used_bytes)} of {fmtBytes(storage.quota_bytes)}</span></div>
          <div className="mt-2 h-2 rounded-full bg-slate-100" role="progressbar" aria-valuenow={storage.used_bytes} aria-valuemax={storage.quota_bytes} aria-label="Storage used"><div className="h-2 rounded-full bg-[#087F8C]" style={{ width: `${Math.min(100, (storage.used_bytes / storage.quota_bytes) * 100)}%` }} /></div>
          {!!storage.saved_bytes && storage.saved_bytes > 0 && <p className="mt-2 text-xs text-slate-500">Files you have not opened for a while are compressed without losing anything. This saved {fmtBytes(storage.saved_bytes)} on {storage.compressed_files} file(s).</p>}
        </div>
      )}

      {showUpload && (
        <form onSubmit={handleUpload} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Upload a medical document</h2>
            <button type="button" onClick={() => setShowUpload(false)} className="text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Document Title (e.g. Lipid Profile Jan 2026)"
              className="md:col-span-2 px-3 py-2 border border-slate-200 rounded-lg text-xs"
              required
            />
            <select
              value={uploadCat}
              onChange={(e) => setUploadCat(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
            >
              <option value="lab_report">Lab Report</option>
              <option value="prescription">Prescription</option>
              <option value="discharge_summary">Discharge Summary</option>
              <option value="radiology_dicom">Radiology / DICOM</option>
              <option value="consultation_note">Consultation Note</option>
            </select>
            <input
              type="date"
              value={docDate}
              onChange={(e) => setDocDate(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-lg text-xs"
              required
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              value={facility}
              onChange={(e) => setFacility(e.target.value)}
              placeholder="Issuing clinic or lab name"
              className="px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.txt,.dcm"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50"
            />
          </div>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional clinical text or report summary notes (if uploading without PDF/text file)"
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
          />
          {progress && (
            <div className="space-y-2" aria-live="polite">
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-teal-600 transition-all" style={{ width: `${progress.totalBytes ? Math.min(100, (progress.sentBytes / progress.totalBytes) * 100) : 0}%` }} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>
                  {progress.phase === 'uploading' && `Uploading ${(progress.sentBytes / 1048576).toFixed(1)} of ${(progress.totalBytes / 1048576).toFixed(1)} MB`}
                  {progress.phase === 'paused' && 'Paused. Resume any time; finished parts are kept.'}
                  {progress.phase === 'preparing' && 'Preparing…'}
                  {progress.phase === 'processing' && `${progress.message || 'Processing'}…`}
                  {progress.phase === 'error' && (progress.message || 'Upload failed.')}
                </span>
                <span className="space-x-2">
                  {progress.phase === 'uploading' && <button type="button" onClick={() => uploaderRef.current?.pause()} className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded"><Pause className="w-3 h-3" />Pause</button>}
                  {progress.phase === 'paused' && <button type="button" onClick={() => uploaderRef.current?.resume()} className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded"><Play className="w-3 h-3" />Resume</button>}
                  {(progress.phase === 'uploading' || progress.phase === 'paused') && <button type="button" onClick={() => { uploaderRef.current?.cancel(); setProgress(null); }} className="px-2 py-1 border border-rose-200 text-rose-700 rounded">Cancel</button>}
                </span>
              </div>
            </div>
          )}
          <p className="text-[11px] text-slate-500">PDF, PNG, JPG, TXT or DICOM files, up to 2 GB. Files are checked, then stored encrypted. Large files upload in parts and can resume after a dropped connection.</p>
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={uploading}
              className="px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
            >
              {uploading ? 'Uploading…' : 'Save to Medical Vault'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadDocs();
          }}
          className="flex-1 min-w-[240px] flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search titles, clinics, or tests…"
              className="w-full ps-9 pe-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <button type="submit" className="px-3 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium">
            Search
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'All' },
            { id: 'lab_report', label: 'Lab Reports' },
            { id: 'prescription', label: 'Prescriptions' },
            { id: 'discharge_summary', label: 'Discharges' },
            { id: 'radiology_dicom', label: 'Radiology' },
            { id: 'consultation_note', label: 'Consultations' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setCategory(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                category === tab.id
                  ? 'bg-teal-50 border-teal-300 text-teal-900'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 text-xs">
        <div role="group" aria-label="Source" className="flex flex-wrap gap-1.5">
          {([['all', 'Any source'], ['you', 'Uploaded by you'], ['provider', 'Added by a hospital']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setSource(k)} aria-pressed={source === k} className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-medium border whitespace-nowrap ${source === k ? 'bg-teal-50 border-teal-300 text-teal-900' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{l}</button>
          ))}
        </div>
        <label className="text-slate-600">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ms-1 rounded-lg border border-slate-200 px-2 py-1" /></label>
        <label className="text-slate-600">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ms-1 rounded-lg border border-slate-200 px-2 py-1" /></label>
        {(source !== 'all' || from || to) && <button onClick={() => { setSource('all'); setFrom(''); setTo(''); }} className="font-semibold text-teal-800 underline">Clear</button>}
      </div>

      {loading ? (
        <div className="h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : documents.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <FileText className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-medium text-slate-700">No documents match your filter.</p>
          <p className="text-xs text-slate-500">Upload a medical report or switch to "All" categories.</p>
        </div>
      ) : viewMode === 'vault' ? (
        <>
        {/* Mobile: stacked cards keep every field and action on-screen (no horizontal scroll) */}
        <div className="md:hidden space-y-3">
          {documents.map((d) => (
            <div key={d.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 leading-snug">{d.title}</h3>
                <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">{formatRegionalDate(d.document_date, i18n.language)}</span>
              </div>
              <p className="text-xs text-slate-500 capitalize">{CATNAME[d.category] ?? d.category} · {d.facility_name}</p>
              <SourceChip d={d} />
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-800 font-medium capitalize">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {d.verification_status.replace('_', ' ')}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPreviewDoc(d)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded text-xs text-slate-700 hover:bg-slate-100"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    View
                  </button>
                  <button onClick={() => setManageDoc(d)} className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded text-xs text-slate-700 hover:bg-slate-100"><Settings2 className="w-3.5 h-3.5" />Manage</button>
                  <a
                    href={d.signed_preview_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded text-xs text-teal-800 hover:bg-teal-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Open
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-slate-50">
                <th className="py-3 px-4 text-start">Document Title</th>
                <th className="py-3 px-4 text-start">Category</th>
                <th className="py-3 px-4 text-start">Issuing Facility</th>
                <th className="py-3 px-4 text-start">Date</th>
                <th className="py-3 px-4 text-start">Provenance</th>
                <th className="py-3 px-4 text-end">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {documents.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-medium text-slate-900">{d.title}</td>
                  <td className="py-3 px-4 text-slate-600 capitalize">{CATNAME[d.category] ?? d.category}</td>
                  <td className="py-3 px-4 text-slate-600">{d.facility_name}</td>
                  <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                    {formatRegionalDate(d.document_date, i18n.language)}
                  </td>
                  <td className="py-3 px-4">
                    <span className="inline-flex items-center gap-1 text-emerald-800 font-medium capitalize">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {d.verification_status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-end whitespace-nowrap space-x-2">
                    <button
                      onClick={() => setPreviewDoc(d)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded text-slate-700 hover:bg-slate-100"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View
                    </button>
                    <button onClick={() => setManageDoc(d)} className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded text-slate-700 hover:bg-slate-100"><Settings2 className="w-3.5 h-3.5" />Manage</button>
                    <a
                      href={d.signed_preview_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded text-teal-800 hover:bg-teal-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Open Original
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          {Object.entries(documents.reduce<Record<string, VaultDocument[]>>((g, d) => { const k = d.document_date.slice(0, 7); (g[k] ||= []).push(d); return g; }, {})).map(([month, docs]) => (
            <section key={month} aria-label={month}>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">{new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h3>
              <ol className="space-y-4 border-s-2 border-teal-100 ps-4">
                {docs.map((d) => (
                  <li key={d.id} className="relative">
                    <span className="absolute -start-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-teal-600 ring-4 ring-white" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">{d.title}</p>
                        <p className="text-xs text-slate-500 capitalize">{d.document_date} · {CATNAME[d.category] ?? d.category} · {fmtBytes(d.file_size_bytes)}</p>
                      </div>
                      <button onClick={() => setPreviewDoc(d)} className="text-xs font-medium text-teal-800 hover:underline">Open original</button>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <SourceChip d={d} />
                      {d.scan_status && d.scan_status !== 'not_scanned' && <span className="inline-flex items-center gap-1 text-[11px] text-emerald-800"><CheckCircle2 className="w-3 h-3" /> File checked</span>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}

      {manageDoc && <DocumentManageModal docId={manageDoc.id} title={manageDoc.title} onClose={() => setManageDoc(null)} onDeleted={() => { setManageDoc(null); loadDocs(); }} />}

      {/* Original Report Viewer Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">{previewDoc.title}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {previewDoc.facility_name} · {previewDoc.document_date} · SHA-256: <span className="font-mono">{previewDoc.sha256_hash.slice(0, 12)}…</span>
                </p>
              </div>
              <button onClick={() => setPreviewDoc(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <pre className="flex-1 overflow-y-auto bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed">
              {previewDoc.raw_extracted_text}
            </pre>
            <div className="flex justify-end gap-2">
              <a
                href={previewDoc.signed_preview_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800"
              >
                <Download className="w-3.5 h-3.5" />
                Open Signed File URL
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
