import React, { useState } from 'react';
import { X, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';

/** Manage one document: share via a QR session, or delete. */
export const DocumentManageModal: React.FC<{ docId: string; title: string; onClose: () => void; onDeleted: () => void }> = ({ docId, title, onClose, onDeleted }) => {
  const { pushToast } = useAuthStore();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const del = async () => {
    try { await apiFetch(`/api/records/${docId}`, { method: 'DELETE' }); pushToast('success', 'Document deleted.'); onDeleted(); }
    catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not delete.'); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Manage document">
      <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">{title}</h2>
            <p className="text-xs text-slate-500 mt-0.5">Share it or delete it.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 text-sm text-slate-700 space-y-3">
          <p>To share this document, create a QR session and select it. You choose the expiry and can revoke it at any time.</p>
          <Link to="/sharing" className="inline-block px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800">Go to QR sharing</Link>
        </div>
        <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-3">
          {!confirmDelete ? (
            <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 text-xs text-rose-700 hover:underline"><Trash2 className="w-3.5 h-3.5" />Delete document</button>
          ) : (
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <span className="text-slate-700">Delete this document?</span>
              <button onClick={del} className="px-2.5 py-1 bg-rose-700 text-white rounded">Delete</button>
              <button onClick={() => setConfirmDelete(false)} className="px-2.5 py-1 border border-slate-200 rounded">Keep</button>
            </div>
          )}
          <button onClick={onClose} className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs">Close</button>
        </div>
      </div>
    </div>
  );
};
