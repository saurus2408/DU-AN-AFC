export type UserRole = 'admin' | 'staff';

export type EventStatus = 'upcoming' | 'open' | 'sold_out' | 'closed' | 'ended' | 'archived';

export type ReconcileStatus = 'pending' | 'paid' | 'need_check' | 'cancelled';

export type TicketStatus = 'active' | 'locked' | 'cancelled';

export interface SystemSettings {
  id: number;
  site_name: string;
  site_subtitle: string;
  logo_url: string | null;
  default_banner_url: string | null;
  primary_color: string;
  secondary_color: string;
  contact_phone: string;
  contact_zalo: string;
  contact_facebook: string;
  contact_email: string;
  bank_name: string;
  bank_account_name: string;
  bank_account_number: string;
  bank_qr_url: string | null;
  auto_delete_proof_days: number;
  data_retention_days: number;
  google_sheet_id: string;
  google_sheets_enabled: boolean;
  updated_at: string;
}

export interface Profile {
  id: string;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface EventLocation {
  id: string;
  event_id: string;
  name: string;
  address: string;
  google_maps_url: string;
  image_url: string | null;
  note: string;
  ticket_price: number;
  total_tickets: number;
  remaining_tickets: number;
  max_tickets_per_order: number;
  is_open: boolean;
  created_at: string;
}

export interface AFCEvent {
  id: string;
  name: string;
  match_name: string;
  banner_url: string | null;
  event_date: string;
  event_time: string;
  announcement_title: string;
  announcement_content: string;
  contact_info: string;
  rules: string;
  reg_open_at: string | null;
  reg_close_at: string | null;
  status: EventStatus;
  ended_at: string | null;
  created_at: string;
  event_locations?: EventLocation[];
}

export interface StaffAssignment {
  id: string;
  staff_id: string;
  event_id: string;
  location_id: string | null;
}

export interface Customer {
  id: string;
  customer_code: string;
  full_name: string;
  phone_raw: string;
  phone_normalized: string;
  first_registered_at: string;
  last_registered_at: string;
  total_registered_events: number;
  total_attended_events: number;
  total_tickets_bought: number;
  total_registered_amount: number;
  total_reconciled_amount: number;
  notes: string;
  is_anonymized: boolean;
}

export interface Order {
  id: string;
  order_code: string;
  event_id: string;
  location_id: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  customer_note: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  transfer_content: string;
  proof_storage_path: string | null;
  proof_size_bytes: number;
  proof_deleted_at: string | null;
  keep_proof: boolean;
  reconcile_status: ReconcileStatus;
  reconcile_note: string;
  reconciled_at: string | null;
  qr_code_hash: string;
  lookup_token: string;
  checked_in_count: number;
  ticket_status: TicketStatus;
  last_checked_in_at: string | null;
  last_checked_in_by: string | null;
  created_at: string;
  events?: { name: string; match_name: string; event_date: string; event_time: string };
  event_locations?: { name: string; address: string };
}

export interface TicketLookupData {
  ok: boolean;
  message?: string;
  order_code: string;
  lookup_token: string;
  qr_code_hash: string;
  customer_name: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  checked_in_count: number;
  remaining_checkins: number;
  ticket_status: TicketStatus;
  reconcile_status: ReconcileStatus;
  created_at: string;
  event_name: string;
  match_name: string;
  banner_url: string | null;
  event_date: string;
  event_time: string;
  location_name: string;
  location_address: string;
  google_maps_url: string;
}

export interface CheckInLog {
  id: string;
  order_id: string;
  customer_id: string;
  event_id: string;
  location_id: string;
  staff_id: string | null;
  action: 'check_in' | 'admin_adjust';
  delta: number;
  reason: string;
  scanned_at: string;
  orders?: { order_code: string; customer_name: string };
  events?: { name: string };
  event_locations?: { name: string };
  profiles?: { full_name: string; username: string };
}

export interface StorageUsageStats {
  db_bytes: number;
  db_limit_bytes: number;
  storage_bytes: number;
  storage_limit_bytes: number;
  proofs_bytes: number;
  proofs_count: number;
}
