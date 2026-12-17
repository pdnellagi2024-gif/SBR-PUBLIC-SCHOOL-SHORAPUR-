export type UserRole = 'student' | 'teacher' | 'admin';

export interface AuthUser {
  id: number;
  code: string;
  name: string;
  role: UserRole;
  classId?: number;
  className?: string;
  rollNumber?: number;
  assignedClassIds?: number[];
  subjectSpecialization?: string;
  designation?: string;
  mustChangePassword?: boolean;
}

export interface SchoolClass {
  id: number;
  name: string;
  section: string;
  academic_year: string;
  class_teacher_id: number | null;
  class_teacher_name?: string | null;
  room_no: string;
  student_count?: number;
}

export interface StudentRecord {
  id: number;
  student_code: string;
  admission_number?: string;
  full_name: string;
  father_name?: string;
  mother_name?: string;
  roll_number: number;
  class_id: number;
  class_name?: string;
  section?: string;
  academic_year?: string;
  dob: string;
  gender: string;
  religion?: string;
  caste?: string;
  guardian_name: string;
  guardian_phone: string;
  student_mobile?: string;
  email?: string;
  address: string;
  blood_group: string;
  previous_school?: string;
  previous_class?: string;
  admission_date: string;
  photo_url?: string;
  additional_info?: string;
  status?: string;
  created_at: string;
}

export interface TeacherRecord {
  id: number;
  teacher_code: string;
  full_name: string;
  designation: string;
  department?: string;
  subject_specialization: string;
  qualification: string;
  email: string;
  phone: string;
  address?: string;
  date_of_joining?: string;
  assigned_class_ids: number[];
  photo_url?: string;
  status?: string;
  created_at: string;
}

export interface DesignationRecord {
  id: number;
  name: string;
  category: string;
  created_at: string;
}

export type AttendanceStatus = 'Present' | 'Absent' | 'Leave';
export type StaffAttendanceStatus = 'Present' | 'Absent' | 'Half Day' | 'Leave';

export interface AttendanceRecord {
  id: number;
  student_id: number;
  student_code?: string;
  student_name?: string;
  roll_number?: number;
  class_id: number;
  class_name?: string;
  date: string;
  status: AttendanceStatus;
  remarks: string;
  marked_by_role: string;
  updated_at: string;
}

export interface StudentAttendanceSummary {
  student_id: number;
  student_code: string;
  full_name: string;
  roll_number: number;
  present_days: number;
  absent_days: number;
  leave_days: number;
  total_days: number;
  percentage: number;
}

export interface TeacherAttendanceEntry {
  teacher_id: number;
  teacher_code: string;
  full_name: string;
  designation: string;
  subject_specialization: string;
  phone: string;
  status: StaffAttendanceStatus;
  remarks: string;
  marked?: boolean;
}

export interface TeacherAttendanceSummary {
  teacher_id: number;
  teacher_code: string;
  full_name: string;
  designation: string;
  subject_specialization: string;
  total_days: number;
  present_days: number;
  half_days: number;
  absent_days: number;
  leave_days: number;
  percentage: number;
}

export interface TeacherAttendanceRecord {
  id: number;
  teacher_id: number;
  teacher_code: string;
  full_name: string;
  designation: string;
  date: string;
  status: StaffAttendanceStatus;
  remarks: string;
}

export type EmploymentStatus = 'Active' | 'On Leave' | 'Inactive' | 'Resigned';

