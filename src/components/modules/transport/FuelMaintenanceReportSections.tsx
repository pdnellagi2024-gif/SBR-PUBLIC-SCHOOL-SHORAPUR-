import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Fuel,
  Plus,
  Printer,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile, triggerNativePrint } from '../../../lib/api';
import type { SchoolClass } from '../../../types/school';
import {
  ACADEMIC_YEARS,
  formatRupees,
  FUEL_TYPES,
  todayIsoDate,
  type MaintenanceAlert,
  type TransportBus,
  type TransportFuelLog,
  type TransportMaintenanceRecord,
  type TransportRoute,
} from './types';

interface FuelSectionProps {
  buses: TransportBus[];
  onChanged: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export function FuelManagementSection({ buses, onChanged, onFeedback }: FuelSectionProps) {
  const [logs, setLogs] = useState<TransportFuelLog[]>([]);
  const [summary, setSummary] = useState({ entryCount: 0, totalLitres: 0, totalAmount: 0 });
  const [busWise, setBusWise] = useState<
    Array<{ bus_id: number; bus_number: string; entries: number; litres: number; total_amount: number }>
  >([]);
  const [loading, setLoading] = useState(true);

  const [filterBusId, setFilterBusId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TransportFuelLog | null>(null);
  const [form, setForm] = useState({
    bus_id: '',
    filling_date: todayIsoDate(),
    fuel_type: 'Diesel' as 'Diesel' | 'Petrol' | 'CNG' | 'Electric',
    quantity_litres: '',
    rate_per_litre: '',
    odometer_km: '',
    fuel_station: '',
    remarks: '',
  });
  const [saving, setSaving] = useState(false);

  const loadFuel = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filterBusId) qs.set('bus_id', filterBusId);
      if (fromDate) qs.set('from_date', fromDate);
      if (toDate) qs.set('to_date', toDate);
      const res = await apiRequest<{
        logs: TransportFuelLog[];
        summary: { entryCount: number; totalLitres: number; totalAmount: number };
        busWise: Array<{
          bus_id: number;
          bus_number: string;
          entries: number;
          litres: number;
          total_amount: number;
        }>;
      }>(`/api/transport/fuel?${qs.toString()}`);
      setLogs(res.logs || []);
      setSummary(res.summary || { entryCount: 0, totalLitres: 0, totalAmount: 0 });
      setBusWise(res.busWise || []);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to load fuel logs.');
    } finally {
      setLoading(false);
    }
  }, [filterBusId, fromDate, toDate, onFeedback]);

  useEffect(() => {
    void loadFuel();
  }, [loadFuel]);

  const computedTotal =
    Math.round(Number(form.quantity_litres || 0) * Number(form.rate_per_litre || 0) * 100) / 100;

  const openAdd = () => {
    setEditing(null);
    setForm({
      bus_id: buses[0]?.id ? String(buses[0].id) : '',
      filling_date: todayIsoDate(),
      fuel_type: 'Diesel',
      quantity_litres: '',
      rate_per_litre: '',
      odometer_km: '',
      fuel_station: '',
      remarks: '',
    });
    setModalOpen(true);
  };

  const openEdit = (log: TransportFuelLog) => {
    setEditing(log);
    setForm({
      bus_id: String(log.bus_id),
      filling_date: log.filling_date,
      fuel_type: log.fuel_type,
      quantity_litres: String(log.quantity_litres),
      rate_per_litre: String(log.rate_per_litre),
      odometer_km: String(log.odometer_km || ''),
      fuel_station: log.fuel_station || '',
      remarks: log.remarks || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.bus_id) {
      onFeedback('error', 'Please select a bus first.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        bus_id: Number(form.bus_id),
        quantity_litres: Number(form.quantity_litres || 0),
        rate_per_litre: Number(form.rate_per_litre || 0),
        odometer_km: Number(form.odometer_km || 0),
      };
      if (editing) {
        await apiRequest(`/api/transport/fuel/${editing.id}`, { method: 'PUT', body: payload });
        onFeedback('success', 'Fuel entry updated.');
      } else {
        await apiRequest('/api/transport/fuel', { method: 'POST', body: payload });
        onFeedback('success', `Fuel entry saved (${formatRupees(computedTotal)}).`);
      }
      setModalOpen(false);
      await Promise.all([loadFuel(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to save fuel log.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/transport/fuel/${id}`, { method: 'DELETE' });
      onFeedback('success', 'Fuel entry deleted.');
      await Promise.all([loadFuel(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to delete fuel log.');
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 font-medium">Total Fuel Expense</p>
          <p className="text-xl font-bold text-blue-950 mt-1 tabular-nums">
            {formatRupees(summary.totalAmount)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 font-medium">Total Fuel Quantity</p>
          <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
            {summary.totalLitres.toFixed(2)} Litres
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500 font-medium">Fuel Fill Entries</p>
          <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{summary.entryCount}</p>
        </div>
      </div>

      {/* Filters + Add Button */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
          <select
            value={filterBusId}
            onChange={(e) => setFilterBusId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Buses</option>
            {buses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.bus_number} ({b.registration_number})
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From Date"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To Date"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <button
          type="button"
          onClick={openAdd}
          disabled={buses.length === 0}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Fuel Entry</span>
        </button>
      </div>

      {busWise.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {busWise.map((bw) => (
            <div
              key={bw.bus_id}
              className="bg-blue-50/70 border border-blue-200 rounded-lg px-3 py-2 text-xs"
            >
              <span className="font-bold text-blue-950">{bw.bus_number}</span>:{' '}
              <span className="font-semibold text-slate-800">{bw.litres.toFixed(1)} L</span> ·{' '}
              <strong className="text-blue-900">{formatRupees(bw.total_amount)}</strong>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Loading fuel records...
        </div>
      ) : logs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <Fuel className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">No fuel records found</p>
          <p className="text-xs text-slate-500 mt-1">
            {buses.length === 0
              ? 'Add a bus in Bus Management first, then record fuel fillings here.'
              : 'Click "Add Fuel Entry" to record fuel quantity, rate, odometer reading, and expenses.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <th className="p-3">Date & Bus</th>
                  <th className="p-3">Fuel Type</th>
                  <th className="p-3 text-right">Qty (L)</th>
                  <th className="p-3 text-right">Rate / L</th>
                  <th className="p-3 text-right">Total Amount</th>
                  <th className="p-3 text-right">Odometer</th>
                  <th className="p-3">Station & Remarks</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="p-3">
                      <p className="font-bold text-slate-900">{log.bus_number}</p>
                      <p className="text-slate-500">{log.filling_date}</p>
                    </td>
                    <td className="p-3 font-semibold text-slate-700">{log.fuel_type}</td>
                    <td className="p-3 text-right tabular-nums">{log.quantity_litres.toFixed(2)}</td>
                    <td className="p-3 text-right tabular-nums">{formatRupees(log.rate_per_litre)}</td>
                    <td className="p-3 text-right font-bold text-blue-950 tabular-nums">
                      {formatRupees(log.total_amount)}
                    </td>
                    <td className="p-3 text-right tabular-nums">
                      {log.odometer_km ? `${log.odometer_km.toLocaleString('en-IN')} km` : '—'}
                    </td>
                    <td className="p-3">
                      <p className="font-medium text-slate-800">{log.fuel_station || '—'}</p>
                      {log.remarks && <p className="text-slate-500">{log.remarks}</p>}
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(log)}
                          className="p-1.5 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(log.id)}
                          className="p-1.5 border border-rose-200 hover:bg-rose-50 text-rose-700 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Fuel Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Fuel Record' : 'Record Bus Fuel Filling'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bus Number <span className="text-rose-600">*</span>
                  </label>
                  <select
                    required
                    value={form.bus_id}
                    onChange={(e) => setForm({ ...form, bus_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">-- Select Bus --</option>
                    {buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bus_number} ({b.registration_number})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fuel Filling Date <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={form.filling_date}
                    onChange={(e) => setForm({ ...form, filling_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fuel Type</label>
                  <select
                    value={form.fuel_type}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        fuel_type: e.target.value as 'Diesel' | 'Petrol' | 'CNG' | 'Electric',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {FUEL_TYPES.map((ft) => (
                      <option key={ft} value={ft}>
                        {ft}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Odometer Reading (KM)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={form.odometer_km}
                    onChange={(e) => setForm({ ...form, odometer_km: e.target.value })}
                    placeholder="Current KM"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantity (Litres) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={0.01}
                    step="0.01"
                    value={form.quantity_litres}
                    onChange={(e) => setForm({ ...form, quantity_litres: e.target.value })}
                    placeholder="e.g., 45.5"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fuel Rate per Litre (₹) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={form.rate_per_litre}
                    onChange={(e) => setForm({ ...form, rate_per_litre: e.target.value })}
                    placeholder="e.g., 91.50"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-blue-900">Auto-Calculated Total Fuel Amount</span>
                <span className="text-base font-bold text-blue-950 tabular-nums">
                  {formatRupees(computedTotal)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fuel Station</label>
                <input
                  type="text"
                  value={form.fuel_station}
                  onChange={(e) => setForm({ ...form, fuel_station: e.target.value })}
                  placeholder="e.g., Indian Oil Petrol Pump, Shorapur"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                <input
                  type="text"
                  value={form.remarks}
                  onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                  placeholder="Bill number or driver note"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editing ? 'Update Fuel Log' : 'Save Fuel Log'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface MaintenanceSectionProps {
  buses: TransportBus[];
  onChanged: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

const SERVICE_TYPES = [
  'Regular Service',
  'Oil & Filter Change',
  'Brake Service',
  'Tyre Replacement',
  'Engine Repair',
  'Battery Replacement',
  'Electrical / Lights',
  'Body & Glass Repair',
  'FC / Fitness & Insurance Check',
  'Other Maintenance',
];

export function MaintenanceSection({ buses, onChanged, onFeedback }: MaintenanceSectionProps) {
  const [records, setRecords] = useState<TransportMaintenanceRecord[]>([]);
  const [alerts, setAlerts] = useState<MaintenanceAlert[]>([]);
  const [summary, setSummary] = useState({
    recordCount: 0,
    totalCost: 0,
    overdueCount: 0,
    upcomingCount: 0,
  });
  const [loading, setLoading] = useState(true);

  const [filterBusId, setFilterBusId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TransportMaintenanceRecord | null>(null);
  const [form, setForm] = useState({
    bus_id: '',
    service_date: todayIsoDate(),
    odometer_km: '',
    service_type: 'Regular Service',
    description: '',
    spare_parts: '',
    service_centre: '',
    service_cost: '',
    next_service_due_date: '',
    next_service_due_km: '',
    remarks: '',
  });
  const [saving, setSaving] = useState(false);

  const loadMaintenance = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filterBusId) qs.set('bus_id', filterBusId);
      if (fromDate) qs.set('from_date', fromDate);
      if (toDate) qs.set('to_date', toDate);
      const res = await apiRequest<{
        records: TransportMaintenanceRecord[];
        alerts: MaintenanceAlert[];
        summary: { recordCount: number; totalCost: number; overdueCount: number; upcomingCount: number };
      }>(`/api/transport/maintenance?${qs.toString()}`);
      setRecords(res.records || []);
      setAlerts(res.alerts || []);
      setSummary(res.summary || { recordCount: 0, totalCost: 0, overdueCount: 0, upcomingCount: 0 });
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to load maintenance history.');
    } finally {
      setLoading(false);
    }
  }, [filterBusId, fromDate, toDate, onFeedback]);

  useEffect(() => {
    void loadMaintenance();
  }, [loadMaintenance]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      bus_id: buses[0]?.id ? String(buses[0].id) : '',
      service_date: todayIsoDate(),
      odometer_km: '',
      service_type: 'Regular Service',
      description: '',
      spare_parts: '',
      service_centre: '',
      service_cost: '',
      next_service_due_date: '',
      next_service_due_km: '',
      remarks: '',
    });
    setModalOpen(true);
  };

  const openEdit = (rec: TransportMaintenanceRecord) => {
    setEditing(rec);
    setForm({
      bus_id: String(rec.bus_id),
      service_date: rec.service_date,
      odometer_km: String(rec.odometer_km || ''),
      service_type: rec.service_type || 'Regular Service',
      description: rec.description || '',
      spare_parts: rec.spare_parts || '',
      service_centre: rec.service_centre || '',
      service_cost: String(rec.service_cost || ''),
      next_service_due_date: rec.next_service_due_date || '',
      next_service_due_km: String(rec.next_service_due_km || ''),
      remarks: rec.remarks || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.bus_id) {
      onFeedback('error', 'Please select a bus.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        bus_id: Number(form.bus_id),
        odometer_km: Number(form.odometer_km || 0),
        service_cost: Number(form.service_cost || 0),
        next_service_due_km: Number(form.next_service_due_km || 0),
      };
      if (editing) {
        await apiRequest(`/api/transport/maintenance/${editing.id}`, {
          method: 'PUT',
          body: payload,
        });
        onFeedback('success', 'Maintenance record updated.');
      } else {
        await apiRequest('/api/transport/maintenance', { method: 'POST', body: payload });
        onFeedback('success', 'New maintenance & service record saved to history.');
      }
      setModalOpen(false);
      await Promise.all([loadMaintenance(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to save maintenance record.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/transport/maintenance/${id}`, { method: 'DELETE' });
      onFeedback('success', 'Maintenance record deleted.');
      await Promise.all([loadMaintenance(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to delete record.');
    }
  };

  const selectedBusObj = buses.find((b) => String(b.id) === form.bus_id);

  return (
    <div className="space-y-4">
      {/* Overdue Alerts & Upcoming Service Reminders */}
      {alerts.length > 0 && (
        <div className="space-y-2">
          {alerts.map((al) => (
            <div
              key={al.maintenance_id}
              className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                al.severity === 'overdue'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {al.severity === 'overdue' ? (
                  <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                ) : (
                  <BellRing className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-bold">
                    {al.severity === 'overdue' ? 'OVERDUE SERVICE ALERT' : 'UPCOMING SERVICE REMINDER'} ·{' '}
                    {al.bus_number} ({al.registration_number})
                  </p>
                  <p className="mt-0.5">
                    {al.reason}
                    {al.next_service_due_date ? ` · Due Date: ${al.next_service_due_date}` : ''}
                    {al.next_service_due_km > 0
                      ? ` · Due KM: ${al.next_service_due_km.toLocaleString('en-IN')} km (Current: ${al.current_odometer_km.toLocaleString('en-IN')} km)`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setForm({
                    bus_id: String(al.bus_id),
                    service_date: todayIsoDate(),
                    odometer_km: String(al.current_odometer_km || ''),
                    service_type: 'Regular Service',
                    description: '',
                    spare_parts: '',
                    service_centre: '',
                    service_cost: '',
                    next_service_due_date: '',
                    next_service_due_km: '',
                    remarks: '',
                  });
                  setModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-900 font-semibold hover:bg-slate-50 shrink-0 cursor-pointer"
              >
                Log Completed Service
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Maintenance Cost</p>
          <p className="text-xl font-bold text-blue-950 mt-1 tabular-nums">
            {formatRupees(summary.totalCost)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Service History Records</p>
          <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{summary.recordCount}</p>
        </div>
        <div className="bg-white border border-rose-200 rounded-xl p-4">
          <p className="text-xs text-rose-700 font-medium">Overdue Alerts</p>
          <p className="text-xl font-bold text-rose-800 mt-1 tabular-nums">{summary.overdueCount}</p>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <p className="text-xs text-amber-700 font-medium">Upcoming Reminders</p>
          <p className="text-xl font-bold text-amber-800 mt-1 tabular-nums">{summary.upcomingCount}</p>
        </div>
      </div>

      {/* Filters & Add Button */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
          <select
            value={filterBusId}
            onChange={(e) => setFilterBusId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Buses</option>
            {buses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.bus_number} ({b.registration_number})
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <button
          type="button"
          onClick={openAdd}
          disabled={buses.length === 0}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Maintenance Record</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Loading maintenance & service history...
        </div>
      ) : records.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <Wrench className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">No maintenance records logged yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Add bus service history, replaced spare parts, service costs, and next service due dates/KM.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {records.map((rec) => (
            <div
              key={rec.id}
              className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-blue-950 text-sm">{rec.bus_number}</span>
                    <span className="font-mono text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                      {rec.registration_number}
                    </span>
                    <span className="font-semibold bg-blue-50 text-blue-800 px-2 py-0.5 rounded">
                      {rec.service_type}
                    </span>
                    <span className="text-slate-500">Date: {rec.service_date}</span>
                  </div>
                  {rec.description && <p className="text-slate-700 mt-1">{rec.description}</p>}
                  {rec.spare_parts && (
                    <p className="text-slate-600 mt-0.5">
                      <strong>Spare Parts:</strong> {rec.spare_parts}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-bold text-slate-900 tabular-nums mr-1">
                    {formatRupees(rec.service_cost)}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEdit(rec)}
                    className="p-1.5 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(rec.id)}
                    className="p-1.5 border border-rose-200 hover:bg-rose-50 text-rose-700 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-slate-600">
                <div>
                  <span className="text-slate-400 block">Service Centre</span>
                  <strong className="text-slate-800">{rec.service_centre || '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Odometer KM</span>
                  <strong className="text-slate-800">
                    {rec.odometer_km ? `${rec.odometer_km.toLocaleString('en-IN')} km` : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Next Due Date</span>
                  <strong className="text-blue-900">{rec.next_service_due_date || '—'}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Next Due KM</span>
                  <strong className="text-blue-900">
                    {rec.next_service_due_km ? `${rec.next_service_due_km.toLocaleString('en-IN')} km` : '—'}
                  </strong>
                </div>
              </div>
              {rec.remarks && <p className="text-slate-500 italic">Remarks: {rec.remarks}</p>}
            </div>
          ))}
        </div>
      )}

      {/* Maintenance Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl sm:rounded-2xl rounded-t-2xl max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Maintenance Record' : 'Add Maintenance & Service Record'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bus Number <span className="text-rose-600">*</span>
                  </label>
                  <select
                    required
                    value={form.bus_id}
                    onChange={(e) => setForm({ ...form, bus_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">-- Select Bus --</option>
                    {buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bus_number} ({b.registration_number})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vehicle Registration Number
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={selectedBusObj?.registration_number || 'Select a bus'}
                    className="w-full px-3 py-2 text-sm border border-slate-200 bg-slate-50 rounded-lg font-mono text-slate-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Service Date <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={form.service_date}
                    onChange={(e) => setForm({ ...form, service_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Current Odometer Reading (KM)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={form.odometer_km}
                    onChange={(e) => setForm({ ...form, odometer_km: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Service Type</label>
                  <select
                    value={form.service_type}
                    onChange={(e) => setForm({ ...form, service_type: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {SERVICE_TYPES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Service Cost (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.service_cost}
                    onChange={(e) => setForm({ ...form, service_cost: e.target.value })}
                    placeholder="e.g., 4500"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Service Centre Name
                  </label>
                  <input
                    type="text"
                    value={form.service_centre}
                    onChange={(e) => setForm({ ...form, service_centre: e.target.value })}
                    placeholder="Authorized workshop / garage name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Maintenance Description
                  </label>
                  <textarea
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Work performed during this service..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Spare Parts Replaced
                  </label>
                  <input
                    type="text"
                    value={form.spare_parts}
                    onChange={(e) => setForm({ ...form, spare_parts: e.target.value })}
                    placeholder="e.g., Engine oil filter, front brake pads"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Next Service Due Date
                  </label>
                  <input
                    type="date"
                    value={form.next_service_due_date}
                    onChange={(e) => setForm({ ...form, next_service_due_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Next Service Due KM
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={form.next_service_due_km}
                    onChange={(e) => setForm({ ...form, next_service_due_km: e.target.value })}
                    placeholder="e.g., 55000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                  <input
                    type="text"
                    value={form.remarks}
                    onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                    placeholder="Invoice number or mechanic notes"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editing ? 'Update Record' : 'Save Service Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface ReportsSectionProps {
  buses: TransportBus[];
  routes: TransportRoute[];
  classes: SchoolClass[];
  academicYear: string;
  onAcademicYearChange: (year: string) => void;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

const REPORT_CATALOG = [
  { id: 'bus-wise-students', label: 'Bus-wise Student List' },
  { id: 'route-wise-students', label: 'Route-wise Student List' },
  { id: 'class-wise-students', label: 'Class-wise Transport Student List' },
  { id: 'parent-contacts', label: 'Parent Contact List' },
  { id: 'fee-collection', label: 'Transport Fee Collection Report' },
  { id: 'pending-fees', label: 'Pending Transport Fee Report' },
  { id: 'fuel-expenses', label: 'Bus-wise Fuel Expense Report' },
  { id: 'maintenance-expenses', label: 'Bus-wise Maintenance Expense Report' },
  { id: 'monthly-expenses', label: 'Total Monthly Transport Expenses' },
  { id: 'annual-expenses', label: 'Total Annual Transport Expenses' },
] as const;

interface ReportPayload {
  type: string;
  title: string;
  subtitle: string;
  summaryLine: string;
  filenameSlug: string;
  columns: Array<{ header: string; key: string; align?: 'left' | 'center' | 'right' }>;
  rows: Array<Record<string, string | number>>;
}

export function TransportReportsSection({
  buses,
  routes,
  classes,
  academicYear,
  onAcademicYearChange,
  onFeedback,
}: ReportsSectionProps) {
  const [selectedType, setSelectedType] = useState<string>('bus-wise-students');
  const [busId, setBusId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [classId, setClassId] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [report, setReport] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<'pdf' | 'excel' | null>(null);

  const buildQuery = useCallback(() => {
    const qs = new URLSearchParams({
      type: selectedType,
      academic_year: academicYear,
      year,
    });
    if (busId) qs.set('bus_id', busId);
    if (routeId) qs.set('route_id', routeId);
    if (classId) qs.set('class_id', classId);
    if (fromDate) qs.set('from_date', fromDate);
    if (toDate) qs.set('to_date', toDate);
    return qs.toString();
  }, [selectedType, academicYear, year, busId, routeId, classId, fromDate, toDate]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ report: ReportPayload }>(`/api/transport/reports/data?${buildQuery()}`)
      .then((res) => {
        if (active) setReport(res.report);
      })
      .catch((err) => {
        if (active) {
          onFeedback('error', err instanceof Error ? err.message : 'Unable to load report preview.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [buildQuery, onFeedback]);

  const handleDownload = async (format: 'pdf' | 'excel') => {
    setDownloading(format);
    try {
      const endpoint =
        format === 'pdf'
          ? `/api/reports/pdf/transport/report?${buildQuery()}`
          : `/api/reports/excel/transport/report?${buildQuery()}`;
      const ext = format === 'pdf' ? 'pdf' : 'xlsx';
      const slug = report?.filenameSlug || selectedType;
      await downloadAuthenticatedFile(endpoint, `SBR_${slug}.${ext}`);
      onFeedback('success', `Downloaded ${format.toUpperCase()} report successfully.`);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : `Unable to download ${format.toUpperCase()} report.`);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* 10 Report Selector Grid */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
        <p className="text-xs font-bold text-slate-700 uppercase tracking-wider">
          Select Transport Report (10 Official Reports)
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {REPORT_CATALOG.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedType(item.id)}
              className={`px-3 py-2.5 rounded-lg border text-left text-xs font-semibold transition-colors cursor-pointer ${
                selectedType === item.id
                  ? 'bg-blue-950 text-white border-blue-950'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Dynamic Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100">
          <select
            value={academicYear}
            onChange={(e) => onAcademicYearChange(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            {ACADEMIC_YEARS.map((y) => (
              <option key={y} value={y}>
                AY {y}
              </option>
            ))}
          </select>
          <select
            value={busId}
            onChange={(e) => setBusId(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Buses</option>
            {buses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.bus_number}
              </option>
            ))}
          </select>
          <select
            value={routeId}
            onChange={(e) => setRouteId(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Routes</option>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.route_number}
              </option>
            ))}
          </select>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}-{c.section}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={2020}
            max={2035}
            value={year}
            onChange={(e) => setYear(e.target.value)}
            placeholder="Calendar Year"
            aria-label="Expense Year"
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <div className="flex gap-1.5">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              title="From Date"
              className="w-1/2 px-2 py-2 text-[11px] border border-slate-300 rounded-lg"
            />
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              title="To Date"
              className="w-1/2 px-2 py-2 text-[11px] border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </div>

      {/* Report Preview & Export Bar */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-blue-950">{report?.title || 'Transport Report'}</h3>
            {report?.summaryLine && (
              <p className="text-xs font-semibold text-blue-800 mt-0.5">{report.summaryLine}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => triggerNativePrint(report?.title || 'SBR Transport Report')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => void handleDownload('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{downloading === 'pdf' ? 'Generating PDF...' : 'Download PDF'}</span>
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => void handleDownload('excel')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{downloading === 'excel' ? 'Exporting Excel...' : 'Download Excel'}</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Generating report preview...</div>
        ) : !report || report.rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            <Download className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            No records match the current filters for this report.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 uppercase text-[11px]">
                  {report.columns.map((col) => (
                    <th
                      key={col.key}
                      className={`p-3 ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                      }`}
                    >
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {report.columns.map((col) => (
                      <td
                        key={col.key}
                        className={`p-3 ${
                          col.align === 'right'
                            ? 'text-right tabular-nums'
                            : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                        }`}
                      >
                        {String(r[col.key] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
