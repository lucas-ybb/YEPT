import * as XLSX from 'xlsx';
import crypto from 'node:crypto';
import { db } from '../db';
import { createGuest, emailTaken, guestSchema, GuestInput } from './guests';

export const SUPPORTED_EXT = ['.xlsx', '.xls', '.csv', '.json'];
export const MAX_ROWS = 5000;

const norm = (s: string) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');

const ALIASES: Record<string, string[]> = {
  full_name: ['fullname', 'name', 'hoten', 'hovaten', 'ten', 'tenkhach', 'khachmoi', 'nhanvien', 'tennhanvien'],
  salutation: ['salutation', 'xungho', 'danhxung'],
  guest_role: ['guestrole', 'role', 'vaitro', 'chucvu', 'chucdanh', 'position'],
  organization: ['organization', 'organisation', 'company', 'tochuc', 'congty', 'donvi'],
  department: ['department', 'dept', 'phongban', 'phong', 'bophan', 'team'],
  email: ['email', 'mail', 'emailaddress', 'diachiemail'],
  phone: ['phone', 'tel', 'mobile', 'sdt', 'sodienthoai', 'dienthoai'],
  content: ['content', 'noidung', 'ghichu', 'note', 'notes', 'loinhan'],
  status: ['status', 'trangthai', 'trangthaixacnhan', 'xacnhan'],
  check_in: ['checkin', 'trangthaicheckin'],
};
const FIELD_BY_ALIAS = new Map<string, string>();
for (const [field, list] of Object.entries(ALIASES)) for (const a of list) FIELD_BY_ALIAS.set(a, field);

const STATUS_MAP: Record<string, string> = {
  pending: 'PENDING', choxacnhan: 'PENDING', chophanhoi: 'PENDING', '0': 'PENDING', '': 'PENDING',
  accepted: 'ACCEPTED', accept: 'ACCEPTED', dongy: 'ACCEPTED', damxacnhan: 'ACCEPTED', thamdu: 'ACCEPTED', '1': 'ACCEPTED',
  reject: 'REJECT', rejected: 'REJECT', tuchoi: 'REJECT', khongthamdu: 'REJECT', '2': 'REJECT',
};
const CHECKIN_MAP: Record<string, string> = {
  checkedin: 'CHECKED_IN', checkin: 'CHECKED_IN', dacheckin: 'CHECKED_IN', yes: 'CHECKED_IN', true: 'CHECKED_IN', '2': 'CHECKED_IN',
  notcheckedin: 'NOT_CHECKED_IN', notcheckin: 'NOT_CHECKED_IN', chuacheckin: 'NOT_CHECKED_IN', no: 'NOT_CHECKED_IN', false: 'NOT_CHECKED_IN', '1': 'NOT_CHECKED_IN', '': 'NOT_CHECKED_IN',
};

const MSG: Record<string, string> = { full_name_required: 'Thiếu họ tên', email_invalid: 'Email không hợp lệ' };

export interface RawRow { [field: string]: string }
export interface PreviewRow {
  row: number;
  data: RawRow;
  state: 'ok' | 'error' | 'duplicate';
  errors: string[];
  warnings: string[];
}

export function extOf(name: string) {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i).toLowerCase();
}

function cell(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v).trim();
}

/** Parse file buffer -> mảng object theo field chuẩn (đã map header). */
export function parseFile(buf: Buffer, filename: string): { rows: RawRow[]; unknownColumns: string[] } {
  const ext = extOf(filename);
  let table: unknown[][];
  if (ext === '.json') {
    const json = JSON.parse(buf.toString('utf8').replace(/^﻿/, ''));
    const arr: unknown[] = Array.isArray(json) ? json : Array.isArray(json?.guests) ? json.guests : Array.isArray(json?.data) ? json.data : [];
    if (!arr.length) throw new Error('JSON phải là mảng đối tượng (hoặc {"guests":[...]}).');
    const keys = Array.from(new Set(arr.flatMap((o) => (o && typeof o === 'object' ? Object.keys(o as object) : []))));
    table = [keys, ...arr.map((o) => keys.map((k) => (o as Record<string, unknown>)?.[k]))];
  } else {
    const wb = ext === '.csv'
      ? XLSX.read(buf.toString('utf8').replace(/^﻿/, ''), { type: 'string', raw: true })
      : XLSX.read(buf, { type: 'buffer', cellDates: true });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) throw new Error('File không có sheet nào.');
    table = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: false, raw: ext === '.csv' });
  }
  if (table.length < 2) throw new Error('File không có dòng dữ liệu nào (cần dòng tiêu đề + ít nhất 1 dòng).');

  // dòng tiêu đề = dòng đầu có nhận diện được cột full_name
  let headerIdx = table.findIndex((r) => r.some((c) => FIELD_BY_ALIAS.get(norm(cell(c))) === 'full_name'));
  if (headerIdx < 0) throw new Error('Không tìm thấy cột tên (vd: "Họ tên", "Full name", "Name").');
  const headers = table[headerIdx].map((h) => cell(h));
  const fields = headers.map((h) => FIELD_BY_ALIAS.get(norm(h)) ?? null);
  const unknownColumns = headers.filter((h, i) => h && !fields[i]);
  const rows: RawRow[] = [];
  const dataRows = table.slice(headerIdx + 1);
  if (dataRows.length > MAX_ROWS) throw new Error(`Tối đa ${MAX_ROWS} dòng mỗi lần import.`);
  dataRows.forEach((r, i) => {
    const obj: RawRow = { __row: String(headerIdx + 2 + i) };
    let any = false;
    fields.forEach((f, ci) => {
      if (!f) return;
      const v = cell(r[ci]);
      if (v) any = true;
      if (v || !(f in obj)) obj[f] = v;
    });
    if (any) rows.push(obj);
  });
  if (!rows.length) throw new Error('Không có dòng dữ liệu hợp lệ.');
  return { rows, unknownColumns };
}

