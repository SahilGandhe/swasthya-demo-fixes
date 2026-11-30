export interface Medication { id: string; drug_name: string; dose: string; frequency: string; status: string }
export interface Profile {
  patient_id: string; full_name: string; email: string | null; phone: string | null;
  health_id: string | null; health_id_issued_at: string;
  date_of_birth: string; gender: string; blood_group: string;
  emergency_contact_name: string; emergency_contact_phone: string;
  allergies: string[]; conditions: string[]; notes: string;
  medications: Medication[]; active_sharing_sessions: number; document_count: number;
}
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