export interface NonTeachingStaffRecord {
  id: number;
  staff_code: string;
  full_name: string;
  designation: string;
  department?: string;
  gender: string;
  dob: string;
  contact_number: string;
  email?: string;
  address: string;
  date_of_joining: string;
  photo_url: string;
  employment_status: EmploymentStatus;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface NonTeachingAttendanceEntry {
  staff_id: number;
  staff_code: string;
  full_name: string;
  designation: string;
  contact_number: string;
  employment_status: EmploymentStatus;
  status: StaffAttendanceStatus;
  remarks: string;
  marked?: boolean;
}

export interface NonTeachingAttendanceSummary {
  staff_id: number;
  staff_code: string;
  full_name: string;
  designation: string;
  total_days: number;
  present_days: number;
  half_days: number;
  absent_days: number;
  leave_days: number;
  percentage: number;
}

export type WorkStatus = 'Pending' | 'In Progress' | 'Completed';

export interface WorkAssignmentRecord {
  id: number;
  staff_id: number;
  staff_code: string;
  staff_name: string;
  staff_designation: string;
  work_assigned: string;
  date_assigned: string;
  deadline: string;
  assigned_by: string;
  work_status: WorkStatus;
  remarks: string;
  created_at: string;
  updated_at: string;
}

export interface HomeworkRecord {
  id: number;
  class_id: number;
  class_name?: string;
  subject: string;
  title: string;
  description: string;
  assigned_date: string;
  due_date: string;
  attachment_filename: string | null;
  attachment_original_name: string | null;
  teacher_id: number | null;
  teacher_name: string;
  created_at: string;
}

export type NotificationCategory =
  | 'School Announcement'
  | 'Examination'
  | 'Holiday'
  | 'Meeting'
  | 'Admission'
  | 'Important Info';

export interface NotificationRecord {
  id: number;
  title: string;
  message: string;
  category: NotificationCategory;
  target_audience: 'All' | 'Students' | 'Teachers' | 'Class';
  class_id: number | null;
  class_name?: string | null;
  is_pinned: number;
  published_by_name: string;
  published_by_role: string;
  created_at: string;
}

export type DayOfWeek =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday';

export interface TimetableSlot {
  id: number;
  class_id: number;
  class_name?: string;
  day_of_week: DayOfWeek;
  period_number: number;
  start_time: string;
  end_time: string;
  subject: string;
  teacher_name: string;
  is_break: number;
}

export interface ExaminationRecord {
  id: number;
  exam_name: string;
  class_id: number;
  class_name?: string;
  subject: string;
  exam_date: string;
  start_time: string;
  end_time: string;
  max_marks: number;
  room_no: string;
  instructions: string;
  created_at: string;
}

export interface SubjectMark {
  subject: string;
  maxMarks: number;
  obtainedMarks: number;
}

export interface ResultRecord {
  id: number;
  student_id: number;
  student_code?: string;
  admission_number?: string;
  student_name?: string;
  father_name?: string;
  dob?: string;
  photo_url?: string;
  roll_number?: number;
  class_id: number;
  class_name?: string;
  section?: string;
  exam_name: string;
  academic_year: string;
  subjects: SubjectMark[];
  total_max: number;
  total_obtained: number;
  percentage: number;
  grade: string;
  status: 'Pass' | 'Fail';
  remarks: string;
  published_by: string;
  updated_at: string;
}

export interface FullStudentProfile {
  student: StudentRecord;
  attendanceSummary: {
    total_days: number;
    present_days: number;
    absent_days: number;
    leave_days: number;
    percentage: number;
  };
  attendanceRecords: Array<{
    id: number;
    date: string;
    status: AttendanceStatus;
    remarks: string;
  }>;
  results: ResultRecord[];
}

export type MaterialSubject =
  | 'English Grammar'
  | 'Science'
  | 'Mathematics'
  | 'Social Science'
  | 'General Knowledge'
  | 'Kannada'
  | 'Hindi'
  | 'Computer Science';

export interface StudyMaterialRecord {
  id: number;
  class_id: number | null;
  class_name?: string | null;
  subject: MaterialSubject;
  title: string;
  description: string;
  file_filename: string;
  file_original_name: string;
  file_size: number;
  uploaded_by_name: string;
  uploaded_by_role: string;
  created_at: string;
}

export type GalleryCategory =
  | 'School Functions'
  | 'Annual Day'
  | 'Independence Day'
  | 'Republic Day'
  | 'Sports Activities'
  | 'Cultural Programmes'
  | 'Classroom Activities'
  | 'Educational Trips';

export interface GalleryItem {
  id: number;
  title: string;
  category: GalleryCategory;
  description: string;
  event_date: string;
  image_url: string;
  uploaded_by: string;
  created_at: string;
}

export interface SchoolInfo {
  id: number;
  school_name: string;
  full_name: string;
  motto?: string;
  location: string;
  established_year: string;
  affiliation: string;
  about: string;
  vision: string;
  mission: string;
  principal_name: string;
  principal_qualification: string;
  principal_message: string;
  facilities: string[];
  academic_activities: string[];
  achievements?: string[];
  poster_url?: string;
  logo_url?: string;
  phone: string;
  whatsapp?: string;
  email: string;
  website: string;
  address: string;
  office_hours: string;
  weekly_holiday?: string;
  updated_at: string;
}

export interface DashboardSummary {
  totalStudents: number;
  totalTeachers: number;
  totalNonTeachingStaff?: number;
  totalClasses: number;
  totalMaterials: number;
  totalGallery: number;
  upcomingExams: number;
  todayAttendanceRate: number | null;
}

export type StaffLeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface StaffDirectoryOption {
  staff_type: 'teaching' | 'non_teaching';
  staff_id: number;
  staff_code: string;
  staff_name: string;
  designation: string;
  department: string;
}

export interface StaffLeaveRecord {
  id: number;
  staff_type: 'teaching' | 'non_teaching';
  staff_id: number;
  staff_code: string;
  staff_name: string;
  designation: string;
  department: string;
  leave_type: string;
  from_date: string;
  to_date: string;
  total_days: number;
  reason: string;
  application_date: string;
  supporting_doc_filename: string;
  supporting_doc_original_name: string;
  status: StaffLeaveStatus;
  approved_by: string;
  approval_date: string;
  approval_remarks: string;
  created_at: string;
  updated_at: string;
}

export interface StaffLeaveAuditRecord {
  id: number;
  leave_id: number;
  action: string;
  actor_name: string;
  actor_role: string;
  previous_status: string;
  new_status: string;
  details: string;
  created_at: string;
}

export interface LeavePolicyRecord {
  id: number;
  leave_type: string;
  max_days_per_year: number | null;
  requires_document: number;
  notes: string;
  updated_by: string;
  updated_at: string;
}

export interface StaffLeaveDashboard {
  totalStaff: number;
  totalTeachers?: number;
  totalNonTeaching?: number;
  staffOnLeaveTodayCount: number;
  pendingApplications: number;
  approvedLeavesThisMonth: number;
  rejectedApplications: number;
  staffOnLeaveToday: StaffLeaveRecord[];
}

export type HallTicketExamType =
  | 'Unit Test'
  | 'First Terminal Examination'
  | 'Second Terminal Examination'
  | 'Mid-Term Examination'
  | 'Annual Examination'
  | 'Preparatory Examination'
  | 'Final Examination'
  | 'Other';

export interface HallTicketExam {
  id: number;
  exam_name: string;
  academic_year: string;
  exam_type: HallTicketExamType | string;
  class_id: number;
  class_name: string;
  section: string;
  start_date: string;
  end_date: string;
  issue_date: string;
  exam_center: string;
  instructions: string;
  timetable_version: number;
  created_by: string;
  created_at?: string;
  updated_at?: string;
  subject_count?: number;
  eligible_students?: number;
  generated_count?: number;
  pending_count?: number;
}

export interface HallTicketTimetableRow {
  id?: number;
  ht_exam_id?: number;
  subject_name: string;
  subject_code: string;
  exam_date: string;
  exam_day: string;
  start_time: string;
  end_time: string;
  max_marks: number;
  sort_order?: number;
}

export interface HallTicketCandidateStudent {
  id: number;
  student_code: string;
  admission_number: string;
  full_name: string;
  father_name: string;
  mother_name: string;
  roll_number: number;
  class_id: number;
  class_name: string;
  section: string;
  photo_url: string;
  status: string;
  hall_ticket_id: number | null;
  hall_ticket_number: string | null;
  roll_number_snapshot: number | null;
  timetable_version_snapshot: number | null;
  hall_ticket_status: string | null;
  generated_at: string | null;
  validation_errors: string[];
  validation_warnings: string[];
  is_eligible: boolean;
  needs_regeneration: boolean;
}

export interface HallTicketRecord {
  id: number;
  ht_exam_id: number;
  student_id: number;
  hall_ticket_number: string;
  roll_number_snapshot: number;
  timetable_version_snapshot: number;
  status: 'Generated' | 'Revoked';
  issue_date: string;
  generated_by: string;
  generated_at: string;
  updated_at: string;
  exam_name: string;
  academic_year: string;
  exam_type: string;
  class_id: number;
  start_date: string;
  end_date: string;
  exam_issue_date: string;
  exam_center: string;
  instructions: string;
  timetable_version: number;
  student_name: string;
  admission_number: string;
  student_code: string;
  father_name: string;
  mother_name: string;
  current_roll_number: number;
  photo_url: string;
  student_status: string;
  class_name: string;
  section: string;
  timetable: HallTicketTimetableRow[];
  needs_regeneration: boolean;
}

export interface HallTicketDashboardData {
  canManage: boolean;
  summary: {
    totalStudents: number;
    totalClasses: number;
    totalExams: number;
    totalGenerated: number;
    totalPending: number;
    latestExamName: string;
    latestExamDates: string;
  };
  classStatus: HallTicketExam[];
}

export interface WhatsAppRecipientItem {
  id: number;
  role: 'student' | 'teacher';
  code: string;
  name: string;
  label: string;
  mobile: string;
  masked_mobile: string;
  class_id?: number;
  class_name?: string;
}

export type WhatsAppDeliveryStatus = 'Prepared' | 'Opened in WhatsApp' | 'Confirmed Sent';

export interface WhatsAppLogRecord {
  id: number;
  title: string;
  template_key: string;
  message_content: string;
  recipient_group: string;
  class_id: number | null;
  class_name: string;
  recipient_count: number;
  recipients_json?: string;
  recipients?: Array<{
    name: string;
    code: string;
    role: string;
    mobile: string;
    masked_mobile?: string;
  }>;
  delivery_status: WhatsAppDeliveryStatus;
  delivery_note: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type FeePaymentStatus = 'Pending' | 'Partial' | 'Paid';

export interface FeeRecord {
  id: number;
  student_id: number;
  student_code?: string;
  student_name?: string;
  father_name?: string;
  class_id: number;
  class_name?: string;
  section?: string;
  academic_year: string;
  fee_title: string;
  total_amount: number;
  paid_amount: number;
  balance_amount?: number;
  due_date: string;
  payment_date: string;
  payment_mode: string;
  receipt_number: string;
  status: FeePaymentStatus;
  remarks: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface AdminAccountRecord {
  role: UserRole;
  id: number;
  code: string;
  full_name: string;
  subtitle: string;
  mobile: string;
  secondary_mobile?: string;
  email: string;
  status: string;
  must_change_password?: boolean;
}

export interface PasswordRecoveryRequest {
  id: number;
  role: UserRole;
  user_id: number;
  user_code: string;
  user_name?: string;
  contact_type: 'mobile' | 'email';
  contact_value: string;
  masked_contact?: string;
  status: 'Pending Admin' | 'Active' | 'Used' | 'Expired';
  attempts: number;
  expires_at: string;
  created_at: string;
  used_at: string;
}

export interface AdminAuditLogRecord {
  id: number;
  admin_code: string;
  admin_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

export type StarOfTheWeekStatus = 'Pending' | 'Approved' | 'Rejected' | 'Published';

export interface StarOfTheWeekSettings {
  submission_deadline: string; // HH:MM 24-hour format, default '15:15'
  submission_deadline_display: string; // e.g., '3:15 PM'
  is_submission_open: boolean;
  enforce_deadline: boolean;
  is_past_deadline_now: boolean;
  current_ist_time: string;
  updated_by: string;
  updated_at: string;
}

export interface StarOfTheWeekRecord {
  id: number;
  student_id: number;
  student_code: string;
  admission_number?: string;
  student_name: string;
  roll_number?: number;
  class_id: number;
  class_name: string;
  section: string;
  week_start: string;
  week_end: string;
  week_label: string;
  selected_month?: string;
  week_of_month?: string;
  academic_year?: string;
  criteria_classwork: string;
  criteria_test_scores: string;
  criteria_improvement: string;
  criteria_participation: string;
  achievements: string;
  appreciation_message: string;
  photo_url: string;
  photo_data_url?: string;
  status: StarOfTheWeekStatus;
  nominated_by_role: string;
  nominated_by_id: number;
  nominated_by_name: string;
  approved_by_name: string;
  published_at: string;
  notification_sent: number;
  created_at: string;
  updated_at: string;
}

export const STAR_MONTH_OPTIONS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export type StarMonthOption = (typeof STAR_MONTH_OPTIONS)[number];

export const STAR_WEEK_OPTIONS = [
  'First Week',
  'Second Week',
  'Third Week',
  'Fourth Week',
] as const;

export type StarWeekOfMonth = (typeof STAR_WEEK_OPTIONS)[number];

export type DigitalSignatureSlot = 'teacher' | 'coordinator' | 'headmaster';

export interface DigitalSignatureRecord {
  id: number;
  owner_role: 'teacher' | 'admin';
  owner_id: number;
  owner_code: string;
  owner_name: string;
  signature_slot: DigitalSignatureSlot;
  designation: string;
  file_url: string;
  firebase_storage_url: string;
  firebase_storage_path: string;
  signature_data_url: string;
  created_at: string;
  updated_at: string;
}



