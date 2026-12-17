import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  Edit3,
  History,
  IndianRupee,
  Phone,
  Printer,
  Receipt,
  Search,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile, triggerNativePrint } from '../../../lib/api';
import type { SchoolClass } from '../../../types/school';
import {
  ACADEMIC_YEARS,
  formatRupees,
  PAYMENT_MODES,
  todayIsoDate,
  type StudentTransportRow,
  type TransportBus,
  type TransportFeePayment,
  type TransportFeeStudentRow,
  type TransportRoute,
} from './types';

interface StudentTransportSectionProps {
  buses: TransportBus[];
  routes: TransportRoute[];
  classes: SchoolClass[];
  academicYear: string;
  onChanged: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export function StudentTransportSection({
  buses,
  routes,
  classes,
  academicYear,
  onChanged,
  onFeedback,
}: StudentTransportSectionProps) {
  const [students, setStudents] = useState<StudentTransportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [busId, setBusId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Single student modal state
  const [editingStudent, setEditingStudent] = useState<StudentTransportRow | null>(null);
  const [form, setForm] = useState({
    bus_id: '',
    route_id: '',
    boarding_point: '',
    distance_km: '',
    parent_name: '',
    parent_mobile: '',
    alt_contact_number: '',
    monthly_fee: '',
    annual_fee: '',
    transport_status: 'Using Bus' as 'Using Bus' | 'Not Using Bus',
    remarks: '',
  });
  const [saving, setSaving] = useState(false);

  // Bulk assign modal state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState({
    bus_id: '',
    route_id: '',
    boarding_point: '',
    distance_km: '',
    monthly_fee: '',
    annual_fee: '',
  });
  const [bulkSaving, setBulkSaving] = useState(false);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ academic_year: academicYear });
      if (search.trim()) qs.set('search', search.trim());
      if (classId) qs.set('class_id', classId);
      if (busId) qs.set('bus_id', busId);
      if (routeId) qs.set('route_id', routeId);
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiRequest<{ students: StudentTransportRow[] }>(
        `/api/transport/students?${qs.toString()}`
      );
      setStudents(res.students || []);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to load student transport records.');
    } finally {
      setLoading(false);
    }
  }, [academicYear, search, classId, busId, routeId, statusFilter, onFeedback]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadStudents();
    }, 180);
    return () => clearTimeout(t);
  }, [loadStudents]);

  const selectedRouteForEdit = useMemo(
    () => routes.find((r) => String(r.id) === form.route_id) || null,
    [routes, form.route_id]
  );

  const selectedRouteForBulk = useMemo(
    () => routes.find((r) => String(r.id) === bulkForm.route_id) || null,
    [routes, bulkForm.route_id]
  );

  const openEditStudent = (st: StudentTransportRow) => {
    setEditingStudent(st);
    setForm({
      bus_id: st.bus_id ? String(st.bus_id) : '',
      route_id: st.route_id ? String(st.route_id) : '',
      boarding_point: st.boarding_point || '',
      distance_km: st.distance_km ? String(st.distance_km) : '',
      parent_name: st.parent_name || '',
      parent_mobile: st.parent_mobile || '',
      alt_contact_number: st.alt_contact_number || '',
      monthly_fee: st.monthly_fee ? String(st.monthly_fee) : '',
      annual_fee: st.annual_fee ? String(st.annual_fee) : '',
      transport_status: st.transport_status === 'Using Bus' ? 'Using Bus' : 'Using Bus',
      remarks: st.remarks || '',
    });
  };

  const handleRouteChangeInEdit = (newRouteId: string) => {
    const rt = routes.find((r) => String(r.id) === newRouteId);
    setForm((prev) => ({
      ...prev,
      route_id: newRouteId,
      bus_id: rt?.bus_id ? String(rt.bus_id) : prev.bus_id,
      distance_km: rt && rt.distance_km > 0 ? String(rt.distance_km) : prev.distance_km,
      monthly_fee: rt && rt.monthly_fee > 0 ? String(rt.monthly_fee) : prev.monthly_fee,
      annual_fee: rt && rt.annual_fee > 0 ? String(rt.annual_fee) : prev.annual_fee,
    }));
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    setSaving(true);
    try {
      await apiRequest(`/api/transport/students/${editingStudent.student_id}`, {
        method: 'PUT',
        body: {
          ...form,
          bus_id: form.bus_id ? Number(form.bus_id) : null,
          route_id: form.route_id ? Number(form.route_id) : null,
          distance_km: Number(form.distance_km || 0),
          monthly_fee: Number(form.monthly_fee || 0),
          annual_fee: Number(form.annual_fee || 0),
          academic_year: academicYear,
        },
      });
      onFeedback('success', `Saved transport details for ${editingStudent.student_name}.`);
      setEditingStudent(null);
      await Promise.all([loadStudents(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to save student transport details.');
    } finally {
      setSaving(false);
    }
  };

  const toggleSelect = (sid: number) => {
    setSelectedIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid]
    );
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setBulkSaving(true);
    try {
      const res = await apiRequest<{ assignedCount: number }>('/api/transport/students/bulk-assign', {
        method: 'POST',
        body: {
          student_ids: selectedIds,
          bus_id: bulkForm.bus_id ? Number(bulkForm.bus_id) : null,
          route_id: bulkForm.route_id ? Number(bulkForm.route_id) : null,
          boarding_point: bulkForm.boarding_point,
          distance_km: Number(bulkForm.distance_km || 0),
          monthly_fee: Number(bulkForm.monthly_fee || 0),
          annual_fee: Number(bulkForm.annual_fee || 0),
          academic_year: academicYear,
        },
      });
      onFeedback(
        'success',
        `Assigned ${res.assignedCount} student(s) to selected Bus & Route successfully.`
      );
      setBulkOpen(false);
      setSelectedIds([]);
      await Promise.all([loadStudents(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Bulk assignment failed.');
    } finally {
      setBulkSaving(false);
    }
  };

  const usingBusCount = students.filter((s) => s.transport_status === 'Using Bus').length;

  return (
    <div className="space-y-4">
      {/* Search & Filter Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative sm:col-span-2 lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student name, adm no, class, bus, route, parent..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} – {c.section}
              </option>
            ))}
          </select>
          <select
            value={busId}
            onChange={(e) => setBusId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Routes</option>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.route_number} – {r.route_name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(['', 'Using Bus', 'Not Using Bus'] as const).map((st) => (
              <button
                key={st || 'all'}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                  statusFilter === st
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {st || `All Students (${students.length})`}
                {st === 'Using Bus' ? ` (${usingBusCount})` : ''}
              </button>
            ))}
          </div>

          {selectedIds.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-blue-900">
                {selectedIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => setBulkOpen(true)}
                className="px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Assign / Transfer to Bus & Route
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Connected Student Transport List */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Loading existing student records...
        </div>
      ) : students.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">No matching students found</p>
          <p className="text-xs text-slate-500 mt-1">Try adjusting your search or filter criteria.</p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[11px]">
                  <th className="p-3 w-8">Sel</th>
                  <th className="p-3">Student & Class</th>
                  <th className="p-3">Bus & Route</th>
                  <th className="p-3">Boarding Stop</th>
                  <th className="p-3">Parent / Guardian</th>
                  <th className="p-3 text-right">Transport Fee</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((st) => {
                  const checked = selectedIds.includes(st.student_id);
                  return (
                    <tr key={st.student_id} className="hover:bg-blue-50/30">
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => toggleSelect(st.student_id)}
                          className="text-blue-700 cursor-pointer"
                          aria-label={`Select ${st.student_name}`}
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                      </td>
                      <td className="p-3">
                        <p className="font-bold text-slate-900 text-sm">{st.student_name}</p>
                        <p className="text-slate-500 font-mono">
                          {st.admission_number} · {st.class_name}-{st.section}
                        </p>
                      </td>
                      <td className="p-3">
                        {st.transport_status === 'Using Bus' ? (
                          <div>
                            <p className="font-bold text-blue-950">{st.bus_number || 'No Bus'}</p>
                            <p className="text-slate-600">
                              {st.route_number ? `${st.route_number} · ${st.route_name}` : 'No Route'}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="p-3">
                        {st.boarding_point ? (
                          <div>
                            <p className="font-semibold text-slate-800">{st.boarding_point}</p>
                            {st.distance_km > 0 && (
                              <p className="text-slate-500">{st.distance_km} km from school</p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="p-3">
                        <p className="font-semibold text-slate-800">{st.parent_name || '—'}</p>
                        <div className="flex flex-wrap gap-2 text-slate-600 mt-0.5">
                          {st.parent_mobile && (
                            <a
                              href={`tel:${st.parent_mobile}`}
                              className="inline-flex items-center gap-0.5 text-blue-700 hover:underline"
                            >
                              <Phone className="w-3 h-3" />
                              {st.parent_mobile}
                            </a>
                          )}
                          {st.alt_contact_number && (
                            <span className="text-slate-500">Alt: {st.alt_contact_number}</span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-right tabular-nums">
                        {st.transport_status === 'Using Bus' ? (
                          <div>
                            <p className="font-bold text-slate-900">{formatRupees(st.annual_fee)}/yr</p>
                            <p className="text-slate-500">{formatRupees(st.monthly_fee)}/mo</p>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded font-bold text-[11px] whitespace-nowrap ${
                            st.transport_status === 'Using Bus'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {st.transport_status}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEditStudent(st)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{st.transport_status === 'Using Bus' ? 'Edit / Transfer' : 'Assign Bus'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Single Student Transport Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl sm:rounded-2xl rounded-t-2xl max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">{editingStudent.student_name}</h3>
                <p className="text-xs text-slate-500">
                  Adm. No: {editingStudent.admission_number} · {editingStudent.class_name} – Section{' '}
                  {editingStudent.section}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Transport Status</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['Using Bus', 'Not Using Bus'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setForm({ ...form, transport_status: st })}
                        className={`py-2 px-3 rounded-lg border text-sm font-semibold cursor-pointer ${
                          form.transport_status === st
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-slate-50 text-slate-700 border-slate-300'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {form.transport_status === 'Using Bus' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Route Number</label>
                      <select
                        value={form.route_id}
                        onChange={(e) => handleRouteChangeInEdit(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">-- Select Route --</option>
                        {routes.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.route_number} – {r.route_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Bus Number</label>
                      <select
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
                        Boarding Point / Bus Stop
                      </label>
                      <input
                        type="text"
                        list="route-stops-list-edit"
                        value={form.boarding_point}
                        onChange={(e) => setForm({ ...form, boarding_point: e.target.value })}
                        placeholder="Select or enter stop name"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <datalist id="route-stops-list-edit">
                        {(selectedRouteForEdit?.stops || []).map((s, idx) => (
                          <option key={idx} value={s} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Distance from School (KM)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        value={form.distance_km}
                        onChange={(e) => setForm({ ...form, distance_km: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Monthly Transport Fee (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={form.monthly_fee}
                        onChange={(e) => setForm({ ...form, monthly_fee: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Annual Transport Fee (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={form.annual_fee}
                        onChange={(e) => setForm({ ...form, annual_fee: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent / Guardian Name
                  </label>
                  <input
                    type="text"
                    value={form.parent_name}
                    onChange={(e) => setForm({ ...form, parent_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent Mobile Number
                  </label>
                  <input
                    type="tel"
                    value={form.parent_mobile}
                    onChange={(e) => setForm({ ...form, parent_mobile: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Alternative Contact Number
                  </label>
                  <input
                    type="tel"
                    value={form.alt_contact_number}
                    onChange={(e) => setForm({ ...form, alt_contact_number: e.target.value })}
                    placeholder="Secondary emergency parent/guardian number"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                  <input
                    type="text"
                    value={form.remarks}
                    onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                    placeholder="Optional pickup/drop note"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Transport Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Assign Modal */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Assign / Transfer {selectedIds.length} Student(s)
              </h3>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleBulkSubmit} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Route</label>
                <select
                  value={bulkForm.route_id}
                  onChange={(e) => {
                    const rt = routes.find((r) => String(r.id) === e.target.value);
                    setBulkForm((prev) => ({
                      ...prev,
                      route_id: e.target.value,
                      bus_id: rt?.bus_id ? String(rt.bus_id) : prev.bus_id,
                      distance_km: rt?.distance_km ? String(rt.distance_km) : prev.distance_km,
                      monthly_fee: rt?.monthly_fee ? String(rt.monthly_fee) : prev.monthly_fee,
                      annual_fee: rt?.annual_fee ? String(rt.annual_fee) : prev.annual_fee,
                    }));
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">-- Select Route --</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.route_number} – {r.route_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bus</label>
                <select
                  value={bulkForm.bus_id}
                  onChange={(e) => setBulkForm({ ...bulkForm, bus_id: e.target.value })}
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Boarding Point (optional)
                  </label>
                  <input
                    type="text"
                    list="route-stops-list-bulk"
                    value={bulkForm.boarding_point}
                    onChange={(e) => setBulkForm({ ...bulkForm, boarding_point: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <datalist id="route-stops-list-bulk">
                    {(selectedRouteForBulk?.stops || []).map((s, i) => (
                      <option key={i} value={s} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Distance (KM)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={bulkForm.distance_km}
                    onChange={(e) => setBulkForm({ ...bulkForm, distance_km: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Monthly Fee (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={bulkForm.monthly_fee}
                    onChange={(e) => setBulkForm({ ...bulkForm, monthly_fee: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Annual Fee (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={bulkForm.annual_fee}
                    onChange={(e) => setBulkForm({ ...bulkForm, annual_fee: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBulkOpen(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkSaving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {bulkSaving ? 'Assigning...' : 'Confirm Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface TransportFeeSectionProps {
  buses: TransportBus[];
  routes: TransportRoute[];
  classes: SchoolClass[];
  academicYear: string;
  onAcademicYearChange: (year: string) => void;
  onChanged: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

type FeeSubTab = 'student-wise' | 'class-wise' | 'route-wise' | 'pending' | 'history';

export function TransportFeeManagementSection({
  buses,
  routes,
  classes,
  academicYear,
  onAcademicYearChange,
  onChanged,
  onFeedback,
}: TransportFeeSectionProps) {
  const [subTab, setSubTab] = useState<FeeSubTab>('student-wise');
  const [records, setRecords] = useState<TransportFeeStudentRow[]>([]);
  const [classWise, setClassWise] = useState<
    Array<{ class_id: number; class_label: string; students: number; total_fee: number; total_paid: number; pending: number }>
  >([]);
  const [routeWise, setRouteWise] = useState<
    Array<{ route_id: number | null; route_label: string; students: number; total_fee: number; total_paid: number; pending: number }>
  >([]);
  const [payments, setPayments] = useState<TransportFeePayment[]>([]);
  const [summary, setSummary] = useState({ totalTransportFee: 0, totalPaid: 0, totalPending: 0 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [busId, setBusId] = useState('');
  const [routeId, setRouteId] = useState('');

  // Collect Payment Modal
  const [collectTarget, setCollectTarget] = useState<TransportFeeStudentRow | null>(null);
  const [payForm, setPayForm] = useState({
    amount_paid: '',
    payment_date: todayIsoDate(),
    payment_mode: 'Cash',
    reference_no: '',
    remarks: '',
  });
  const [paying, setPaying] = useState(false);

  // Edit Total Fee Modal
  const [feeEditTarget, setFeeEditTarget] = useState<TransportFeeStudentRow | null>(null);
  const [feeEditAmount, setFeeEditAmount] = useState('');
  const [feeEditNotes, setFeeEditNotes] = useState('');
  const [savingFeeEdit, setSavingFeeEdit] = useState(false);

  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ academic_year: academicYear });
      if (search.trim()) qs.set('search', search.trim());
      if (classId) qs.set('class_id', classId);
      if (busId) qs.set('bus_id', busId);
      if (routeId) qs.set('route_id', routeId);

      const [ov, payRes] = await Promise.all([
        apiRequest<{
          records: TransportFeeStudentRow[];
          summary: { totalTransportFee: number; totalPaid: number; totalPending: number };
          classWise: Array<{
            class_id: number;
            class_label: string;
            students: number;
            total_fee: number;
            total_paid: number;
            pending: number;
          }>;
          routeWise: Array<{
            route_id: number | null;
            route_label: string;
            students: number;
            total_fee: number;
            total_paid: number;
            pending: number;
          }>;
        }>(`/api/transport/fees/overview?${qs.toString()}`),
        apiRequest<{ payments: TransportFeePayment[] }>(
          `/api/transport/fees/payments?${qs.toString()}`
        ),
      ]);

      setRecords(ov.records || []);
      setSummary(ov.summary || { totalTransportFee: 0, totalPaid: 0, totalPending: 0 });
      setClassWise(ov.classWise || []);
      setRouteWise(ov.routeWise || []);
      setPayments(payRes.payments || []);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to load transport fee records.');
    } finally {
      setLoading(false);
    }
  }, [academicYear, search, classId, busId, routeId, onFeedback]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 180);
    return () => clearTimeout(t);
  }, [loadData]);

  const openCollect = (row: TransportFeeStudentRow) => {
    setCollectTarget(row);
    setPayForm({
      amount_paid: row.pending_amount > 0 ? String(row.pending_amount) : '',
      payment_date: todayIsoDate(),
      payment_mode: 'Cash',
      reference_no: '',
      remarks: '',
    });
  };

  const handleCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    const amt = Number(payForm.amount_paid);
    if (!Number.isFinite(amt) || amt <= 0) {
      onFeedback('error', 'Please enter a valid Amount Paid greater than zero.');
      return;
    }
    setPaying(true);
    try {
      const res = await apiRequest<{ payment: { id: number; receipt_no: string } }>(
        '/api/transport/fees/payments',
        {
          method: 'POST',
          body: {
            student_id: collectTarget.student_id,
            bus_id: collectTarget.bus_id,
            route_id: collectTarget.route_id,
            academic_year: academicYear,
            amount_paid: amt,
            payment_date: payForm.payment_date,
            payment_mode: payForm.payment_mode,
            reference_no: payForm.reference_no,
            remarks: payForm.remarks,
          },
        }
      );
      onFeedback(
        'success',
        `Payment recorded (${formatRupees(amt)}) · Receipt ${res.payment.receipt_no} generated.`
      );
      setCollectTarget(null);
      await Promise.all([loadData(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setPaying(false);
    }
  };

  const handleSaveTotalFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feeEditTarget) return;
    setSavingFeeEdit(true);
    try {
      await apiRequest(`/api/transport/fees/account/${feeEditTarget.student_id}`, {
        method: 'PUT',
        body: {
          academic_year: academicYear,
          total_transport_fee: Number(feeEditAmount || 0),
          notes: feeEditNotes,
        },
      });
      onFeedback('success', `Updated Total Transport Fee for ${feeEditTarget.student_name}.`);
      setFeeEditTarget(null);
      await Promise.all([loadData(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to update total transport fee.');
    } finally {
      setSavingFeeEdit(false);
    }
  };

  const handleDeletePayment = async (p: TransportFeePayment) => {
    try {
      await apiRequest(`/api/transport/fees/payments/${p.id}`, { method: 'DELETE' });
      onFeedback('success', `Removed payment receipt ${p.receipt_no}.`);
      await Promise.all([loadData(), onChanged()]);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to delete payment.');
    }
  };

  const handleDownloadReceipt = async (paymentId: number, receiptNo: string) => {
    setDownloadingId(paymentId);
    try {
      await downloadAuthenticatedFile(
        `/api/reports/pdf/transport/fee-receipt/${paymentId}`,
        `SBR_Transport_Receipt_${receiptNo}.pdf`
      );
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to download receipt PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const pendingRecords = records.filter((r) => r.pending_amount > 0);
  const displayRows = subTab === 'pending' ? pendingRecords : records;

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Transport Fee ({academicYear})</p>
          <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
            {formatRupees(summary.totalTransportFee)}
          </p>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-4">
          <p className="text-xs font-medium text-emerald-700">Total Collected</p>
          <p className="text-xl font-bold text-emerald-800 mt-1 tabular-nums">
            {formatRupees(summary.totalPaid)}
          </p>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl p-4">
          <p className="text-xs font-medium text-amber-700">Pending Transport Fee</p>
          <p className="text-xl font-bold text-amber-800 mt-1 tabular-nums">
            {formatRupees(summary.totalPending)}
          </p>
        </div>
      </div>

      {/* Filters + Sub-Tab Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
          {(
            [
              { id: 'student-wise', label: `Student-Wise (${records.length})` },
              { id: 'pending', label: `Pending List (${pendingRecords.length})` },
              { id: 'class-wise', label: 'Class-Wise' },
              { id: 'route-wise', label: 'Route-Wise' },
              { id: 'history', label: `Payment History (${payments.length})` },
            ] as Array<{ id: FeeSubTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                subTab === t.id
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <select
            value={academicYear}
            onChange={(e) => onAcademicYearChange(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-semibold"
          >
            {ACADEMIC_YEARS.map((y) => (
              <option key={y} value={y}>
                AY {y}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, adm no..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} – {c.section}
              </option>
            ))}
          </select>
          <select
            value={busId}
            onChange={(e) => setBusId(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Routes</option>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.route_number} – {r.route_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Sub-tab Contents */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Loading transport fee accounts...
        </div>
      ) : subTab === 'student-wise' || subTab === 'pending' ? (
        displayRows.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <IndianRupee className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              {subTab === 'pending'
                ? 'No pending transport fees!'
                : 'No students assigned to school transport yet'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Assign students in the Student Transport tab first to track and collect transport fees.
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[11px]">
                    <th className="p-3">Student & Class</th>
                    <th className="p-3">Bus & Route</th>
                    <th className="p-3 text-right">Total Fee</th>
                    <th className="p-3 text-right">Amount Paid</th>
                    <th className="p-3 text-right">Pending</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayRows.map((row) => (
                    <tr key={row.student_id} className="hover:bg-blue-50/30">
                      <td className="p-3">
                        <p className="font-bold text-slate-900 text-sm">{row.student_name}</p>
                        <p className="text-slate-500 font-mono">
                          {row.admission_number} · {row.class_name}-{row.section}
                        </p>
                      </td>
                      <td className="p-3">
                        <p className="font-semibold text-blue-950">{row.bus_number}</p>
                        <p className="text-slate-500">
                          {row.route_number}
                          {row.boarding_point ? ` · ${row.boarding_point}` : ''}
                        </p>
                      </td>
                      <td className="p-3 text-right font-bold text-slate-900 tabular-nums">
                        {formatRupees(row.total_transport_fee)}
                      </td>
                      <td className="p-3 text-right font-bold text-emerald-700 tabular-nums">
                        {formatRupees(row.total_paid)}
                        {row.payment_count > 0 && (
                          <span className="block text-[10px] font-normal text-slate-500">
                            {row.payment_count} instalment{row.payment_count === 1 ? '' : 's'}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right font-bold text-amber-800 tabular-nums">
                        {formatRupees(row.pending_amount)}
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                            row.fee_status === 'Paid'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : row.fee_status === 'Partial'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : row.fee_status === 'Pending'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {row.fee_status}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCollect(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>Collect Fee</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFeeEditTarget(row);
                              setFeeEditAmount(String(row.total_transport_fee));
                              setFeeEditNotes(row.notes || '');
                            }}
                            className="p-1.5 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
                            title="Update Total Transport Fee"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : subTab === 'class-wise' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <th className="p-3">Class & Section</th>
                  <th className="p-3 text-right">Students</th>
                  <th className="p-3 text-right">Total Fee</th>
                  <th className="p-3 text-right">Collected</th>
                  <th className="p-3 text-right">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classWise.map((c) => (
                  <tr key={c.class_id} className="hover:bg-slate-50">
                    <td className="p-3 font-bold text-slate-900">{c.class_label}</td>
                    <td className="p-3 text-right tabular-nums">{c.students}</td>
                    <td className="p-3 text-right font-semibold tabular-nums">{formatRupees(c.total_fee)}</td>
                    <td className="p-3 text-right font-bold text-emerald-700 tabular-nums">
                      {formatRupees(c.total_paid)}
                    </td>
                    <td className="p-3 text-right font-bold text-amber-800 tabular-nums">
                      {formatRupees(c.pending)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'route-wise' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <th className="p-3">Route</th>
                  <th className="p-3 text-right">Students</th>
                  <th className="p-3 text-right">Total Fee</th>
                  <th className="p-3 text-right">Collected</th>
                  <th className="p-3 text-right">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {routeWise.map((r, idx) => (
                  <tr key={`${r.route_id ?? 'none'}-${idx}`} className="hover:bg-slate-50">
                    <td className="p-3 font-bold text-slate-900">{r.route_label}</td>
                    <td className="p-3 text-right tabular-nums">{r.students}</td>
                    <td className="p-3 text-right font-semibold tabular-nums">{formatRupees(r.total_fee)}</td>
                    <td className="p-3 text-right font-bold text-emerald-700 tabular-nums">
                      {formatRupees(r.total_paid)}
                    </td>
                    <td className="p-3 text-right font-bold text-amber-800 tabular-nums">
                      {formatRupees(r.pending)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <History className="w-4 h-4 text-blue-700" />
              Payment History & Official Receipts ({payments.length})
            </span>
            <button
              type="button"
              onClick={() => triggerNativePrint(`Transport Fee History ${academicYear}`)}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer no-print"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print List</span>
            </button>
          </div>
          {payments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No transport fee payments recorded for {academicYear} yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                    <th className="p-3">Receipt & Date</th>
                    <th className="p-3">Student & Class</th>
                    <th className="p-3">Bus / Route</th>
                    <th className="p-3">Mode</th>
                    <th className="p-3 text-right">Amount Paid</th>
                    <th className="p-3 text-right">Pending Bal.</th>
                    <th className="p-3 text-right no-print">Receipt PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="p-3">
                        <p className="font-mono font-bold text-blue-900">{p.receipt_no}</p>
                        <p className="text-slate-500">{p.payment_date}</p>
                      </td>
                      <td className="p-3">
                        <p className="font-bold text-slate-900">{p.student_name}</p>
                        <p className="text-slate-500">
                          {p.admission_number} · {p.class_name}-{p.section}
                        </p>
                      </td>
                      <td className="p-3">
                        {p.bus_number} / {p.route_number}
                      </td>
                      <td className="p-3">
                        <span className="font-semibold text-slate-700">{p.payment_mode}</span>
                        {p.reference_no && (
                          <span className="block text-[10px] text-slate-500">Ref: {p.reference_no}</span>
                        )}
                      </td>
                      <td className="p-3 text-right font-bold text-emerald-700 tabular-nums">
                        {formatRupees(p.amount_paid)}
                      </td>
                      <td className="p-3 text-right font-semibold text-amber-800 tabular-nums">
                        {formatRupees(p.pending_amount)}
                      </td>
                      <td className="p-3 text-right no-print">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={downloadingId === p.id}
                            onClick={() => void handleDownloadReceipt(p.id, p.receipt_no)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg font-semibold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{downloadingId === p.id ? '...' : 'PDF Receipt'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePayment(p)}
                            className="p-1.5 border border-rose-200 hover:bg-rose-50 text-rose-700 rounded-lg cursor-pointer"
                            title="Delete payment entry"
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
          )}
        </div>
      )}

      {/* Collect Transport Fee Instalment Modal */}
      {collectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Collect Transport Fee Instalment</h3>
                <p className="text-xs text-slate-500">
                  {collectTarget.student_name} ({collectTarget.class_name}-{collectTarget.section}) · AY{' '}
                  {academicYear}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCollectSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3 text-center text-xs">
                <div>
                  <p className="text-slate-500">Total Fee</p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {formatRupees(collectTarget.total_transport_fee)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Paid So Far</p>
                  <p className="font-bold text-emerald-700 mt-0.5">
                    {formatRupees(collectTarget.total_paid)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Pending</p>
                  <p className="font-bold text-amber-800 mt-0.5">
                    {formatRupees(collectTarget.pending_amount)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Amount Paid Now (₹) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.01"
                    value={payForm.amount_paid}
                    onChange={(e) => setPayForm({ ...payForm, amount_paid: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={payForm.payment_date}
                    onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Mode</label>
                  <select
                    value={payForm.payment_mode}
                    onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Reference / UPI / Cheque No
                  </label>
                  <input
                    type="text"
                    value={payForm.reference_no}
                    onChange={(e) => setPayForm({ ...payForm, reference_no: e.target.value })}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Remarks</label>
                <input
                  type="text"
                  value={payForm.remarks}
                  onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })}
                  placeholder="e.g., 1st Instalment / Term 1 Transport Fee"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-xs text-blue-900">
                Remaining Pending After Payment:{' '}
                <strong>
                  {formatRupees(
                    Math.max(0, collectTarget.pending_amount - Number(payForm.amount_paid || 0))
                  )}
                </strong>{' '}
                (Previous payments are preserved automatically.)
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCollectTarget(null)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className="px-5 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {paying ? 'Recording...' : 'Save Payment & Generate Receipt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Total Annual Transport Fee Modal */}
      {feeEditTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl shadow-xl">
            <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Update Total Transport Fee</h3>
              <button
                type="button"
                onClick={() => setFeeEditTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTotalFee} className="p-5 space-y-4">
              <p className="text-xs text-slate-600">
                Student: <strong className="text-slate-900">{feeEditTarget.student_name}</strong> · AY{' '}
                {academicYear}
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Total Transport Fee (₹)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="1"
                  value={feeEditAmount}
                  onChange={(e) => setFeeEditAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={feeEditNotes}
                  onChange={(e) => setFeeEditNotes(e.target.value)}
                  placeholder="Optional concession or adjustment note"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFeeEditTarget(null)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingFeeEdit}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingFeeEdit ? 'Saving...' : 'Save Fee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
