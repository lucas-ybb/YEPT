export const STATUSES = ['PENDING', 'ACCEPTED', 'REJECT'] as const;
export const CHECK_INS = ['NOT_CHECKED_IN', 'CHECKED_IN'] as const;
export const EMAIL_STATUSES = ['NOT_SENT', 'QUEUED', 'SENDING', 'SENT', 'FAILED'] as const;
export type Status = (typeof STATUSES)[number];
export type CheckIn = (typeof CHECK_INS)[number];
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export interface Guest {
  id: number;
  full_name: string;
  salutation: string;
  guest_role: string;
  organization: string;
  department: string;
  email: string | null;
  phone: string;
  content: string;
  status: Status;
  check_in: CheckIn;
  checked_in_at: string | null;
  invite_code: string;
  slug: string;
  viewed_at: string | null;
  email_status: EmailStatus;
  email_sent_at: string | null;
  email_error: string | null;
  email_attempts: number;
  email_next_at: number | null;
  import_batch: string | null;
  created_at: string;
  updated_at: string;
}