export function validateRows(rows: RawRow[]): { preview: PreviewRow[]; parsed: Map<number, GuestInput> } {
  const seen = new Map<string, number>();
  const preview: PreviewRow[] = [];
  const parsed = new Map<number, GuestInput>();
  rows.forEach((raw, idx) => {
    const rowNo = Number(raw.__row) || idx + 2;
    const errors: string[] = [];
    const warnings: string[] = [];
    const { __row, ...data } = raw;
    const status = STATUS_MAP[norm(data.status ?? '')];
    const check = CHECKIN_MAP[norm(data.check_in ?? '')];
    if (data.status && !status) warnings.push(`Trạng thái "${data.status}" không nhận diện → dùng Pending`);
    if (data.check_in && !check) warnings.push(`Check-in "${data.check_in}" không nhận diện → dùng Chưa check-in`);
    const res = guestSchema.safeParse({ ...data, status: status ?? 'PENDING', check_in: check ?? 'NOT_CHECKED_IN' });
    let state: PreviewRow['state'] = 'ok';
    if (!res.success) {
      for (const i of res.error.issues) errors.push(MSG[i.message] ?? `${i.path[0]}: ${i.message}`);
      state = 'error';
    } else {
      const g = res.data;
      if (g.email) {
        if (seen.has(g.email)) { errors.push(`Email trùng với dòng ${seen.get(g.email)} trong file`); state = 'duplicate'; }
        else if (emailTaken(g.email)) { errors.push('Email đã tồn tại trong hệ thống'); state = 'duplicate'; }
        else seen.set(g.email, rowNo);
      } else warnings.push('Không có email → không thể gửi thư mời');
      if (!g.salutation) g.salutation = 'Anh/Chị';
      if (state === 'ok') parsed.set(idx, g);
    }
    preview.push({ row: rowNo, data, state, errors, warnings });
  });
  return { preview, parsed };
}

export function commit(rows: RawRow[]) {
  const { preview, parsed } = validateRows(rows);
  const batchId = 'imp_' + crypto.randomBytes(4).toString('hex');
  const createdIds: number[] = [];
  db.transaction(() => {
    for (const [, input] of parsed) createdIds.push(createGuest(input, batchId).id);
  })();
  return {
    batch: batchId,
    created: createdIds.length,
    skipped: preview.filter((p) => p.state !== 'ok').length,
    createdIds,
    failures: preview.filter((p) => p.state !== 'ok').map((p) => ({ row: p.row, state: p.state, errors: p.errors, name: p.data.full_name ?? '' })),
  };
}

export function templateBuffer(format: 'xlsx' | 'csv'): Buffer {
  const header = ['Họ tên', 'Xưng hô', 'Vai trò', 'Tổ chức', 'Phòng ban', 'Email', 'SĐT', 'Nội dung'];
  const rows = [
    ['Nguyễn Văn A', 'Anh', 'Trưởng phòng', 'Hachitech', 'Kỹ thuật', 'a@example.com', '0901234567', ''],
    ['Trần Thị B', 'Chị', 'Nhân viên', 'Hachitech', 'Kinh doanh', 'b@example.com', '0912345678', 'Ăn chay'],
  ];
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = header.map(() => ({ wch: 20 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Khach moi');
  if (format === 'csv') return Buffer.from('﻿' + XLSX.utils.sheet_to_csv(ws), 'utf8');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
