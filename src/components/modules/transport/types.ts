export interface TransportSummary {
  totalBuses: number;
  activeBuses: number;
  inactiveBuses: number;
  maintenanceBuses: number;
  totalCapacity: number;
  totalRoutes: number;
  activeRoutes: number;
  studentsUsingBus: number;
  totalTransportFee: number;
  totalFeeCollected: number;
  totalFeePending: number;
  monthlyFuelExpense: number;
  monthlyMaintenanceExpense: number;
  monthlyTotalExpense: number;
  annualFuelExpense: number;
  annualMaintenanceExpense: number;
  annualTotalExpense: number;
  overdueAlertsCount: number;
  upcomingAlertsCount: number;
}

export interface TransportBus {
  id: number;
  bus_number: string;
  registration_number: string;
  bus_name: string;
  route_name: string;
  driver_name: string;
  driver_mobile: string;
  conductor_name: string;
  conductor_mobile: string;
  seating_capacity: number;
  status: 'Active' | 'Inactive' | 'Under Maintenance';
  notes: string;
  assigned_students?: number;
  assigned_routes_count?: number;
  total_fuel_expense?: number;
  total_maintenance_expense?: number;
  latest_odometer_km?: number;
  created_at?: string;
  updated_at?: string;
}

export interface TransportRoute {
  id: number;
  route_number: string;
  route_name: string;
  starting_point: string;
  destination: string;
  stops: string[];
  stops_json?: string;
  distance_km: number;
  bus_id: number | null;
  bus_number?: string;
  bus_registration?: string;
  bus_name?: string;
  monthly_fee: number;
  annual_fee: number;
  status: 'Active' | 'Inactive';
  assigned_students?: number;
}

export interface StudentTransportRow {
  student_id: number;
  student_code: string;
  admission_number: string;
  student_name: string;
  roll_number: number;
  class_id: number;
  class_name: string;
  section: string;
  transport_record_id: number | null;
  bus_id: number | null;
  bus_number: string;
  bus_name: string;
  route_id: number | null;
  route_number: string;
  route_name: string;
  boarding_point: string;
  distance_km: number;
  parent_name: string;
  parent_mobile: string;
  alt_contact_number: string;
  monthly_fee: number;
  annual_fee: number;
  transport_status: 'Using Bus' | 'Not Using Bus';
  academic_year: string;
  remarks: string;
  total_transport_fee: number;
  total_paid: number;
  pending_amount: number;
  fee_status: 'Paid' | 'Partial' | 'Pending' | 'Unassigned';
}

export interface TransportFeeStudentRow {
  student_id: number;
  admission_number: string;
  student_name: string;
  class_id: number;
  class_name: string;
  section: string;
  bus_id: number | null;
  bus_number: string;
  route_id: number | null;
  route_number: string;
  route_name: string;
  boarding_point: string;
  parent_mobile: string;
  monthly_fee: number;
  academic_year: string;
  total_transport_fee: number;
  total_paid: number;
  pending_amount: number;
  fee_status: 'Paid' | 'Partial' | 'Pending' | 'Unassigned';
  payment_count: number;
  last_payment_date: string;
  notes: string;
}

export interface TransportFeePayment {
  id: number;
  receipt_no: string;
  student_id: number;
  admission_number: string;
  student_name: string;
  class_name: string;
  section: string;
  bus_id: number | null;
  bus_number: string;
  route_id: number | null;
  route_number: string;
  route_name: string;
  academic_year: string;
  amount_paid: number;
  payment_date: string;
  payment_mode: string;
  reference_no: string;
  remarks: string;
  collected_by: string;
  total_transport_fee: number;
  cumulative_paid: number;
  pending_amount: number;
  created_at: string;
}

export interface TransportFuelLog {
  id: number;
  bus_id: number;
  bus_number: string;
  registration_number: string;
  bus_name: string;
  filling_date: string;
  fuel_type: 'Diesel' | 'Petrol' | 'CNG' | 'Electric';
  quantity_litres: number;
  rate_per_litre: number;
  total_amount: number;
  odometer_km: number;
  fuel_station: string;
  remarks: string;
  recorded_by: string;
}

export interface TransportMaintenanceRecord {
  id: number;
  bus_id: number;
  bus_number: string;
  registration_number: string;
  bus_name: string;
  service_date: string;
  odometer_km: number;
  service_type: string;
  description: string;
  spare_parts: string;
  service_centre: string;
  service_cost: number;
  next_service_due_date: string;
  next_service_due_km: number;
  remarks: string;
  recorded_by: string;
}

export interface MaintenanceAlert {
  maintenance_id: number;
  bus_id: number;
  bus_number: string;
  registration_number: string;
  service_type: string;
  last_service_date: string;
  next_service_due_date: string;
  next_service_due_km: number;
  current_odometer_km: number;
  severity: 'overdue' | 'upcoming';
  reason: string;
  days_remaining: number | null;
  km_remaining: number | null;
}

export const ACADEMIC_YEARS = ['2026-2027', '2025-2026', '2027-2028'];
export const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Online', 'Card'] as const;
export const FUEL_TYPES = ['Diesel', 'Petrol', 'CNG', 'Electric'] as const;

export function formatRupees(value: number | null | undefined): string {
  const num = Number(value || 0);
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}
